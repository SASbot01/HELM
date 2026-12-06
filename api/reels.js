// HELM — Reels: publicar desde el panel, los reels con sus métricas, pasar a
// prueba los que funcionan y la cola de reels de prueba y variantes.
// La lógica está en api/_lib/reels.js; el ciclo automático, en
// scripts/reels-ciclo.mjs (timer en el minipc).
//
//   GET  ?action=lista    &clientId=          → { mediana, medianaPrueba, reels, cola, config, cuenta }
//   GET  ?action=descarga &clientId=&mediaId= → el MP4 de un reel publicado
//   POST ?action=publicar { clientId, fuenteId, caption, trial }
//        El vídeo se sube antes con la subida por trozos de Trial reels
//        (trialReelsApi.fuente + urlTrozo); aquí solo se manda publicar.
//   POST ?action=a-prueba { clientId, mediaId } → lo descarga en su carpeta y lo programa
//   POST ?action=config   { clientId, auto, tope_diario, carpeta }
//   POST ?action=cancelar { clientId, id }      → una fila pendiente deja de publicarse
//   POST ?action=reintentar { clientId, id }    → una fila en fallo vuelve a la cola
//   POST ?action=recurso-crear { clientId, enlace, nota, archivos: [{ nombre, bytes, tipo }] } → encargo de reel a montar
//   POST|GET ?action=recurso-trozo &clientId=&id=&i=&offset= → un trozo de un archivo del encargo (en crudo)
//   GET  ?action=taller &clientId=                → el Taller: en edición, próximas, colas, publicado y avisos
//                                                  (solo lectura; ver api/_lib/reels-taller.js)
//   GET|HEAD ?action=taller-media &t=[&tipo=mini] → un vídeo del Taller (con Range) o su miniatura.
//        Va sin sesión porque <video>/<img> no mandan la cabecera: el token lo firma «taller» (1 h).
//
// Publicar, pasar a prueba y cambiar la configuración: solo quien manda en el
// perfil (mandaEnPerfil). Ver la lista: cualquiera con acceso al perfil.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { supabase } from './lib/supabase.js'
import { applyCors, rateLimit, getClientIp, writeAudit, signJwt, verifyJwt } from './_lib/auth.js'
import { requireProfileAccess, mandaEnPerfil } from './_lib/access.js'
import { getIgConfig, getToken, getMediaUrls, puedePublicar } from './_lib/instagram.js'
import { rutaFuenteSubida, CDN_META } from './_lib/variantes.js'
import {
  TABLA, listaReels, configDe, guardaConfig, pasarAPrueba, publicaFila, carpetaValida, DIR_AUTOPUB,
} from './_lib/reels.js'
import { TABLA as RECURSOS, creaEncargo, listaEncargos, archivoCompleto, dirParte, rutaRecurso } from './_lib/reels-recursos.js'
import { recibeTrozo, recibidosDe, cierraSubida, contestaError } from './_lib/subida-trozos.js'
import { minLibreTrial } from './_lib/variantes.js'
import { taller, sirveMedia } from './_lib/reels-taller.js'

const MAX_CAPTION = 2200

