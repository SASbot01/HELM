// HELM — YouTube (Shorts): conectar el canal del perfil y subir un vídeo.
//
// Un OAuth APARTE del de Google (api/_lib/google.js), a propósito:
//   · google.js pide Calendar y Drive con scopes que no necesitan verificación.
//     `youtube.upload` es un scope SENSIBLE: meterlo allí obligaría a verificar
//     toda la app y, mientras tanto, rompería la conexión de Calendar/Drive.
//   · Aquí solo se piden `youtube.upload` (subir) y `youtube.readonly` (saber
//     qué canal se ha conectado, para enseñarlo y evitar subir al equivocado).
//
// Puede usar el mismo proyecto de Google Cloud (YOUTUBE_CLIENT_ID y
// YOUTUBE_CLIENT_SECRET; o, con YOUTUBE_USA_GOOGLE=1, GOOGLE_CLIENT_ID/SECRET),
// pero el cliente OAuth tiene que tener registrado el redirect
// /api/redes/callback/youtube.
//
// Mientras la app no pase la auditoría de la YouTube Data API, YouTube deja en
// PRIVADO todo lo que sube y la cuota (10.000 unidades/día; una subida gasta
// 1.600) da para unas 6 subidas al día en todo el proyecto.
import { RedError, pedir, tokenVigente, cargaVideo, avisa } from './comun.js'
import { textoYoutube } from './texto.js'

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN = 'https://oauth2.googleapis.com/token'
const API = 'https://www.googleapis.com/youtube/v3'
const UPLOAD = 'https://www.googleapis.com/upload/youtube/v3/videos'
export const YT_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
]
const NOMBRE = 'YouTube'
export const PRIVACIDADES_YT = ['public', 'unlisted', 'private']

// Las de Google (Calendar/Drive) solo si se pide a propósito con
// YOUTUBE_USA_GOOGLE=1: ese cliente OAuth tiene que tener registrado el redirect
// de YouTube, y si no lo tiene el botón fallaría.
const usaGoogle = () => process.env.YOUTUBE_USA_GOOGLE === '1'
const cid = () => process.env.YOUTUBE_CLIENT_ID || (usaGoogle() ? process.env.GOOGLE_CLIENT_ID : '') || ''
const csec = () => process.env.YOUTUBE_CLIENT_SECRET || (usaGoogle() ? process.env.GOOGLE_CLIENT_SECRET : '') || ''
export const ytCredsMissing = () => !cid() || !csec()

export function ytAuthUrl({ state, redirectUri, loginHint }) {
  const q = new URLSearchParams({
    client_id: cid(),
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: YT_SCOPES.join(' '),
    access_type: 'offline', // refresh token
    prompt: 'consent select_account', // refresh token siempre, y elegir canal
    include_granted_scopes: 'false',
    state,
  })
  if (loginHint) q.set('login_hint', loginHint)
  return `${AUTH}?${q}`
}

async function token(body) {
  const { data } = await pedir(NOMBRE, TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: cid(), client_secret: csec(), ...body }),
    caducado: (_r, d) => d?.error === 'invalid_grant',
  })
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || null,
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    scopes: data.scope || null,
  }
}

export async function ytCallback({ code, redirectUri }) {
  const t = await token({ code, redirect_uri: redirectUri, grant_type: 'authorization_code' })
  if (!String(t.scopes || '').includes('youtube.upload')) {
    throw new RedError('No has marcado el permiso de subir vídeos a YouTube. Vuelve a conectar y deja marcadas todas las casillas.', 400)
  }
  const { data } = await pedir(NOMBRE, `${API}/channels?part=snippet&mine=true`, { headers: { Authorization: `Bearer ${t.accessToken}` } })
  const c = data?.items?.[0]
  if (!c) throw new RedError('Esa cuenta de Google no tiene canal de YouTube. Crea el canal y vuelve a conectar.', 400)
  return {
    ...t,
    cuenta: {
      id: c.id,
      nombre: c.snippet?.title || null,
      usuario: c.snippet?.customUrl || null,
      foto: c.snippet?.thumbnails?.default?.url || null,
    },
  }
}

export async function ytRenovar(cfg) {
  const t = await token({ refresh_token: cfg.refreshToken, grant_type: 'refresh_token' })
  return { accessToken: t.accessToken, expiresAt: t.expiresAt, refreshToken: t.refreshToken || cfg.refreshToken }
}

export const ytToken = (supabase, clientId) => tokenVigente(supabase, clientId, 'youtube', { nombre: NOMBRE, renovar: ytRenovar })

/**
 * Sube un Short. YouTube lo trata como Short si es vertical (o cuadrado) y dura
 * 3 minutos o menos; #Shorts en el título ayuda.
 *
 * @param {object} p
 * @param {string} p.video        ruta del minipc o URL pública
 * @param {string} p.caption      el texto de Instagram (de él salen título y descripción)
 * @param {string} [p.titulo]     título ya escrito (máx. 100)
 * @param {string} [p.descripcion]
 * @param {'public'|'unlisted'|'private'} [p.privacidad] por defecto la del perfil o 'public'
 * @returns {{ postId, permalink, privacidad }}
 */
export async function publicaEnYoutube(supabase, clientId, { video, caption = '', titulo, descripcion, privacidad, paraNinos = false, onEstado } = {}) {
  const { token: tok, config } = await ytToken(supabase, clientId)
  const auto = textoYoutube(caption, { titulo })
  const priv = PRIVACIDADES_YT.includes(privacidad) ? privacidad : (config.privacidad || 'public')
  const { buf, tipo } = await cargaVideo(video)
  const meta = {
    snippet: {
      title: (titulo ? textoYoutube('', { titulo }).titulo : auto.titulo),
      description: descripcion ?? auto.descripcion,
      tags: auto.tags,
      categoryId: config.categoria || '22', // People & Blogs
    },
    status: { privacyStatus: priv, selfDeclaredMadeForKids: Boolean(paraNinos), embeddable: true },
  }
  // Subida reanudable: primero los metadatos (devuelve la URL de subida) y
  // luego los bytes de una vez.
  const { res } = await pedir(NOMBRE, `${UPLOAD}?uploadType=resumable&part=snippet,status`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tok}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(buf.length),
      'X-Upload-Content-Type': tipo,
    },
    body: JSON.stringify(meta),
  })
  const destino = res.headers.get('location')
  if (!destino) throw new RedError('YouTube no dio la URL de subida', 502)
  avisa(onEstado, 'subiendo', 0)
  const { data } = await pedir(NOMBRE, destino, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${tok}`, 'Content-Type': tipo, 'Content-Length': String(buf.length) },
    body: buf,
    timeoutMs: 15 * 60_000,
  })
  if (!data?.id) throw new RedError('YouTube no confirmó la subida', 502, { sinRespuesta: true })
  // Sin la auditoría, YouTube lo deja en privado aunque se pida público: se
  // devuelve lo que ha quedado de verdad para que el panel lo diga.
  return { postId: data.id, permalink: `https://youtube.com/shorts/${data.id}`, privacidad: data.status?.privacyStatus || priv }
}

export const YOUTUBE = { nombre: NOMBRE, credsMissing: ytCredsMissing, authUrl: ytAuthUrl, callback: ytCallback, publica: publicaEnYoutube }
