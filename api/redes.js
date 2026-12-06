// HELM — Redes: conectar X, YouTube, TikTok y LinkedIn por perfil y publicar en
// ellas los mismos reels que van a Instagram.
//
// Acciones:
//   GET    ?action=status       &clientId=                 → las cuatro redes (sin tokens)
//   GET    ?action=auth-url     &clientId=&red=            → URL a la que mandar al usuario
//   GET    /api/redes/callback/<red>?code=&state=          → vuelta de la red (pública)
//   DELETE ?action=unlink       &clientId=&red=
//   POST   ?action=config       { clientId, red, autor | privacidad }
//   GET    ?action=tiktok-creator &clientId=               → creator_info (pantalla de TikTok)
//   GET    ?action=reels        &clientId=                 → reels de la cola que se pueden mandar
//   GET    ?action=publicaciones &clientId=
//   POST   ?action=preparar     { clientId, redes[], items[{ colaId | video, caption }] } → borradores
//   POST   ?action=aprobar      { clientId, items[{ id, texto, titulo, opciones, publicarEn }], consentimiento }
//   POST   ?action=cancelar     { clientId, id }
//   POST   ?action=reintentar   { clientId, id }               (fallo/dudoso → aprobado)
//   GET    ?action=video        &t=<token firmado>         → el MP4 para la vista previa
//
// Preparar, aprobar, cancelar y conectar: solo quien MANDA en el perfil
// (mandaEnPerfil). Publicar en la cuenta de alguien no lo decide cualquier rol.
import fs from 'node:fs'
import { supabase } from './lib/supabase.js'
import { applyCors, rateLimit, getClientIp, writeAudit, signJwt, verifyJwt } from './_lib/auth.js'
import { requireProfileAccess, mandaEnPerfil } from './_lib/access.js'
import { redirectUri, nonce, saveRedConfig, getRedConfig, borraRedConfig } from './_lib/redes/comun.js'
import { REGISTRO, REDES, TABLA, redValida, estadoRedes, borrador, guardaAutor, topeDia } from './_lib/redes/index.js'
import { creatorInfo, validaOpciones } from './_lib/redes/tiktok.js'
import { PRIVACIDADES_YT } from './_lib/redes/youtube.js'

function appOrigin(req) {
  if (process.env.HELM_PUBLIC_URL) return process.env.HELM_PUBLIC_URL.replace(/\/$/, '')
  const fwdHost = req.headers['x-forwarded-host']
  if (fwdHost) return `${req.headers['x-forwarded-proto'] || 'https'}://${fwdHost}`
  return `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host || 'localhost:5173'}`
}

const quien = (auth) => auth?.email || auth?.name || auth?.username || auth?.sub || auth?.userId || null

// El texto exacto que acepta quien aprueba en TikTok (se guarda con la fila).
export const TEXTO_CONSENTIMIENTO_TIKTOK = 'Al publicar, aceptas la Music Usage Confirmation de TikTok (https://www.tiktok.com/legal/page/global/music-usage-confirmation/en).'
export const TEXTO_CONSENTIMIENTO_MARCA = 'Al publicar, aceptas la Branded Content Policy y la Music Usage Confirmation de TikTok (https://www.tiktok.com/legal/page/global/bc-policy/en).'