// Desde el 29-nov HELM corre en la VPS, pero las colas, timers y vídeos del autopublicador
// siguen en el minipc: con TALLER_REMOTO_URL, el Taller y sus vídeos se piden al servicio
// helm-taller-remoto del minipc (por un túnel SSH) con la cabecera x-taller-secreto.
const TALLER_REMOTO = () => (process.env.TALLER_REMOTO_URL || '').replace(/\/$/, '')
const cabTaller = () => ({ 'x-taller-secreto': process.env.TALLER_REMOTO_SECRETO || '' })
async function mediaRemota(req, res) {
  const u = new URL(TALLER_REMOTO() + '/media')
  for (const k of ['t', 'tipo']) if (req.query[k]) u.searchParams.set(k, String(req.query[k]))
  const cab = cabTaller()
  if (req.headers.range) cab.range = req.headers.range
  if (req.headers['if-none-match']) cab['if-none-match'] = req.headers['if-none-match']
  if (req.headers['if-modified-since']) cab['if-modified-since'] = req.headers['if-modified-since']
  const r = await fetch(u, { method: req.method, headers: cab, signal: AbortSignal.timeout(5 * 60_000) })
  res.statusCode = r.status
  for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control', 'etag', 'last-modified', 'retry-after']) {
    const v = r.headers.get(k); if (v) res.setHeader(k, v)
  }
  if (req.method === 'HEAD' || !r.body) return res.end()
  await pipeline(Readable.fromWeb(r.body), res)
}
const fallo = (res, e) => res.status(e?.statusCode || 500).json({ error: e?.message || 'Error' })

/** Dónde se guarda un reel subido desde HELM antes de publicarlo. */
function carpetaSubido(cfg, clientId, id) {
  const fecha = new Date().toISOString().slice(0, 10).replaceAll('-', '')
  const c = carpetaValida(cfg.carpeta)
  return c
    ? path.join(DIR_AUTOPUB(), c, 'subidos-helm', `${fecha}-${id.slice(0, 8)}`)
    : path.join(process.env.HELM_DATA_DIR || '/home/s4sf/helm-data', 'reels', clientId, `${fecha}-${id.slice(0, 8)}`)
}

