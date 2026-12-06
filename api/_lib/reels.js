// HELM — Reels: publicar desde el panel, pasar a prueba los reels que funcionan
// y sacar 5 variantes de cada reel de prueba que funciona, una al día.
//
// El ciclo (scripts/reels-ciclo.mjs, con su timer en el minipc):
//   1. Un reel normal que supera la mediana de visitas del perfil (funciona mejor
//      que el 50 % del resto) se descarga en su carpeta del minipc,
//      ~/auto-publicador/<cliente>/reels-prueba/<fecha>-<mediaId>/, y se programa
//      como «reel de prueba» (solo lo ven quienes no siguen la cuenta).
//   2. Cuando ese reel de prueba supera la mediana de los reels de prueba del
//      perfil, entra en «reels que funcionan»: se sacan 5 variantes con las
//      reglas de Trial reels (src/agents/trialreels/reglas.js) y se programa una
//      al día durante los 5 días siguientes. Cada variante que funcione saca sus
//      5, así que la cola crece sola, con el tope diario de cada cuenta.
//   3. La cola se publica sola (publicaPendientes) con publicaReel, sin pasarse
//      del tope diario del perfil (Instagram corta en 50 al día por cuenta).
//
// Todo lo que se publica pasa por helm_reels_cola: lo que sube alguien desde
// HELM también, para que el tope cuente todo y nada se publique dos veces.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { supabase } from '../lib/supabase.js'
import { getToken, getMediaUrls, getInsights, publicaReel } from './instagram.js'
import { descargaFuente, procesaVariante } from './variantes.js'
import { normalizaAjustes } from '../../src/agents/trialreels/reglas.js'

export const TABLA = 'helm_reels_cola'
export const VARIANTES = 5
// Un reel no se juzga hasta que lleva esto publicado: antes, sus visitas no dicen nada.
export const HORAS_PARA_JUZGAR = 48
// Ganadores normales que se pasan a prueba como mucho por perfil y pasada.
export const GANADORES_POR_PASADA = 3
// Hasta cuántos días atrás se buscan ganadores entre los reels normales.
export const DIAS_GANADORES = 30
const TZ = 'Europe/Madrid'
// Las horas de publicar: de 9:00 a 22:00 de Madrid, repartidas según el tope.
const HORA_INICIO = 9
const HORAS_DIA = 13

export const DIR_AUTOPUB = () => process.env.AUTO_PUBLICADOR_DIR || path.join(os.homedir(), 'auto-publicador')

const falla = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode })
const visitasDe = (m) => Number(m?.visitas ?? m?.views ?? 0) || 0

/** La mediana de una lista de números (null si está vacía). */
export function mediana(nums) {
  const v = nums.filter(n => Number.isFinite(n)).sort((a, b) => a - b)
  if (!v.length) return null
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
}

/** ¿Este reel funciona mejor que el 50 % del resto? */
export const supera = (visitas, med) => med != null && Number(visitas) > med

// ── Configuración ──────────────────────────────────────────────────────────

export async function configDe(clientId) {
  const { data } = await supabase.from('helm_reels_config').select('*').eq('client_id', clientId).maybeSingle()
  return { client_id: clientId, auto: false, tope_diario: 20, carpeta: null, ...(data || {}) }
}

/** Una carpeta de ~/auto-publicador: un solo nombre, sin barras ni «..». */
export function carpetaValida(nombre) {
  const s = String(nombre || '').trim()
  if (!s || s.length > 80 || /[/\\]|^\.+$|\p{Cc}/u.test(s)) return null
  return s
}

export async function guardaConfig(clientId, { auto, tope_diario, carpeta } = {}) {
  const fila = { client_id: clientId, updated_at: new Date().toISOString() }
  if (auto !== undefined) fila.auto = auto === true
  if (tope_diario !== undefined) {
    const n = Math.round(Number(tope_diario))
    if (!(n >= 1 && n <= 45)) throw falla('El tope diario va de 1 a 45 (Instagram corta en 50).')
    fila.tope_diario = n
  }
  if (carpeta !== undefined) {
    const c = carpetaValida(carpeta)
    if (!c) throw falla('La carpeta es un nombre, sin barras.')
    fila.carpeta = c
  }
  const { data, error } = await supabase.from('helm_reels_config').upsert(fila).select('*').single()
  if (error) throw error
  return data
}

/** La carpeta del cliente en ~/auto-publicador/<carpeta>/reels-prueba. */
function dirPrueba(cfg) {
  const c = carpetaValida(cfg?.carpeta)
  if (!c) throw falla('Este perfil no tiene carpeta en el auto-publicador. Ponla en Reels → Ajustes.', 409)
  return path.join(DIR_AUTOPUB(), c, 'reels-prueba')
}

