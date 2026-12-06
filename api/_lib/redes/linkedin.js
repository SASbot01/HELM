// HELM — LinkedIn: conectar la cuenta del perfil y publicar un vídeo.
//
// Dos productos de LinkedIn, según dónde se publique:
//   · En el perfil de la persona: «Sign In with LinkedIn using OpenID Connect»
//     (openid, profile, email) + «Share on LinkedIn» (w_member_social). Los dos
//     se añaden en el panel de la app sin revisión.
//   · En una página de empresa: «Community Management API»
//     (w_organization_social, r_organization_social, rw_organization_admin).
//     Exige solicitud y aprobación de LinkedIn. Se activa con
//     LINKEDIN_ORGANIZACIONES=1 cuando esté aprobada.
//
// API versionada (/rest/…, cabecera LinkedIn-Version AAAAMM). LinkedIn retira
// cada versión al cabo de un año: si empieza a dar 426, sube LINKEDIN_VERSION.
// Access token de 60 días; refresh token solo si LinkedIn lo da a la app
// (Community Management). Sin él, se avisa en el panel para reconectar.
//
// Variables de entorno: LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET,
// LINKEDIN_ORGANIZACIONES, LINKEDIN_VERSION.
import { RedError, pedir, tokenVigente, cargaVideo, espera, avisa } from './comun.js'
import { textoLinkedin, aCommentary } from './texto.js'

const AUTH = 'https://www.linkedin.com/oauth/v2/authorization'
const TOKEN = 'https://www.linkedin.com/oauth/v2/accessToken'
const API = 'https://api.linkedin.com'
const NOMBRE = 'LinkedIn'

export const LI_SCOPES = ['openid', 'profile', 'email', 'w_member_social']
export const LI_SCOPES_ORG = ['w_organization_social', 'r_organization_social', 'rw_organization_admin']
export const conOrganizaciones = () => process.env.LINKEDIN_ORGANIZACIONES === '1'
const version = () => process.env.LINKEDIN_VERSION || '202610'

export const liCredsMissing = () => !process.env.LINKEDIN_CLIENT_ID || !process.env.LINKEDIN_CLIENT_SECRET

export function liAuthUrl({ state, redirectUri }) {
  const scopes = conOrganizaciones() ? [...LI_SCOPES, ...LI_SCOPES_ORG] : LI_SCOPES
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: process.env.LINKEDIN_CLIENT_ID || '',
    redirect_uri: redirectUri,
    state,
    scope: scopes.join(' '),
  })
  return `${AUTH}?${q}`
}

const cab = (tok, extra = {}) => ({
  Authorization: `Bearer ${tok}`,
  'LinkedIn-Version': version(),
  'X-Restli-Protocol-Version': '2.0.0',
  ...extra,
})

async function token(body) {
  const { data } = await pedir(NOMBRE, TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: process.env.LINKEDIN_CLIENT_ID || '', client_secret: process.env.LINKEDIN_CLIENT_SECRET || '', ...body }),
  })
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || null,
    expiresAt: Date.now() + (Number(data.expires_in) || 5_184_000) * 1000,
    refreshExpiresAt: data.refresh_token_expires_in ? Date.now() + Number(data.refresh_token_expires_in) * 1000 : null,
    scopes: data.scope || null,
  }
}

/** Las páginas de empresa que administra la cuenta (si hay Community Management). */
export async function organizaciones(tok) {
  const { data } = await pedir(NOMBRE, `${API}/rest/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED`, { headers: cab(tok) })
  const urns = (data?.elements || []).map(e => e.organization).filter(Boolean)
  const out = []
  for (const urn of urns.slice(0, 20)) {
    const id = urn.split(':').pop()
    const { data: o } = await pedir(NOMBRE, `${API}/rest/organizations/${id}`, { headers: cab(tok) }).catch(() => ({ data: {} }))
    out.push({ urn, nombre: o?.localizedName || `Página ${id}` })
  }
  return out
}

export async function liCallback({ code, redirectUri }) {
  const t = await token({ grant_type: 'authorization_code', code, redirect_uri: redirectUri })
  const { data: u } = await pedir(NOMBRE, `${API}/v2/userinfo`, { headers: { Authorization: `Bearer ${t.accessToken}` } })
  if (!u?.sub) throw new RedError('LinkedIn no ha dicho qué cuenta se ha conectado', 502)
  const persona = `urn:li:person:${u.sub}`
  const orgs = conOrganizaciones() && String(t.scopes || '').includes('w_organization_social')
    ? await organizaciones(t.accessToken).catch(() => [])
    : []
  return {
    ...t,
    cuenta: { id: persona, nombre: u.name || null, usuario: u.email || null, foto: u.picture || null },
    organizaciones: orgs,
    // Dónde se publica: en el perfil de la persona hasta que se elija una página.
    autor: persona,
  }
}