export default async function handler(req, res) {
  applyCors(req, res)
  if (req.method === 'OPTIONS') return res.status(200).end()
  // Los vídeos del Taller van antes del límite general y de la sesión: una
  // rejilla de reels pide muchos trozos (Range) y <video> no manda la cabecera.
  if ((req.method === 'GET' || req.method === 'HEAD') && req.query.action === 'taller-media') {
    if (!rateLimit({ key: `reels-media:${getClientIp(req)}`, max: 900, windowMs: 60_000 }).ok) {
      return res.status(429).json({ error: 'Demasiadas peticiones' })
    }
    try {
      if (TALLER_REMOTO()) return await mediaRemota(req, res)
      return await sirveMedia(req, res, { verifica: verifyJwt, carpetaBd: async (id) => (await configDe(id)).carpeta })
    } catch (e) {
      if (!res.headersSent) return fallo(res, e)
      return res.destroy()
    }
  }
  if (!rateLimit({ key: `reels:${getClientIp(req)}`, max: 60, windowMs: 60_000 }).ok) {
    return res.status(429).json({ error: 'Demasiadas peticiones' })
  }
  const action = req.query.action
  const body = req.body && typeof req.body === 'object' ? req.body : {}
  const clientId = req.query.clientId || body.clientId
  if (!clientId) return res.status(400).json({ error: 'Falta clientId' })

  let auth
  try { auth = await requireProfileAccess(req, clientId) } catch (e) {
    if (action === 'recurso-trozo') return contestaError(req, res, Object.assign(e, { statusCode: e.statusCode || 401 }))
    return fallo(res, { statusCode: e.statusCode || 401, message: e.message })
  }
  // El cuerpo de un trozo va en crudo (scripts/api-server.mjs no lo lee).
  if (action === 'recurso-trozo') return recursoTrozo(req, res, clientId, auth)
  const exigeMando = async () => {
    if (!(await mandaEnPerfil(auth, clientId))) throw Object.assign(new Error('Publicar y programar reels es solo para quien manda en el perfil.'), { statusCode: 403 })
  }

  try {
    if (req.method === 'GET' && action === 'lista') {
      const [lista, config, ig] = await Promise.all([listaReels(clientId), configDe(clientId), getIgConfig(supabase, clientId)])
      const cfg = ig?.config || {}
      let publicar = null
      if (ig?.enabled && cfg.token) publicar = await puedePublicar(cfg.token).catch(() => null)
      return res.status(200).json({
        ...lista,
        config,
        cuenta: ig?.enabled ? { username: cfg.username || null, publicar } : null,
        manda: await mandaEnPerfil(auth, clientId),
        recursos: await listaEncargos(clientId),
      })
    }

    if (req.method === 'GET' && action === 'taller') {
      // Lo de dentro (qué hace la sesión de edición, la Fábrica y los fallos de
      // los publicadores) es del equipo: a un acceso de cliente no se le enseña.
      const interno = Boolean(auth.plataforma || auth.superadmin || auth.role === 'superadmin')
      const cfg = await configDe(clientId)
      res.setHeader('Cache-Control', 'private, no-store')
      if (TALLER_REMOTO()) {
        const u = `${TALLER_REMOTO()}/taller?clientId=${encodeURIComponent(clientId)}&interno=${interno ? 1 : 0}`
        const r = await fetch(u, { headers: cabTaller(), signal: AbortSignal.timeout(60_000) })
          .catch(() => null)
        if (!r) return res.status(503).json({ error: 'El minipc no contesta: el Taller no se puede leer ahora mismo.' })
        return res.status(r.status).json(await r.json())
      }
      return res.status(200).json(await taller(clientId, {
        interno, db: supabase, carpetaBd: cfg.carpeta, firma: (p) => signJwt(p, { expiresIn: 3600 }),
      }))
    }

    if (req.method === 'GET' && action === 'descarga') {
      const mediaId = String(req.query.mediaId || '')
      const { token } = await getToken(supabase, clientId)
      const urls = await getMediaUrls(token, mediaId)
      if (!urls.video) return res.status(422).json({ error: 'Esa publicación no tiene vídeo' })
      if (!CDN_META.test(new URL(urls.video).hostname)) return res.status(502).json({ error: 'Instagram ha devuelto una dirección inesperada' })
      const r = await fetch(urls.video, { signal: AbortSignal.timeout(3 * 60_000) })
      if (!r.ok || !r.body) return res.status(502).json({ error: 'Instagram no ha dejado descargar el vídeo' })
      res.setHeader('Content-Type', 'video/mp4')
      res.setHeader('Content-Disposition', `attachment; filename="reel-${mediaId}.mp4"`)
      if (r.headers.get('content-length')) res.setHeader('Content-Length', r.headers.get('content-length'))
      res.statusCode = 200
      await pipeline(Readable.fromWeb(r.body), res)
      return
    }

    if (req.method === 'POST' && action === 'publicar') {
      await exigeMando()
      const fuenteId = String(body.fuenteId || '')
      const caption = String(body.caption || '').slice(0, MAX_CAPTION)
      const { data: f } = await supabase.from('helm_trial_fuentes').select('id, estado').eq('id', fuenteId).eq('client_id', clientId).maybeSingle()
      if (!f) return res.status(404).json({ error: 'No encuentro ese vídeo subido' })
      if (f.estado !== 'lista') return res.status(409).json({ error: 'El vídeo aún no ha terminado de subir' })
      const origen = rutaFuenteSubida(clientId, fuenteId)
      if (!fs.existsSync(origen)) return res.status(410).json({ error: 'El vídeo subido ya no está en el servidor. Vuelve a subirlo.' })
      const cfg = await configDe(clientId)
      const carpeta = carpetaSubido(cfg, clientId, fuenteId)
      await fsp.mkdir(carpeta, { recursive: true })
      const video = path.join(carpeta, 'video.mp4')
      await fsp.copyFile(origen, video)
      await fsp.writeFile(path.join(carpeta, 'caption.txt'), caption)
      const { data: fila, error } = await supabase.from(TABLA).insert({
        client_id: clientId, origen: 'subido', carpeta, video, caption, trial: body.trial === true, publicar_en: new Date().toISOString(),
      }).select('id').single()
      if (error) throw error
      writeAudit({ clientId, req, action: 'reels.publicar', resourceType: 'reel', resourceId: fila.id, metadata: { trial: body.trial === true } }).catch(() => {})
      // Publicar tarda (Instagram procesa el vídeo): se lanza y el panel mira la cola.
      publicaFila(fila.id).catch(e => console.error('[reels] publicar', fila.id, e?.message || e))
      return res.status(202).json({ id: fila.id })
    }

    if (req.method === 'POST' && action === 'a-prueba') {
      await exigeMando()
      const r = await pasarAPrueba(clientId, String(body.mediaId || ''))
      return res.status(200).json(r)
    }

    if (req.method === 'POST' && action === 'recurso-crear') {
      await exigeMando()
      const fila = await creaEncargo(clientId, { enlace: body.enlace, nota: body.nota, archivos: body.archivos })
      return res.status(200).json({ encargo: fila })
    }

    if (req.method === 'POST' && action === 'config') {
      await exigeMando()
      const config = await guardaConfig(clientId, { auto: body.auto, tope_diario: body.tope_diario, carpeta: body.carpeta })
      return res.status(200).json({ config })
    }

    if (req.method === 'POST' && (action === 'cancelar' || action === 'reintentar')) {
      await exigeMando()
      const desde = action === 'cancelar' ? 'pendiente' : 'fallo'
      const cambio = action === 'cancelar'
        ? { estado: 'cancelado' }
        : { estado: 'pendiente', intentos: 0, error: null, publicar_en: new Date().toISOString() }
      const { data } = await supabase.from(TABLA).update({ ...cambio, updated_at: new Date().toISOString() })
        .eq('id', String(body.id || '')).eq('client_id', clientId).eq('estado', desde).select('id').maybeSingle()
      if (!data) return res.status(409).json({ error: action === 'cancelar' ? 'Solo se cancela lo que aún no se ha publicado' : 'Solo se reintenta lo que falló' })
      return res.status(200).json({ ok: true })
    }

    return res.status(400).json({ error: 'Acción no válida' })
  } catch (e) {
    if (!res.headersSent) return fallo(res, e)
    res.destroy()
  }
}