export default async function handler(req, res) {
  applyCors(req, res)
  if (req.method === 'OPTIONS') return res.status(200).end()

  const action = req.query.action
  const gate = rateLimit({ key: `redes:${getClientIp(req)}`, max: 90, windowMs: 60_000 })
  if (!gate.ok) {
    res.setHeader('Retry-After', String(gate.retryAfter))
    return res.status(429).json({ error: 'Demasiadas peticiones', retryAfter: gate.retryAfter })
  }

  // ── Vuelta del OAuth (pública: autentica el `state` firmado) ─────────────
  if (req.method === 'GET' && action === 'callback') {
    const red = String(req.query.red || '')
    const origin = appOrigin(req)
    const volver = (slug, params) => {
      res.writeHead(302, { Location: `${origin}/${slug || 'admin'}?${new URLSearchParams(params)}` })
      return res.end()
    }
    let st = null
    try {
      st = await verifyJwt(String(req.query.state || ''))
      if (st.kind !== 'redes-oauth' || st.red !== red || !redValida(red)) throw new Error('state inesperado')
    } catch {
      return volver('admin', { red, conexion: 'error', msg: 'La conexión ha caducado. Inténtalo otra vez desde Redes.' })
    }
    const nombre = REGISTRO[red].nombre
    if (req.query.error || !req.query.code) {
      const cancelado = /denied|cancel/i.test(String(req.query.error || ''))
      return volver(st.slug, { red, conexion: 'error', msg: cancelado ? `Has cancelado la conexión con ${nombre}.` : `${nombre} no ha devuelto el permiso. ${req.query.error_description || ''}`.trim() })
    }
    try {
      const r = await REGISTRO[red].callback({ code: String(req.query.code), redirectUri: redirectUri(red, req), nonce: st.nonce })
      const prev = (await getRedConfig(supabase, st.clientId, red))?.config || {}
      await saveRedConfig(supabase, st.clientId, red, {
        ...prev,
        ...r,
        refreshToken: r.refreshToken || prev.refreshToken || null,
        conectadaEn: new Date().toISOString(),
        conectadaPor: st.por || null,
      })
      await writeAudit({ clientId: st.clientId, action: `redes.${red}.linked`, req, metadata: { cuenta: r.cuenta?.usuario || r.cuenta?.nombre || null } })
      return volver(st.slug, { red, conexion: 'ok' })
    } catch (err) {
      return volver(st.slug, { red, conexion: 'error', msg: err.message || `${nombre} ha rechazado la conexión.` })
    }
  }

  // ── Vídeo para la vista previa: lo autentica un token firmado de 30 min ──
  // (una etiqueta <video> no manda la cabecera de sesión).
  if (req.method === 'GET' && action === 'video') {
    let t
    try { t = await verifyJwt(String(req.query.t || '')); if (t.kind !== 'redes-video') throw new Error() } catch { return res.status(401).json({ error: 'Enlace caducado' }) }
    const { data: fila } = await supabase.from('helm_reels_cola').select('video, client_id').eq('id', t.colaId).maybeSingle()
    const ruta = fila?.client_id === t.clientId ? fila.video : null
    if (!ruta || /^https?:/i.test(ruta) || !fs.existsSync(ruta)) return res.status(404).json({ error: 'El vídeo ya no está' })
    const size = fs.statSync(ruta).size
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '')
    if (m) {
      const ini = m[1] ? Number(m[1]) : 0
      const fin = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
      res.writeHead(206, { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${ini}-${fin}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': fin - ini + 1, 'Cache-Control': 'private, max-age=600' })
      return fs.createReadStream(ruta, { start: ini, end: fin }).pipe(res)
    }
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=600' })
    return fs.createReadStream(ruta).pipe(res)
  }

  // ── El resto exige sesión con acceso al perfil ───────────────────────────
  const clientId = req.query.clientId || req.body?.clientId
  if (req.query?.clientId && req.body?.clientId && String(req.query.clientId) !== String(req.body.clientId)) {
    return res.status(400).json({ error: 'El perfil de la URL y el del cuerpo no coinciden' })
  }
  if (!clientId) return res.status(400).json({ error: 'clientId requerido' })
  let auth
  try { auth = await requireProfileAccess(req, clientId) } catch (err) { return res.status(err.statusCode || 401).json({ error: err.message }) }
  const { data: client } = await supabase.from('clients').select('id, name, slug').eq('id', clientId).maybeSingle()
  if (!client) return res.status(404).json({ error: 'Perfil no encontrado' })

  const exigeMando = async () => {
    if (!(await mandaEnPerfil(auth, clientId))) {
      const e = new Error('Conectar redes y publicar en ellas es solo para quien administra el perfil.')
      e.statusCode = 403
      throw e
    }
  }
  const red = String(req.query.red || req.body?.red || '')

  try {
    if (req.method === 'GET' && action === 'status') {
      const redes = await estadoRedes(supabase, clientId)
      return res.status(200).json({ redes, redirects: Object.fromEntries(REDES.map(r => [r, redirectUri(r, req)])), topes: Object.fromEntries(REDES.map(r => [r, topeDia(r)])) })
    }

    if (req.method === 'GET' && action === 'auth-url') {
      await exigeMando()
      if (!redValida(red)) return res.status(400).json({ error: 'Red desconocida' })
      const def = REGISTRO[red]
      if (def.credsMissing()) return res.status(400).json({ error: `Al servidor le faltan las claves de la app de ${def.nombre}. Ver docs/redes-sociales.md.` })
      const n = nonce()
      const state = await signJwt({ kind: 'redes-oauth', red, clientId, slug: client.slug, nonce: n, por: quien(auth) }, { expiresIn: 600 })
      return res.status(200).json({ url: def.authUrl({ state, redirectUri: redirectUri(red, req), nonce: n }) })
    }

    if (req.method === 'DELETE' && action === 'unlink') {
      await exigeMando()
      if (!redValida(red)) return res.status(400).json({ error: 'Red desconocida' })
      await borraRedConfig(supabase, clientId, red)
      // Lo aprobado y sin publicar de esa red ya no puede salir: se cancela.
      await supabase.from(TABLA).update({ estado: 'cancelado', error: 'Red desconectada' }).eq('client_id', clientId).eq('red', red).in('estado', ['borrador', 'aprobado'])
      await writeAudit({ clientId, action: `redes.${red}.unlinked`, req })
      return res.status(200).json({ ok: true })
    }

    if (req.method === 'POST' && action === 'config') {
      await exigeMando()
      if (red === 'linkedin' && req.body?.autor) await guardaAutor(supabase, clientId, String(req.body.autor))
      else if (red === 'youtube' && PRIVACIDADES_YT.includes(req.body?.privacidad)) {
        const row = await getRedConfig(supabase, clientId, 'youtube')
        if (!row) return res.status(400).json({ error: 'YouTube no está conectado' })
        await saveRedConfig(supabase, clientId, 'youtube', { ...row.config, privacidad: req.body.privacidad })
      } else return res.status(400).json({ error: 'Nada que cambiar' })
      return res.status(200).json({ ok: true })
    }

    if (req.method === 'GET' && action === 'tiktok-creator') {
      return res.status(200).json({ ...(await creatorInfo(supabase, clientId)), consentimiento: TEXTO_CONSENTIMIENTO_TIKTOK, consentimientoMarca: TEXTO_CONSENTIMIENTO_MARCA })
    }

    // Los reels de la cola del perfil (lo que ya va o ha ido a Instagram).
    if (req.method === 'GET' && action === 'reels') {
      const { data, error } = await supabase.from('helm_reels_cola')
        .select('id, origen, video, caption, trial, estado, publicar_en, publicado_en, permalink')
        .eq('client_id', clientId).neq('estado', 'cancelado')
        .order('created_at', { ascending: false }).limit(80)
      if (error) throw error
      const { data: ya } = await supabase.from(TABLA).select('cola_id, red, estado').eq('client_id', clientId).not('cola_id', 'is', null).neq('estado', 'cancelado')
      const porCola = {}
      for (const f of ya || []) (porCola[f.cola_id] ||= {})[f.red] = f.estado
      const reels = []
      for (const r of data || []) {
        const existe = r.video && !/^https?:/i.test(r.video) ? fs.existsSync(r.video) : Boolean(r.video)
        reels.push({
          id: r.id, origen: r.origen, caption: r.caption, trial: r.trial, estado: r.estado,
          publicarEn: r.publicar_en, publicadoEn: r.publicado_en, permalink: r.permalink,
          nombre: String(r.video || '').split('/').pop(), existe,
          videoUrl: existe ? `/api/redes?action=video&t=${encodeURIComponent(await signJwt({ kind: 'redes-video', colaId: r.id, clientId }, { expiresIn: 1800 }))}` : null,
          redes: porCola[r.id] || {},
        })
      }
      return res.status(200).json({ reels })
    }

    if (req.method === 'GET' && action === 'publicaciones') {
      const { data, error } = await supabase.from(TABLA)
        .select('id, red, cola_id, caption, texto, titulo, opciones, estado, publicar_en, error, permalink, resultado, aprobado_por, aprobado_en, publicado_en, created_at')
        .eq('client_id', clientId).order('created_at', { ascending: false }).limit(200)
      if (error) throw error
      return res.status(200).json({ publicaciones: data || [] })
    }

    if (req.method === 'POST' && action === 'preparar') {
      await exigeMando()
      const redes = (req.body?.redes || []).filter(redValida)
      const items = (req.body?.items || []).slice(0, 30)
      if (!redes.length || !items.length) return res.status(400).json({ error: 'Elige al menos un reel y una red' })
      const conectadas = new Set((await estadoRedes(supabase, clientId)).filter(r => r.conectada).map(r => r.red))
      const sinConectar = redes.filter(r => !conectadas.has(r))
      if (sinConectar.length) return res.status(400).json({ error: `Sin conectar: ${sinConectar.map(r => REGISTRO[r].nombre).join(', ')}` })
      const filas = []
      for (const it of items) {
        let caption = String(it.caption || '')
        let video = it.video || null
        let colaId = it.colaId || null
        if (colaId) {
          const { data: c } = await supabase.from('helm_reels_cola').select('id, caption, client_id').eq('id', colaId).maybeSingle()
          if (!c || c.client_id !== clientId) return res.status(400).json({ error: 'Ese reel no es de este perfil' })
          if (!it.caption) caption = c.caption || ''
          video = null
        } else if (!/^https:\/\//i.test(String(video || ''))) {
          return res.status(400).json({ error: 'Cada vídeo tiene que venir de la cola de Reels o ser una URL pública' })
        }
        for (const r of redes) {
          const b = borrador(r, caption)
          filas.push({ client_id: clientId, red: r, cola_id: colaId, video, caption, texto: b.texto, titulo: b.titulo, opciones: {}, estado: 'borrador' })
        }
      }
      // upsert «a mano»: si el reel ya tiene borrador en esa red, se deja el que hay.
      const creadas = []
      for (const f of filas) {
        const { data, error } = await supabase.from(TABLA).insert(f).select('id, red, cola_id, texto, titulo, estado').maybeSingle()
        if (error && !/duplicate|unique/i.test(error.message)) throw error
        if (data) creadas.push(data)
      }
      await writeAudit({ clientId, action: 'redes.preparar', req, metadata: { redes, n: creadas.length } })
      return res.status(200).json({ creadas, repetidas: filas.length - creadas.length })
    }

    if (req.method === 'POST' && action === 'aprobar') {
      await exigeMando()
      const items = (req.body?.items || []).slice(0, 60)
      if (!items.length) return res.status(400).json({ error: 'Nada que aprobar' })
      const ids = items.map(i => i.id)
      const { data: filas } = await supabase.from(TABLA).select('id, red, estado').eq('client_id', clientId).in('id', ids)
      const porId = Object.fromEntries((filas || []).map(f => [f.id, f]))
      // creator_info se pide UNA vez para toda la tanda, justo al aprobar.
      const info = items.some(i => porId[i.id]?.red === 'tiktok') ? await creatorInfo(supabase, clientId) : null
      const ahora = new Date()
      const ip = getClientIp(req)
      const errores = []
      const listos = []
      for (const it of items) {
        const f = porId[it.id]
        if (!f) { errores.push({ id: it.id, error: 'No existe' }); continue }
        if (f.estado !== 'borrador') { errores.push({ id: it.id, error: `Ya está ${f.estado}` }); continue }
        const opciones = { ...(it.opciones || {}) }
        const cambio = {
          texto: String(it.texto ?? '').slice(0, f.red === 'youtube' ? 5000 : f.red === 'linkedin' ? 3000 : f.red === 'tiktok' ? 2200 : 1000),
          titulo: f.red === 'youtube' ? String(it.titulo || '').slice(0, 100) : null,
          opciones,
          estado: 'aprobado',
          publicar_en: it.publicarEn ? new Date(it.publicarEn).toISOString() : ahora.toISOString(),
          aprobado_por: quien(auth),
          aprobado_en: ahora.toISOString(),
        }
        if (f.red === 'tiktok') {
          try { validaOpciones(opciones, info) } catch (e) { errores.push({ id: it.id, error: e.message }); continue }
          cambio.consentimiento = {
            texto: opciones.comercial && opciones.contenidoDeMarca ? TEXTO_CONSENTIMIENTO_MARCA : TEXTO_CONSENTIMIENTO_TIKTOK,
            cuenta: info?.usuario || null, fecha: ahora.toISOString(), ip, por: quien(auth),
          }
        }
        if (f.red === 'youtube' && opciones.privacidad && !PRIVACIDADES_YT.includes(opciones.privacidad)) { errores.push({ id: it.id, error: 'Privacidad de YouTube no válida' }); continue }
        if (f.red === 'x' && !cambio.texto.trim()) { errores.push({ id: it.id, error: 'El texto de X está vacío' }); continue }
        listos.push({ id: f.id, cambio })
      }
      for (const l of listos) {
        await supabase.from(TABLA).update(l.cambio).eq('id', l.id).eq('estado', 'borrador')
      }
      await writeAudit({ clientId, action: 'redes.aprobar', req, metadata: { n: listos.length, errores: errores.length } })
      return res.status(200).json({ aprobadas: listos.length, errores })
    }

    if (req.method === 'POST' && (action === 'cancelar' || action === 'reintentar')) {
      await exigeMando()
      const id = req.body?.id
      const de = action === 'cancelar' ? ['borrador', 'aprobado', 'fallo', 'dudoso'] : ['fallo', 'dudoso']
      const { data, error } = await supabase.from(TABLA)
        .update(action === 'cancelar' ? { estado: 'cancelado' } : { estado: 'aprobado', error: null, publicar_en: new Date().toISOString() })
        .eq('client_id', clientId).eq('id', id).in('estado', de).select('id').maybeSingle()
      if (error) throw error
      if (!data) return res.status(400).json({ error: 'No se puede en ese estado' })
      return res.status(200).json({ ok: true })
    }

    return res.status(400).json({ error: 'Acción desconocida' })
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message || 'Error' })
  }
}
