// HELM — X (Twitter): conectar la cuenta del perfil y publicar un vídeo.
//
// API v2 con OAuth 2.0 (Authorization Code con PKCE), app «confidencial»: el
// intercambio del code va con Basic auth (client id + secreto).
//   · El access token dura 2 horas; con `offline.access` llega un refresh token,
//     que ROTA: cada renovación devuelve uno nuevo y el viejo deja de valer.
//   · La subida de vídeo es la de v2 (/2/media/upload/initialize, append,
//     finalize y status) y necesita el scope `media.write`.
//
// Variables de entorno: X_CLIENT_ID, X_CLIENT_SECRET.
import {
  RedError, pedir, pkce, tokenVigente, cargaVideo, espera, avisa,
} from './comun.js'
import { textoX } from './texto.js'

const AUTH = 'https://x.com/i/oauth2/authorize'
const API = 'https://api.x.com'
export const X_SCOPES = ['tweet.read', 'tweet.write', 'users.read', 'media.write', 'offline.access']
const NOMBRE = 'X'

export const xCredsMissing = () => !process.env.X_CLIENT_ID || !process.env.X_CLIENT_SECRET

const basic = () => 'Basic ' + Buffer.from(`${process.env.X_CLIENT_ID}:${process.env.X_CLIENT_SECRET}`).toString('base64')

export function xAuthUrl({ state, redirectUri, nonce: n }) {
  const { challenge } = pkce(n)
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: process.env.X_CLIENT_ID || '',
    redirect_uri: redirectUri,
    scope: X_SCOPES.join(' '),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  })
  return `${AUTH}?${q}`
}

async function token(body) {
  const { data } = await pedir(NOMBRE, `${API}/2/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: basic() },
    body: new URLSearchParams(body),
  })
  return {
    accessToken: data.access_token,
    // Rota: si no viene, se conserva el anterior (lo hace quien llama).
    refreshToken: data.refresh_token || null,
    expiresAt: Date.now() + (Number(data.expires_in) || 7200) * 1000,
    scopes: data.scope || null,
  }
}

/** code → { accessToken, refreshToken, expiresAt, scopes, cuenta }. */
export async function xCallback({ code, redirectUri, nonce: n }) {
  const t = await token({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: pkce(n).verifier, client_id: process.env.X_CLIENT_ID || '' })
  const { data } = await pedir(NOMBRE, `${API}/2/users/me?user.fields=profile_image_url,username,name`, { headers: { Authorization: `Bearer ${t.accessToken}` } })
  const u = data?.data || {}
  return { ...t, cuenta: { id: u.id || null, usuario: u.username || null, nombre: u.name || null, foto: u.profile_image_url || null } }
}

export async function xRenovar(cfg) {
  const t = await token({ grant_type: 'refresh_token', refresh_token: cfg.refreshToken, client_id: process.env.X_CLIENT_ID || '' })
  return { ...t, refreshToken: t.refreshToken || cfg.refreshToken }
}

export const xToken = (supabase, clientId) => tokenVigente(supabase, clientId, 'x', { nombre: NOMBRE, renovar: xRenovar })

// ── Subida del vídeo (v2) ────────────────────────────────────────────────────
const TROZO = 4 * 1024 * 1024 // X admite hasta 5 MB por trozo

async function subeVideo(tok, buf, tipo, onEstado) {
  const auth = { Authorization: `Bearer ${tok}` }
  const { data: ini } = await pedir(NOMBRE, `${API}/2/media/upload/initialize`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ media_type: tipo === 'video/quicktime' ? 'video/quicktime' : 'video/mp4', total_bytes: buf.length, media_category: 'tweet_video' }),
  })
  const id = ini?.data?.id
  if (!id) throw new RedError('X no devolvió el id de la subida', 502)
  for (let i = 0, seg = 0; i < buf.length; i += TROZO, seg++) {
    const fd = new FormData()
    fd.append('segment_index', String(seg))
    fd.append('media', new Blob([buf.subarray(i, i + TROZO)]), 'trozo')
    await pedir(NOMBRE, `${API}/2/media/upload/${id}/append`, { method: 'POST', headers: auth, body: fd, timeoutMs: 120_000 })
    avisa(onEstado, 'subiendo', seg)
  }
  const { data: fin } = await pedir(NOMBRE, `${API}/2/media/upload/${id}/finalize`, { method: 'POST', headers: auth })
  let info = fin?.data?.processing_info
  // Con vídeo, X procesa en segundo plano y dice cuánto esperar.
  for (let i = 0; info && info.state !== 'succeeded' && i < 60; i++) {
    if (info.state === 'failed') throw new RedError(`X no pudo procesar el vídeo: ${info.error?.message || 'sin motivo'}`, 502)
    await espera(Math.min(Math.max(Number(info.check_after_secs) || 3, 1), 15) * 1000)
    const { data: st } = await pedir(NOMBRE, `${API}/2/media/upload?command=STATUS&media_id=${id}`, { headers: auth })
    info = st?.data?.processing_info
    avisa(onEstado, info?.state || 'procesando', i)
  }
  if (info && info.state !== 'succeeded') throw new RedError('El vídeo tardó demasiado en procesarse en X', 504)
  return id
}

/**
 * Publica un vídeo en X. Misma forma que publicaReel de Instagram.
 *
 * @param {object} p
 * @param {string} p.video   ruta del minipc o URL pública del MP4
 * @param {string} p.caption el texto de Instagram (se adapta: 280, 2 hashtags)
 * @param {string} [p.texto] el texto ya escrito para X (manda sobre caption)
 * @returns {{ postId, permalink }}
 */
export async function publicaEnX(supabase, clientId, { video, caption = '', texto, onEstado } = {}) {
  const { token: tok, config } = await xToken(supabase, clientId)
  const final = (texto ?? textoX(caption).texto).trim()
  const { buf, tipo } = await cargaVideo(video)
  const mediaId = await subeVideo(tok, buf, tipo, onEstado)
  const { data } = await pedir(NOMBRE, `${API}/2/tweets`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: final, media: { media_ids: [mediaId] } }),
  })
  const postId = data?.data?.id
  if (!postId) throw new RedError('X no confirmó la publicación', 502, { sinRespuesta: true })
  const usuario = config?.cuenta?.usuario
  return { postId, permalink: usuario ? `https://x.com/${usuario}/status/${postId}` : `https://x.com/i/web/status/${postId}` }
}

export const X = { nombre: NOMBRE, credsMissing: xCredsMissing, authUrl: xAuthUrl, callback: xCallback, publica: publicaEnX, pkce: true }