/** Un trozo de un archivo de un encargo de Recursos (ver api/_lib/reels-recursos.js). */
async function recursoTrozo(req, res, clientId, auth) {
  try {
    if (!(await mandaEnPerfil(auth, clientId))) throw Object.assign(new Error('Subir recursos es solo para quien manda en el perfil.'), { statusCode: 403 })
    const id = String(req.query.id || '')
    const i = Number(req.query.i)
    if (!/^[0-9a-f-]{36}$/i.test(id) || !Number.isInteger(i)) throw Object.assign(new Error('Archivo no válido'), { statusCode: 400 })
    const { data: fila } = await supabase.from(RECURSOS).select('*').eq('id', id).eq('client_id', clientId).maybeSingle()
    const a = fila?.archivos?.find(x => x.i === i)
    if (!fila || !a || !fila.carpeta) throw Object.assign(new Error('No encuentro ese archivo'), { statusCode: 404 })
    const dir = dirParte(fila, i)
    const destino = rutaRecurso(fila, a)
    if (req.method === 'GET') return res.status(200).json({ recibidos: a.completo ? a.bytes : await recibidosDe(dir) })
    if (a.completo || fs.existsSync(destino)) throw Object.assign(new Error('Ese archivo ya ha llegado entero.'), { statusCode: 409, recibidos: a.bytes })
    const r = await recibeTrozo(req, { dir, total: a.bytes, offset: req.query.offset, minLibre: minLibreTrial() })
    if (!r.completo) return res.status(200).json(r)
    await cierraSubida(dir, destino, a.bytes)
    await fsp.rm(dir, { recursive: true, force: true })
    const { todos } = await archivoCompleto(id, i)
    return res.status(200).json({ ...r, todos })
  } catch (e) {
    return contestaError(req, res, e)
  }
}