const nombreCarpeta = (s) => String(s).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/-+/g, '-').slice(0, 60)
const fechaCorta = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).replaceAll('-', '')

// ── Huecos de publicación ──────────────────────────────────────────────────

const fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
export const diaMadrid = (d) => fmtDia.format(new Date(d))

/** La hora `h` (decimal) de un día AAAA-MM-DD de Madrid, como Date. */
export function horaMadrid(dia, h) {
  const hh = Math.floor(h), mm = Math.round((h - hh) * 60)
  const supuesta = new Date(`${dia}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00Z`)
  const en = (tz) => new Date(supuesta.toLocaleString('en-US', { timeZone: tz }))
  return new Date(supuesta - (en(TZ) - en('UTC')))
}

const sumaDias = (dia, n) => {
  const d = new Date(`${dia}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/**
 * El primer hueco libre a partir del día `desde` (AAAA-MM-DD de Madrid): el
 * primer día con menos reels que el tope, a la hora que le toque según cuántos
 * lleve. Así la cola nunca programa más de lo que la cuenta puede publicar.
 */
export async function siguienteHueco(clientId, desde, tope) {
  const ahora = Date.now()
  for (let i = 0; i < 60; i++) {
    const dia = sumaDias(desde, i)
    const ini = horaMadrid(dia, 0).toISOString()
    const fin = horaMadrid(sumaDias(dia, 1), 0).toISOString()
    const { count } = await supabase.from(TABLA).select('id', { count: 'exact', head: true })
      .eq('client_id', clientId).in('estado', ['pendiente', 'publicando', 'publicado', 'dudoso'])
      .gte('publicar_en', ini).lt('publicar_en', fin)
    const n = count || 0
    if (n >= tope) continue
    const cuando = horaMadrid(dia, HORA_INICIO + (n * HORAS_DIA) / tope)
    return cuando.getTime() < ahora ? new Date(ahora + 60_000) : cuando
  }
  throw falla('La cola está llena para los próximos 60 días.', 409)
}

// ── Lista para el panel ────────────────────────────────────────────────────

const esReelMedia = (m) => String(m.producto || '').toUpperCase() === 'REELS' || String(m.tipo || '').toUpperCase() === 'VIDEO'
const juzgable = (fecha) => fecha && Date.now() - new Date(fecha).getTime() >= HORAS_PARA_JUZGAR * 3_600_000

/**
 * Los reels del perfil con sus métricas, la mediana y si cada uno la supera,
 * y la cola de HELM. La mediana sale de los reels que ya llevan 48 h.
 */
export async function listaReels(clientId) {
  const { data: media, error } = await supabase.from('helm_ig_media')
    .select('media_id, tipo, producto, caption, permalink, thumb_url, publicado_en, visitas, alcance, likes, comentarios, guardados, compartidos, interacciones, retencion_media, seguidores_ganados')
    .eq('client_id', clientId).order('publicado_en', { ascending: false }).limit(200)
  if (error) throw error
  const { data: cola, error: e2 } = await supabase.from(TABLA)
    .select('id, origen, padre_id, media_origen, generacion, carpeta, caption, trial, publicar_en, estado, intentos, error, media_id, permalink, publicado_en, metricas, funciona, variantes_hechas, created_at')
    .eq('client_id', clientId).order('created_at', { ascending: false }).limit(300)
  if (e2) throw e2
  const deHelm = new Set((cola || []).map(f => f.media_id).filter(Boolean))
  const pasados = new Set((cola || []).filter(f => f.origen === 'ganador').map(f => f.media_origen))
  const reels = (media || []).filter(esReelMedia)
  const med = mediana(reels.filter(r => juzgable(r.publicado_en) && !deHelm.has(r.media_id)).map(visitasDe))
  const pruebas = (cola || []).filter(f => f.trial && f.estado === 'publicado' && f.metricas && juzgable(f.publicado_en))
  const medPrueba = pruebas.length >= 4 ? mediana(pruebas.map(f => visitasDe(f.metricas))) : med
  return {
    mediana: med,
    medianaPrueba: medPrueba,
    reels: reels.map(r => ({
      ...r,
      deHelm: deHelm.has(r.media_id),
      supera: juzgable(r.publicado_en) && supera(r.visitas, med),
      enPrueba: pasados.has(r.media_id),
    })),
    cola: cola || [],
  }
}

// ── Pasar a prueba ─────────────────────────────────────────────────────────

/**
 * Descarga un reel publicado en su carpeta (reels-prueba/<fecha>-<mediaId>/,
 * con original.mp4, caption.txt e info.json) y lo programa como reel de prueba
 * en el siguiente hueco. Si ya se pasó, devuelve la fila que hay.
 */
export async function pasarAPrueba(clientId, mediaId, { motivo = 'manual' } = {}) {
  if (!/^\d{5,30}$/.test(String(mediaId || ''))) throw falla('Reel no válido')
  const { data: ya } = await supabase.from(TABLA).select('*').eq('client_id', clientId).eq('origen', 'ganador').eq('media_origen', String(mediaId)).maybeSingle()
  if (ya) return { fila: ya, yaEstaba: true }
  const cfg = await configDe(clientId)
  const base = dirPrueba(cfg)
  const { data: m } = await supabase.from('helm_ig_media').select('caption, visitas, permalink, publicado_en').eq('client_id', clientId).eq('media_id', String(mediaId)).maybeSingle()
  const { token } = await getToken(supabase, clientId)
  const urls = await getMediaUrls(token, mediaId)
  if (!urls.video) throw falla('Instagram no da el vídeo de esa publicación (¿es un reel?).', 422)
  const carpeta = path.join(base, nombreCarpeta(`${fechaCorta()}-${mediaId}`))
  const video = path.join(carpeta, 'original.mp4')
  await fsp.mkdir(carpeta, { recursive: true })
  await descargaFuente(urls.video, video)
  const caption = m?.caption || ''
  await fsp.writeFile(path.join(carpeta, 'caption.txt'), caption)
  await fsp.writeFile(path.join(carpeta, 'info.json'), JSON.stringify({ mediaId, permalink: m?.permalink || null, visitas: m?.visitas ?? null, publicado_en: m?.publicado_en || null, motivo, pasado_en: new Date().toISOString() }, null, 2))
  const cuando = await siguienteHueco(clientId, diaMadrid(Date.now()), cfg.tope_diario)
  const { data: fila, error } = await supabase.from(TABLA).insert({
    client_id: clientId, origen: 'ganador', media_origen: String(mediaId), generacion: 0,
    carpeta, video, caption, trial: true, publicar_en: cuando.toISOString(),
  }).select('*').single()
  if (error) throw error
  return { fila, yaEstaba: false }
}

/** Los reels normales que superan la mediana y aún no se han pasado a prueba. */
export async function detectaGanadores(clientId, { max = GANADORES_POR_PASADA } = {}) {
  const { reels } = await listaReels(clientId)
  const desde = Date.now() - DIAS_GANADORES * 86_400_000
  const candidatos = reels
    .filter(r => r.supera && !r.enPrueba && !r.deHelm && new Date(r.publicado_en).getTime() >= desde)
    .sort((a, b) => (b.visitas || 0) - (a.visitas || 0))
    .slice(0, max)
  const hechos = []
  for (const r of candidatos) {
    try { hechos.push((await pasarAPrueba(clientId, r.media_id, { motivo: 'supera la mediana' })).fila.id) }
    catch (e) { console.warn('[reels] no pude pasar a prueba', r.media_id, e.message) }
  }
  return hechos
}

// ── Variantes de los reels de prueba que funcionan ─────────────────────────

// Lo que separa las 5: el arranque y el color (como las 3 de Trial reels, y dos
// más). Encuadre, velocidad y recorte los sortea la semilla, dentro de los topes
// de reglas.js. Sin espejo: le da la vuelta a los textos quemados.
const PLANES = [
  { arranque: 'normal', color: 'calido' },
  { arranque: 'avance', color: 'neutro' },
  { arranque: 'normal', color: 'contraste', recorte: 1 },
  { arranque: 'avance', color: 'frio' },
  { arranque: 'normal', color: 'frio', recorte: 0.5 },
]
export const ajustesDe = (semilla, i) => normalizaAjustes({ ...PLANES[i % PLANES.length] }, `${semilla}:${i}`)

/**
 * Saca las 5 variantes de un reel de prueba que funciona, en su carpeta
 * (<carpeta>/variantes-<id>/v1..v5.mp4) y las programa una al día durante los
 * 5 días siguientes (o el siguiente hueco libre de cada uno).
 */
export async function creaVariantes(fila) {
  const cfg = await configDe(fila.client_id)
  if (!fila.video || !fs.existsSync(fila.video)) throw falla('El vídeo del reel ya no está en el minipc.', 410)
  const dir = path.join(fila.carpeta || path.dirname(fila.video), `variantes-${String(fila.id).slice(0, 8)}`)
  await fsp.mkdir(dir, { recursive: true })
  const hoy = diaMadrid(Date.now())
  const nuevas = []
  for (let i = 0; i < VARIANTES; i++) {
    const salida = path.join(dir, `v${i + 1}.mp4`)
    const ajustes = ajustesDe(fila.id, i)
    if (!fs.existsSync(salida)) await procesaVariante({ entrada: fila.video, salida, ajustes })
    await fsp.writeFile(path.join(dir, `v${i + 1}.txt`), fila.caption || '')
    const cuando = await siguienteHueco(fila.client_id, sumaDias(hoy, i + 1), cfg.tope_diario)
    nuevas.push({
      client_id: fila.client_id, origen: 'variante', padre_id: fila.id, media_origen: fila.media_origen,
      generacion: (fila.generacion || 0) + 1, carpeta: dir, video: salida, caption: fila.caption || '',
      trial: true, publicar_en: cuando.toISOString(),
    })
  }
  await fsp.writeFile(path.join(dir, 'ajustes.json'), JSON.stringify(PLANES.map((_, i) => ajustesDe(fila.id, i)), null, 2))
  const { error } = await supabase.from(TABLA).insert(nuevas)
  if (error) throw error
  await supabase.from(TABLA).update({ variantes_hechas: true, updated_at: new Date().toISOString() }).eq('id', fila.id)
  return nuevas.length
}

/** Trae las métricas de lo que HELM ha publicado en los últimos 14 días. */
export async function actualizaMetricas(clientId) {
  const desde = new Date(Date.now() - 14 * 86_400_000).toISOString()
  const { data: filas } = await supabase.from(TABLA).select('id, media_id')
    .eq('client_id', clientId).eq('estado', 'publicado').not('media_id', 'is', null).gte('publicado_en', desde)
  if (!filas?.length) return 0
  const { token } = await getToken(supabase, clientId)
  let n = 0
  for (const f of filas) {
    const ins = await getInsights(token, { id: f.media_id, media_product_type: 'REELS', media_type: 'VIDEO' })
    if (!Object.keys(ins).length) continue
    await supabase.from(TABLA).update({ metricas: { ...ins, visitas: Number(ins.views || 0) }, metricas_en: new Date().toISOString() }).eq('id', f.id)
    n++
  }
  return n
}

/**
 * Juzga los reels de prueba que ya llevan 48 h: el que supera la mediana entra
 * en «reels que funcionan» y saca sus 5 variantes.
 */
export async function evaluaPrueba(clientId) {
  const { medianaPrueba } = await listaReels(clientId)
  const { data: filas } = await supabase.from(TABLA).select('*')
    .eq('client_id', clientId).eq('trial', true).eq('estado', 'publicado').eq('variantes_hechas', false)
    .not('metricas', 'is', null)
  let variantes = 0
  for (const f of filas || []) {
    if (!juzgable(f.publicado_en)) continue
    const funciona = supera(visitasDe(f.metricas), medianaPrueba)
    if (f.funciona !== funciona) await supabase.from(TABLA).update({ funciona }).eq('id', f.id)
    if (!funciona) continue
    try { variantes += await creaVariantes({ ...f, funciona }) }
    catch (e) { console.warn('[reels] variantes de', f.id, e.message) }
  }
  return variantes
}

// ── Publicar ───────────────────────────────────────────────────────────────

/** Sube el MP4 al bucket público `helm` (Meta lo descarga de ahí) y da su URL. */
async function urlPublica(ruta) {
  const objeto = `reels/${crypto.randomUUID()}.mp4`
  const { error } = await supabase.storage.from('helm').upload(objeto, await fsp.readFile(ruta), { contentType: 'video/mp4', upsert: false })
  if (error) throw falla('No se pudo subir el vídeo al almacén: ' + error.message, 502)
  const base = (process.env.HELM_PUBLIC_URL || '').replace(/\/$/, '')
  const candidatas = [
    base ? `${base}/api/db/storage/v1/object/public/helm/${objeto}` : null,
    supabase.storage.from('helm').getPublicUrl(objeto).data.publicUrl,
  ].filter(Boolean)
  for (const url of candidatas) {
    const r = await fetch(url, { headers: { Range: 'bytes=0-0' } }).catch(() => null)
    if (r && (r.ok || r.status === 206)) return { url, objeto }
  }
  await supabase.storage.from('helm').remove([objeto]).catch(() => {})
  throw falla('La URL pública del vídeo no responde: Meta no podría descargarlo.', 502)
}

/**
 * Un reel suelto del auto-publicador ya publicado se mueve, con su .txt, a la
 * carpeta publicado/ de al lado (<fecha>-<nombre>), como hacía publica.sh: así
 * nunca se vuelve a coger. Devuelve la ruta nueva del vídeo.
 */
export async function aPublicado(video) {
  const dir = path.dirname(video)
  const destino = path.join(path.dirname(dir), 'publicado')
  await fsp.mkdir(destino, { recursive: true })
  const f = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date()).replace(/[-: ]/g, '').replace(/^(\d{8})(\d{4})$/, '$1-$2')
  const base = path.basename(video)
  const nuevo = path.join(destino, `${f}-${base}`)
  await fsp.rename(video, nuevo)
  const txt = video.replace(/\.(mp4|mov)$/i, '.txt')
  if (txt !== video && fs.existsSync(txt)) await fsp.rename(txt, path.join(destino, `${f}-${path.basename(txt)}`)).catch(() => {})
  return nuevo
}

/** Lo publicado hoy (Madrid) por HELM en la cuenta de este perfil. */
async function publicadosHoy(clientId) {
  const ini = horaMadrid(diaMadrid(Date.now()), 0).toISOString()
  const { count } = await supabase.from(TABLA).select('id', { count: 'exact', head: true })
    .eq('client_id', clientId).in('estado', ['publicado', 'publicando', 'dudoso']).gte('publicado_en', ini)
  return count || 0
}

/**
 * Publica una fila de la cola. Se la queda con un update condicionado
 * (pendiente → publicando), así dos procesos nunca publican la misma.
 */
export async function publicaFila(id) {
  const { data: fila } = await supabase.from(TABLA)
    .update({ estado: 'publicando', publicado_en: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', id).eq('estado', 'pendiente').select('*').maybeSingle()
  if (!fila) return null
  let subido = null
  try {
    if (!fs.existsSync(fila.video)) throw falla('El vídeo ya no está en el minipc.', 410)
    const { url, objeto } = await urlPublica(fila.video)
    subido = objeto
    const r = await publicaReel(supabase, fila.client_id, { videoUrl: url, caption: fila.caption || '', trial: fila.trial, shareToFeed: true })
    const movido = fila.origen === 'auto-publicador' ? await aPublicado(fila.video).catch(() => null) : null
    await supabase.from(TABLA).update({
      estado: 'publicado', media_id: r.mediaId || null, permalink: r.permalink || null,
      publicado_en: new Date().toISOString(), error: null, updated_at: new Date().toISOString(),
      ...(movido ? { video: movido } : {}),
    }).eq('id', id)
    return { ok: true, mediaId: r.mediaId, permalink: r.permalink }
  } catch (e) {
    const intentos = (fila.intentos || 0) + 1
    // Dudoso: no se sabe si salió. No se reintenta solo, para no publicarlo dos veces.
    const estado = e?.dudoso ? 'dudoso' : (intentos >= 3 || e?.statusCode === 410 ? 'fallo' : 'pendiente')
    await supabase.from(TABLA).update({
      estado, intentos, error: String(e?.message || e).slice(0, 500),
      publicado_en: estado === 'dudoso' ? fila.publicado_en : null,
      publicar_en: estado === 'pendiente' ? new Date(Date.now() + 30 * 60_000).toISOString() : fila.publicar_en,
      updated_at: new Date().toISOString(),
    }).eq('id', id)
    return { ok: false, estado, error: e?.message || String(e) }
  } finally {
    if (subido) await supabase.storage.from('helm').remove([subido]).catch(() => {})
  }
}

/** Publica lo que ya toca de la cola, sin pasarse del tope diario de cada perfil. */
export async function publicaPendientes({ max = 10 } = {}) {
  const { data: filas } = await supabase.from(TABLA).select('id, client_id')
    .eq('estado', 'pendiente').lte('publicar_en', new Date().toISOString())
    .order('publicar_en', { ascending: true }).limit(100)
  const hechos = []
  const topes = new Map()
  for (const f of filas || []) {
    if (hechos.length >= max) break
    if (!topes.has(f.client_id)) topes.set(f.client_id, (await configDe(f.client_id)).tope_diario)
    if ((await publicadosHoy(f.client_id)) >= topes.get(f.client_id)) continue
    const r = await publicaFila(f.id)
    if (r) hechos.push({ id: f.id, ...r })
  }
  return hechos
}

/** Lo que hace el ciclo automático en un perfil con `auto`. */
export async function cicloPerfil(clientId, { sincronizar } = {}) {
  if (sincronizar) await sincronizar(clientId)
  const metricas = await actualizaMetricas(clientId).catch(e => { console.warn('[reels] métricas', e.message); return 0 })
  const ganadores = await detectaGanadores(clientId)
  const variantes = await evaluaPrueba(clientId)
  return { metricas, ganadores: ganadores.length, variantes }
}
