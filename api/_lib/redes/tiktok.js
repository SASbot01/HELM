// HELM — TikTok: conectar la cuenta del perfil y publicar un vídeo (Direct Post).
//
// Login Kit (OAuth v2) + Content Posting API con `video.publish`.
//   · Access token de 24 h; refresh token de 365 días.
//   · Antes de CADA publicación hay que pedir creator_info: dice qué privacidades
//     admite la cuenta, si tiene apagados comentarios/duo/stitch y la duración
//     máxima. Las normas de TikTok obligan a enseñárselo al usuario y a que él
//     elija (ver src/helm/redes/TiktokPublicar.jsx).
//   · Se sube el archivo (FILE_UPLOAD), no una URL: PULL_FROM_URL exige verificar
//     el dominio en el panel de TikTok y la cola tiene los vídeos en el minipc.
//   · Mientras la app no pase la auditoría de TikTok, solo se puede publicar en
//     privado (SELF_ONLY) y en cuentas privadas: lo que se sube solo lo ve el
//     dueño de la cuenta.
//
// Variables de entorno: TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET.
import { RedError, pedir, pkce, tokenVigente, cargaVideo, espera, avisa } from './comun.js'

const AUTH = 'https://www.tiktok.com/v2/auth/authorize/'
const API = 'https://open.tiktokapis.com'
export const TT_SCOPES = ['user.info.basic', 'video.publish']
const NOMBRE = 'TikTok'

export const ttCredsMissing = () => !process.env.TIKTOK_CLIENT_KEY || !process.env.TIKTOK_CLIENT_SECRET

export function ttAuthUrl({ state, redirectUri, nonce: n }) {
  const { challenge } = pkce(n)
  const q = new URLSearchParams({
    client_key: process.env.TIKTOK_CLIENT_KEY || '',
    response_type: 'code',
    scope: TT_SCOPES.join(','),
    redirect_uri: redirectUri,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  })
  return `${AUTH}?${q}`
}

// TikTok responde 200 con { error: { code } } en muchos fallos: hay que mirarlo.
function compruebaError(data) {
  const code = data?.error?.code
  if (code && code !== 'ok') {
    const caducado = /access_token_invalid|token_expired|scope_not_authorized/i.test(code)
    throw new RedError(caducado ? 'TikTok ya no acepta el permiso de este perfil. Vuelve a conectar la cuenta en Redes.' : `TikTok: ${data.error.message || code}`, caducado ? 401 : 400, { codigo: code })
  }
  return data
}

