// HELM — lo común a las redes donde se publican los reels además de Instagram:
// X, YouTube (Shorts), TikTok y LinkedIn.
//
// Mismo contrato que Instagram y Google: cada perfil (client_id) conecta SU
// cuenta con un OAuth normal y el token vive en `user_integrations` (service =
// la red), que tiene RLS negando al rol anónimo. El navegador nunca ve un token.
//
// Las claves de cada app (client id y secreto) van en variables de entorno, nunca
// en el código. Sin ellas la red sale como «sin configurar» y no hay botón que
// falle. Ver docs/redes-sociales.md.
//
// Sin SDK a propósito, como en google.js: son unos pocos fetch por red.
import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'

export const REDES = ['x', 'youtube', 'tiktok', 'linkedin']

export class RedError extends Error {
  constructor(message, statusCode = 502, extra = {}) {
    super(message)
    this.statusCode = statusCode
    Object.assign(this, extra)
  }
}

const TIMEOUT_MS = 30_000

/**
 * fetch con tiempo de espera y errores en castellano.
 *
 * Sin respuesta NO es lo mismo que «no»: la petición pudo llegar y hacerse. Esos
 * errores salen con `sinRespuesta = true`, igual que en instagram.js, para que
 * quien publica no reintente a ciegas y saque el vídeo dos veces.
 *
 * @param {string} red      nombre para los mensajes ('X', 'YouTube'…)
 * @param {object} opciones las de fetch + `timeoutMs`, `caducado(res, data)` y
 *                          `texto` (no intentar leer JSON)
 */
export async function pedir(red, url, opciones = {}) {
  const { timeoutMs = TIMEOUT_MS, caducado, texto = false, ...resto } = opciones
  let r
  try {
    r = await fetch(url, { ...resto, signal: AbortSignal.timeout(timeoutMs) })
  } catch (err) {
    const e = new RedError(
      err.name === 'TimeoutError' || err.name === 'AbortError' ? `${red} no responde` : `No se ha podido hablar con ${red}: ${err.message}`,
      502,
    )
    e.sinRespuesta = true
    throw e
  }
  const crudo = await r.text().catch(() => '')
  let data = {}
  if (!texto && crudo) { try { data = JSON.parse(crudo) } catch { data = { _texto: crudo.slice(0, 500) } } }
  if (!r.ok) {
    const msg = mensajeDeError(data) || `Error ${r.status}`
    if (r.status === 401 || caducado?.(r, data)) {
      throw new RedError(`${red} ya no acepta el permiso de este perfil. Vuelve a conectar la cuenta en Redes.`, 401, { detalle: msg })
    }
    throw new RedError(`${red}: ${msg}`, r.status >= 500 ? 502 : r.status, { sinRespuesta: r.status >= 500 })
  }
  return { data: texto ? crudo : data, res: r }
}

// Cada red da el motivo en un sitio distinto.
function mensajeDeError(d) {
  if (!d || typeof d !== 'object') return null
  if (typeof d.error === 'string') return d.error_description || d.error
  return d.error?.message // Google, TikTok
    || d.errors?.[0]?.message || d.detail || d.title // X
    || d.message // LinkedIn
    || d.error_description || d._texto || null
}

// ── Redirect de cada red ─────────────────────────────────────────────────────
// Ruta limpia, sin `?`: X, TikTok y LinkedIn comparan el redirect carácter a
// carácter y Meta ya nos enseñó que hay paneles que no admiten parámetros. Una
// sola ruta con la red al final (api/redes/callback/[red].js).
export function redirectUri(red, req) {
  const path = `/api/redes/callback/${red}`
  // REDES_OAUTH_URL y no HELM_OAUTH_URL: esa existe para Meta, que aún tiene
  // registrado el dominio viejo. Las apps nuevas se dan de alta con helmm.app.
  const base = process.env.REDES_OAUTH_URL || process.env.HELM_PUBLIC_URL
  if (base) return `${base.trim().replace(/\/$/, '')}${path}`
  const fwdHost = req?.headers?.['x-forwarded-host']
  if (fwdHost) return `${req.headers['x-forwarded-proto'] || 'https'}://${fwdHost}${path}`
  return `${req?.headers?.['x-forwarded-proto'] || 'http'}://${req?.headers?.host || 'localhost:5173'}${path}`
}

// ── PKCE sin guardar nada ────────────────────────────────────────────────────
// X exige PKCE y TikTok lo acepta. El `code_verifier` no puede ir en el state
// (viaja en la URL) ni hace falta guardarlo: sale de un HMAC del secreto del
// servidor con un nonce que sí va en el state firmado. Solo el servidor puede
// rehacerlo.
export function pkce(nonce) {
  const secreto = process.env.JWT_SECRET || ''
  if (!secreto) throw new RedError('Al servidor le falta JWT_SECRET', 500)
  const verifier = crypto.createHmac('sha256', secreto).update(`pkce:${nonce}`).digest('base64url')
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url')
  return { verifier, challenge }
}