export async function liRenovar(cfg) {
  const t = await token({ grant_type: 'refresh_token', refresh_token: cfg.refreshToken })
  return { accessToken: t.accessToken, expiresAt: t.expiresAt, refreshToken: t.refreshToken || cfg.refreshToken, refreshExpiresAt: t.refreshExpiresAt || cfg.refreshExpiresAt }
}

// Sin refresh token: se usa el que hay hasta que caduque (60 días).
export const liToken = (supabase, clientId) => tokenVigente(supabase, clientId, 'linkedin', { nombre: NOMBRE, renovar: liRenovar, margenMs: 24 * 3600_000 })

async function subeVideo(tok, owner, buf, onEstado) {
  const { data: ini } = await pedir(NOMBRE, `${API}/rest/videos?action=initializeUpload`, {
    method: 'POST',
    headers: cab(tok, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ initializeUploadRequest: { owner, fileSizeBytes: buf.length, uploadCaptions: false, uploadThumbnail: false } }),
  })
  const v = ini?.value || {}
  if (!v.video || !v.uploadInstructions?.length) throw new RedError('LinkedIn no dio las instrucciones de subida', 502)
  const partes = []
  for (const [i, ins] of v.uploadInstructions.entries()) {
    const { res } = await pedir(NOMBRE, ins.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: buf.subarray(ins.firstByte, ins.lastByte + 1),
      timeoutMs: 5 * 60_000,
      texto: true,
    })
    partes.push(res.headers.get('etag'))
    avisa(onEstado, 'subiendo', i)
  }
  await pedir(NOMBRE, `${API}/rest/videos?action=finalizeUpload`, {
    method: 'POST',
    headers: cab(tok, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ finalizeUploadRequest: { video: v.video, uploadToken: v.uploadToken || '', uploadedPartIds: partes } }),
    texto: true,
  })
  // Hasta que no está AVAILABLE, el post sale sin vídeo o falla.
  for (let i = 0; i < 60; i++) {
    const { data: st } = await pedir(NOMBRE, `${API}/rest/videos/${encodeURIComponent(v.video)}`, { headers: cab(tok) })
    avisa(onEstado, st?.status || 'procesando', i)
    if (st?.status === 'AVAILABLE') return v.video
    if (st?.status === 'PROCESSING_FAILED') throw new RedError('LinkedIn no pudo procesar el vídeo', 502)
    await espera(5000)
  }
  throw new RedError('El vídeo tardó demasiado en procesarse en LinkedIn', 504)
}

/**
 * Publica un vídeo en LinkedIn, en el perfil de la persona o en la página de
 * empresa elegida (config.autor).
 *
 * @param {object} p
 * @param {string} p.video
 * @param {string} p.caption  el texto de Instagram (se adapta: 3.000, 3 hashtags)
 * @param {string} [p.texto]  el texto ya escrito para LinkedIn (manda sobre caption)
 * @param {string} [p.titulo] título del vídeo (opcional)
 * @returns {{ postId, permalink }}
 */
export async function publicaEnLinkedin(supabase, clientId, { video, caption = '', texto, titulo, onEstado } = {}) {
  const { token: tok, config } = await liToken(supabase, clientId)
  const autor = config.autor || config.cuenta?.id
  if (!autor) throw new RedError('La cuenta de LinkedIn no trae su identificador: vuelve a conectarla', 400)
  const final = (texto ?? textoLinkedin(caption).texto).trim()
  const { buf } = await cargaVideo(video)
  const videoUrn = await subeVideo(tok, autor, buf, onEstado)
  const { res } = await pedir(NOMBRE, `${API}/rest/posts`, {
    method: 'POST',
    headers: cab(tok, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      author: autor,
      commentary: aCommentary(final),
      visibility: 'PUBLIC',
      distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
      content: { media: { id: videoUrn, ...(titulo ? { title: String(titulo).slice(0, 200) } : {}) } },
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
    }),
    texto: true,
  })
  const postId = res.headers.get('x-restli-id') || res.headers.get('x-linkedin-id')
  if (!postId) throw new RedError('LinkedIn no confirmó la publicación', 502, { sinRespuesta: true })
  return { postId, permalink: `https://www.linkedin.com/feed/update/${postId}/` }
}

export const LINKEDIN = { nombre: NOMBRE, credsMissing: liCredsMissing, authUrl: liAuthUrl, callback: liCallback, publica: publicaEnLinkedin }