async function token(body) {
  const { data } = await pedir(NOMBRE, `${API}/v2/oauth/token/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache' },
    body: new URLSearchParams({ client_key: process.env.TIKTOK_CLIENT_KEY || '', client_secret: process.env.TIKTOK_CLIENT_SECRET || '', ...body }),
  })
  if (data?.error && typeof data.error === 'string') throw new RedError(`TikTok: ${data.error_description || data.error}`, 400)
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || null,
    expiresAt: Date.now() + (Number(data.expires_in) || 86_400) * 1000,
    refreshExpiresAt: data.refresh_expires_in ? Date.now() + Number(data.refresh_expires_in) * 1000 : null,
    scopes: data.scope || null,
    openId: data.open_id || null,
  }
}

export async function ttCallback({ code, redirectUri, nonce: n }) {
  const t = await token({ code, grant_type: 'authorization_code', redirect_uri: redirectUri, code_verifier: pkce(n).verifier })
  if (!String(t.scopes || '').includes('video.publish')) {
    throw new RedError('No has dado el permiso de publicar vídeos en TikTok. Vuelve a conectar y acéptalo.', 400)
  }
  const { data } = await pedir(NOMBRE, `${API}/v2/user/info/?fields=open_id,avatar_url,display_name`, { headers: { Authorization: `Bearer ${t.accessToken}` } })
  compruebaError(data)
  const u = data?.data?.user || {}
  return { ...t, cuenta: { id: u.open_id || t.openId, nombre: u.display_name || null, usuario: null, foto: u.avatar_url || null } }
}

export async function ttRenovar(cfg) {
  const t = await token({ grant_type: 'refresh_token', refresh_token: cfg.refreshToken })
  return { accessToken: t.accessToken, expiresAt: t.expiresAt, refreshToken: t.refreshToken || cfg.refreshToken, refreshExpiresAt: t.refreshExpiresAt || cfg.refreshExpiresAt }
}

export const ttToken = (supabase, clientId) => tokenVigente(supabase, clientId, 'tiktok', { nombre: NOMBRE, renovar: ttRenovar })

/**
 * Lo que TikTok obliga a enseñar antes de publicar: avatar y nombre de la
 * cuenta, privacidades que admite, si tiene apagados comentarios/duo/stitch y
 * la duración máxima. Se pide justo antes de enseñar la pantalla de publicar.
 */
export async function creatorInfo(supabase, clientId) {
  const { token: tok } = await ttToken(supabase, clientId)
  const { data } = await pedir(NOMBRE, `${API}/v2/post/publish/creator_info/query/`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json; charset=UTF-8' },
  })
  compruebaError(data)
  const d = data?.data || {}
  return {
    avatar: d.creator_avatar_url || null,
    usuario: d.creator_username || null,
    nombre: d.creator_nickname || null,
    privacidades: d.privacy_level_options || [],
    comentariosApagados: Boolean(d.comment_disabled),
    duoApagado: Boolean(d.duet_disabled),
    stitchApagado: Boolean(d.stitch_disabled),
    maxSegundos: Number(d.max_video_post_duration_sec) || null,
  }
}

// Trozos: hasta 64 MB va en uno solo (chunk_size = tamaño). Por encima, trozos
// de 10 MB (TikTok admite de 5 a 64) y el resto se suma al último, que puede
// llegar a 128 MB: total = floor(tamaño / trozo).
const UNO_SOLO = 64 * 1024 * 1024
const TROZO = 10 * 1024 * 1024
export function planTrozos(size) {
  if (size <= UNO_SOLO) return { chunkSize: size, total: 1 }
  return { chunkSize: TROZO, total: Math.floor(size / TROZO) }
}

/**
 * Valida las opciones que eligió el usuario en la pantalla de TikTok contra
 * creator_info. Lanza 400 con el motivo si algo no cuadra.
 */
export function validaOpciones(op = {}, info) {
  if (!op.privacidad) throw new RedError('Elige quién puede ver el vídeo en TikTok', 400)
  if (info && info.privacidades.length && !info.privacidades.includes(op.privacidad)) {
    throw new RedError('Esa privacidad no está disponible para esta cuenta de TikTok', 400)
  }
  if (!op.consentimiento) throw new RedError('Falta aceptar la Music Usage Confirmation de TikTok', 400)
  if (op.comercial) {
    if (!op.marcaPropia && !op.contenidoDeMarca) throw new RedError('Si es contenido comercial, indica si promocionas tu marca, la de otro o las dos', 400)
    if (op.contenidoDeMarca && op.privacidad === 'SELF_ONLY') throw new RedError('El contenido de marca no puede publicarse como privado («Solo yo»)', 400)
  }
  return true
}

/**
 * Publica en TikTok. Las opciones salen de la pantalla de publicar (el usuario
 * las eligió viendo creator_info), nunca de valores por defecto.
 *
 * @param {object} p
 * @param {string} p.video
 * @param {string} p.texto         el pie ya adaptado (máx. 2.200)
 * @param {object} p.opciones      { privacidad, comentarios, duo, stitch,
 *                                   comercial, marcaPropia, contenidoDeMarca,
 *                                   consentimiento, ia }
 * @returns {{ postId, permalink, publishId, estado }}
 */
export async function publicaEnTiktok(supabase, clientId, { video, texto = '', opciones = {}, onEstado } = {}) {
  const info = await creatorInfo(supabase, clientId)
  validaOpciones(opciones, info)
  const { token: tok } = await ttToken(supabase, clientId)
  const { buf, tipo } = await cargaVideo(video)
  const { chunkSize, total } = planTrozos(buf.length)
  const cuerpo = {
    post_info: {
      title: String(texto).slice(0, 2200),
      privacy_level: opciones.privacidad,
      // Si la cuenta tiene algo apagado, va apagado aunque se pida.
      disable_comment: info.comentariosApagados || !opciones.comentarios,
      disable_duet: info.duoApagado || !opciones.duo,
      disable_stitch: info.stitchApagado || !opciones.stitch,
      brand_content_toggle: Boolean(opciones.comercial && opciones.contenidoDeMarca),
      brand_organic_toggle: Boolean(opciones.comercial && opciones.marcaPropia),
      is_aigc: Boolean(opciones.ia),
    },
    source_info: { source: 'FILE_UPLOAD', video_size: buf.length, chunk_size: chunkSize, total_chunk_count: total },
  }
  const { data } = await pedir(NOMBRE, `${API}/v2/post/publish/video/init/`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify(cuerpo),
  })
  compruebaError(data)
  const publishId = data?.data?.publish_id
  const uploadUrl = data?.data?.upload_url
  if (!publishId || !uploadUrl) throw new RedError('TikTok no dio la URL de subida', 502)

  for (let i = 0; i < total; i++) {
    const ini = i * chunkSize
    const fin = i === total - 1 ? buf.length : ini + chunkSize
    await pedir(NOMBRE, uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': tipo, 'Content-Length': String(fin - ini), 'Content-Range': `bytes ${ini}-${fin - 1}/${buf.length}` },
      body: buf.subarray(ini, fin),
      timeoutMs: 5 * 60_000,
      texto: true,
    })
    avisa(onEstado, 'subiendo', i)
  }

  // TikTok procesa en segundo plano: se mira el estado hasta PUBLISH_COMPLETE.
  for (let i = 0; i < 60; i++) {
    await espera(5000)
    const { data: st } = await pedir(NOMBRE, `${API}/v2/post/publish/status/fetch/`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ publish_id: publishId }),
    })
    compruebaError(st)
    const estado = st?.data?.status
    avisa(onEstado, estado, i)
    if (estado === 'FAILED') throw new RedError(`TikTok no pudo publicar el vídeo (${st?.data?.fail_reason || 'sin motivo'})`, 502)
    if (estado === 'PUBLISH_COMPLETE') {
      const postId = st?.data?.publicaly_available_post_id?.[0] || null // así, con la errata, lo llama TikTok
      const usuario = info.usuario
      return {
        publishId, postId: postId ? String(postId) : publishId, estado,
        // Un vídeo privado no tiene id público: el enlace es al perfil.
        permalink: postId && usuario ? `https://www.tiktok.com/@${usuario}/video/${postId}` : (usuario ? `https://www.tiktok.com/@${usuario}` : null),
      }
    }
  }
  // Subido pero sin confirmar: no se reintenta a ciegas.
  throw new RedError('TikTok sigue procesando el vídeo; míralo en la app antes de reintentar.', 504, { dudoso: true, publishId })
}

export const TIKTOK = { nombre: NOMBRE, credsMissing: ttCredsMissing, authUrl: ttAuthUrl, callback: ttCallback, publica: publicaEnTiktok, pkce: true }