export const nonce = () => crypto.randomBytes(16).toString('base64url')

// ── Config por perfil ────────────────────────────────────────────────────────
export async function getRedConfig(supabase, clientId, red) {
  const { data } = await supabase
    .from('user_integrations')
    .select('id, config, enabled, updated_at')
    .eq('client_id', clientId).eq('service', red)
    .is('member_id', null)
    .maybeSingle()
  return data || null
}

export async function saveRedConfig(supabase, clientId, red, config, enabled = true) {
  const existing = await getRedConfig(supabase, clientId, red)
  const row = { client_id: clientId, service: red, config, enabled, updated_at: new Date().toISOString() }
  if (existing) {
    const { error } = await supabase.from('user_integrations').update(row).eq('id', existing.id)
    if (error) throw error
    return { ...existing, ...row }
  }
  const { data, error } = await supabase.from('user_integrations').insert(row).select().single()
  if (error) throw error
  return data
}

export async function borraRedConfig(supabase, clientId, red) {
  const row = await getRedConfig(supabase, clientId, red)
  if (!row) return false
  const { error } = await supabase.from('user_integrations').delete().eq('id', row.id)
  if (error) throw error
  return true
}

/**
 * Token válido de una red, renovándolo si le queda menos de `margenMs`.
 *
 * `renovar(config)` devuelve los campos nuevos ({ accessToken, refreshToken,
 * expiresAt }) o lanza. Si la renovación falla pero el token aún vale, se sigue
 * con el viejo (como getToken de Instagram).
 */
export async function tokenVigente(supabase, clientId, red, { nombre, renovar, margenMs = 5 * 60_000 }) {
  const row = await getRedConfig(supabase, clientId, red)
  const cfg = row?.config || {}
  if (!row?.enabled || !cfg.accessToken) throw new RedError(`Este perfil no tiene ${nombre} conectado`, 400)
  const caduca = Number(cfg.expiresAt) || 0
  if (!caduca || caduca - Date.now() > margenMs) return { token: cfg.accessToken, config: cfg, row }
  if (!cfg.refreshToken || !renovar) {
    if (caduca > Date.now()) return { token: cfg.accessToken, config: cfg, row }
    throw new RedError(`El permiso de ${nombre} de este perfil ha caducado. Vuelve a conectar la cuenta en Redes.`, 401)
  }
  try {
    const fresco = await renovar(cfg)
    const next = { ...cfg, ...fresco, renovadoEn: new Date().toISOString() }
    await saveRedConfig(supabase, clientId, red, next)
    return { token: next.accessToken, config: next, row }
  } catch (err) {
    if (caduca > Date.now()) return { token: cfg.accessToken, config: cfg, row }
    // Revocado: los tokens se borran ya (lo promete la política de privacidad).
    await borraRedConfig(supabase, clientId, red).catch(() => {})
    throw new RedError(`${nombre} ha revocado el permiso de este perfil. Vuelve a conectar la cuenta en Redes.`, 401, { detalle: err.message })
  }
}

// ── El vídeo ─────────────────────────────────────────────────────────────────
// Los reels de la cola son archivos del minipc (helm_reels_cola.video); los que
// se suben desde el panel, URLs públicas del bucket. Las cuatro redes quieren
// los BYTES (ninguna baja de una URL sin verificar antes el dominio), así que
// se carga entero: un reel pesa decenas de MB, cabe en memoria.
const MAX_VIDEO = 512 * 1024 * 1024

export async function cargaVideo(video) {
  if (!video) throw new RedError('Falta el vídeo', 400)
  if (/^https?:\/\//i.test(video)) {
    const r = await fetch(video, { signal: AbortSignal.timeout(120_000) }).catch(e => { throw new RedError(`No se ha podido bajar el vídeo: ${e.message}`, 502) })
    if (!r.ok) throw new RedError(`No se ha podido bajar el vídeo (${r.status})`, 502)
    const buf = Buffer.from(await r.arrayBuffer())
    if (buf.length > MAX_VIDEO) throw new RedError('El vídeo pesa demasiado', 413)
    return { buf, tipo: r.headers.get('content-type')?.split(';')[0] || 'video/mp4' }
  }
  if (!fs.existsSync(video)) throw new RedError('El vídeo ya no está en el minipc', 410)
  const st = await fsp.stat(video)
  if (st.size > MAX_VIDEO) throw new RedError('El vídeo pesa demasiado', 413)
  return { buf: await fsp.readFile(video), tipo: /\.mov$/i.test(video) ? 'video/quicktime' : 'video/mp4' }
}

export const espera = (ms) => new Promise(r => setTimeout(r, ms))

// El informador (onEstado) nunca debe tumbar una publicación.
export const avisa = (fn, ...args) => { if (fn) { try { fn(...args) } catch { /* nada */ } } }

export const maskToken = (t) => {
  const s = String(t || '')
  return s.length > 10 ? `${s.slice(0, 4)}…${s.slice(-4)}` : '…'
}
