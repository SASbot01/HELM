// HELM — Instagram por perfil de negocio, sin SDK.
//
// Qué se conecta y qué NO. Esto usa la "Instagram API with Instagram Login"
// (graph.instagram.com): la cuenta entra con SU usuario de Instagram y no hace
// falta que tenga una página de Facebook enlazada, que es la parte que tumba a
// la mitad de la gente cuando se conecta por la vía de Facebook Login. Exige,
// eso sí, cuenta PROFESIONAL (empresa o creador): una cuenta personal no tiene
// métricas que dar, ni por la API ni en la propia app.
//
// Dos formas de enlazar, y las dos acaban en el mismo sitio:
//   · OAuth  — si el servidor tiene IG_APP_ID / IG_APP_SECRET (ver docs abajo).
//   · A mano — pegando un token de larga duración generado en el panel de Meta.
//     Es la salida para quien todavía no tiene la app de Meta revisada, que
//     tarda semanas: sin esto la sección no se puede probar hasta entonces.
//
// El token de larga duración dura 60 días y se renueva solo (`refresh_access_token`)
// mientras alguien entre en la sección de vez en cuando. Vive en
// `user_integrations` (service='instagram'), que tiene RLS negando al rol
// anónimo: el navegador nunca lo ve.
import { todasLasFilas } from './filas.js'

const API = 'https://graph.instagram.com'
const VERSION = 'v23.0'
const OAUTH_AUTH = 'https://www.instagram.com/oauth/authorize'
const OAUTH_TOKEN = 'https://api.instagram.com/oauth/access_token'
const TIMEOUT_MS = 20_000

// Lo mínimo para leer el perfil y las métricas de sus publicaciones. Nada de
// publicar ni de leer mensajes: esta sección solo mira.
export const IG_SCOPES = ['instagram_business_basic', 'instagram_business_manage_insights']
// El setter de Instagram (api/_lib/setter-ig.js) necesita además leer y
// contestar los DM. Solo se pide al encender el setter, no al conectar para
// métricas: es el permiso que más mira Meta en la revisión de la app.
export const IG_SCOPES_MENSAJES = [...IG_SCOPES, 'instagram_business_manage_messages']
// Para PUBLICAR reels desde HELM (crearContenedorReel/publicarContenedor, abajo).
// Es un permiso avanzado: en modo desarrollo solo funciona con cuentas que sean
// tester/rol de la app; para cuentas de clientes hace falta App Review +
// verificación de empresa de Meta. Va en un scope aparte y opt-in (flag
// `publicar`), para no tocar las conexiones solo-métricas que ya existen.
export const IG_SCOPES_PUBLICAR = [...IG_SCOPES, 'instagram_business_content_publish']

export const igCredsMissing = () => !process.env.IG_APP_ID || !process.env.IG_APP_SECRET

class IgError extends Error {
  constructor(message, statusCode) {
    super(message)
    this.statusCode = statusCode
  }
}

// Lo que se enseña cuando Meta ya no acepta el token (lo ha cancelado o ha
// caducado): su texto viene en inglés y no dice qué hacer.
const IG_CADUCADO = 'Meta ha cancelado el permiso de Instagram de este perfil. Vuelve a conectarlo en Ajustes → Integraciones → Instagram.'

// La URL que Meta tiene registrada como redirect. Debe coincidir carácter a
// carácter con la del panel, así que manda la variable de entorno y lo demás es
// deducción para desarrollo.
//
// Ruta limpia, sin `?action=`, al revés que Google: el campo "URI de
// redireccionamiento válidos" del panel de Meta rechaza las URL con
// parámetros. De ahí que exista api/instagram/callback.js.
export function igRedirectUri(req) {
  const path = '/api/instagram/callback'
  // HELM_OAUTH_URL: el dominio que Meta tiene registrado, si no es (todavía)
  // el público. Existe por la mudanza a helmm.app; al registrar allí el
  // redirect, se quita y manda HELM_PUBLIC_URL.
  const base = process.env.HELM_OAUTH_URL || process.env.HELM_PUBLIC_URL
  if (base) return `${base.trim().replace(/\/$/, '')}${path}`
  const fwdHost = req?.headers?.['x-forwarded-host']
  if (fwdHost) return `${req.headers['x-forwarded-proto'] || 'https'}://${fwdHost}${path}`
  try {
    const ref = req?.headers?.referer || req?.headers?.origin
    if (ref) return `${new URL(ref).origin}${path}`
  } catch { /* referer inválido: seguimos con host */ }
  return `${req?.headers?.['x-forwarded-proto'] || 'http'}://${req?.headers?.host || 'localhost:5173'}${path}`
}

export function igAuthUrl({ state, redirectUri, mensajes = false, publicar = false }) {
  const scopes = new Set(IG_SCOPES)
  if (mensajes) for (const s of IG_SCOPES_MENSAJES) scopes.add(s)
  if (publicar) for (const s of IG_SCOPES_PUBLICAR) scopes.add(s)
  const q = new URLSearchParams({
    client_id: process.env.IG_APP_ID || '',
    redirect_uri: redirectUri,
    scope: [...scopes].join(','),
    response_type: 'code',
    state,
  })
  return `${OAUTH_AUTH}?${q}`
}

// La cuota de Meta. En esta API es por cuenta y por 24 horas (4.800 llamadas
// por cada impresión que haya tenido la cuenta en ese tiempo), y cada respuesta
// dice cuánto va gastado, en tanto por ciento, en una cabecera: `x-app-usage`
// en graph.instagram.com (hoy {"call_volume":0,"cpu_time":0}) y
// `x-business-use-case-usage` en la Graph API de negocio. Se mira la cifra más
// alta que venga, se llame como se llame. null si la respuesta no lo dice.
const CABECERAS_DE_USO = ['x-app-usage', 'x-business-use-case-usage']
const CIFRAS_DE_USO = /^(call_count|call_volume|total_cputime|cpu_time|total_time)$/
export function usoDeCuota(headers) {
  let max = null
  const mira = (v) => {
    if (!v || typeof v !== 'object') return
    for (const [k, x] of Object.entries(v)) {
      if (x && typeof x === 'object') mira(x)
      else if (CIFRAS_DE_USO.test(k) && Number.isFinite(Number(x))) max = Math.max(max ?? 0, Number(x))
    }
  }
  for (const h of CABECERAS_DE_USO) {
    try { mira(JSON.parse(headers?.get?.(h) || 'null')) } catch { /* cabecera que no es JSON: no dice nada */ }
  }
  return max
}
// Los códigos con los que Meta dice «has llamado demasiado» (80002 es el de
// Instagram; 4, 17, 32 y 613, los de la plataforma).
const CODIGOS_DE_CUOTA = new Set([4, 17, 32, 613, 80002])

async function pedir(url, opciones = {}) {
  // `timeoutMs` no es de fetch, es nuestro: deja dar más margen a una llamada
  // lenta (publicar) sin subírselo a todas. `cuota` tampoco: es el cuaderno
  // { uso, agotada } de quien hace muchas llamadas seguidas (la sincronización),
  // para saber cuándo parar.
  const { timeoutMs = TIMEOUT_MS, cuota, ...resto } = opciones
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  let r
  try {
    r = await fetch(url, { ...resto, signal: ctrl.signal })
  } catch (err) {
    // Sin respuesta NO es lo mismo que «no»: la petición pudo llegar a Meta y
    // hacerse igualmente. Quien llama a algo que escribe lo tiene que saber.
    const e = new IgError(err.name === 'AbortError' ? 'Instagram no responde' : `No se ha podido hablar con Instagram: ${err.message}`, 502)
    e.sinRespuesta = true
    throw e
  } finally {
    clearTimeout(t)
  }
  const data = await r.json().catch(() => ({}))
  if (cuota) {
    const uso = usoDeCuota(r.headers)
    if (uso != null) cuota.uso = uso
  }
  if (!r.ok) {
    // Meta devuelve el motivo en error.message; el código dice si es cosa del
    // token (hay que volver a enlazar) o de la petición (es cosa nuestra).
    const msg = data?.error?.message || data?.error_message || `Error ${r.status}`
    const code = Number(data?.error?.code)
    const caducado = r.status === 401 || code === 190 || code === 102
    const e = new IgError(caducado ? IG_CADUCADO : msg, caducado ? 401 : (r.status || 502))
    if (!caducado && (r.status === 429 || CODIGOS_DE_CUOTA.has(code))) {
      e.cuota = true
      if (cuota) cuota.agotada = true
    }
    throw e
  }
  return data
}

const q = (params) => new URLSearchParams(params).toString()

// ── OAuth ──────────────────────────────────────────────────────────────────

// Code → token corto (1 hora). Va como formulario, no como JSON: la única de
// las llamadas de Meta que lo exige.
export async function exchangeCode(code, redirectUri) {
  const body = new URLSearchParams({
    client_id: process.env.IG_APP_ID || '',
    client_secret: process.env.IG_APP_SECRET || '',
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
    code,
  })
  return pedir(OAUTH_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })
}

// Token corto → token de 60 días.
export async function exchangeLongLived(shortToken) {
  return pedir(`${API}/access_token?${q({
    grant_type: 'ig_exchange_token',
    client_secret: process.env.IG_APP_SECRET || '',
    access_token: shortToken,
  })}`)
}

// Renueva el de 60 días por otros 60. Solo funciona con tokens de más de 24 h
// de vida, así que se llama cuando quedan menos de 10 días.
export async function refreshLongLived(token) {
  return pedir(`${API}/refresh_access_token?${q({ grant_type: 'ig_refresh_token', access_token: token })}`)
}

// ── Datos ──────────────────────────────────────────────────────────────────

const CAMPOS_PERFIL = 'user_id,username,name,profile_picture_url,followers_count,follows_count,media_count'

// ¿Este token puede PUBLICAR? Se pregunta a Meta y no al flag `publicar` de la
// config: ese flag solo se pone al conectar con ?publicar=1, y hay cuentas que
// tienen el permiso aunque se conectaran por otra vía. content_publishing_limit
// solo responde si el token tiene instagram_business_content_publish; es de
// lectura y no gasta cuota. true/false, o null si Meta no contesta.
export async function puedePublicar(token) {
  try {
    await pedir(`${API}/${VERSION}/me/content_publishing_limit?${q({ fields: 'quota_usage', access_token: token })}`, { timeoutMs: 6000 })
    return true
  } catch (err) {
    if (err.sinRespuesta || err.statusCode === 401 || err.statusCode >= 500) return null
    return false
  }
}

export async function getPerfil(token) {
  return pedir(`${API}/${VERSION}/me?${q({ fields: CAMPOS_PERFIL, access_token: token })}`)
}

const CAMPOS_MEDIA = [
  'id', 'caption', 'media_type', 'media_product_type', 'media_url', 'thumbnail_url',
  'permalink', 'timestamp', 'like_count', 'comments_count',
].join(',')

/**
 * Las últimas publicaciones de la cuenta, paginando hasta `limite`.
 *
 * Se pide de 25 en 25 aunque la API admita más: con el límite alto Meta corta
 * la respuesta cuando alguna pieza no tiene todos los campos y devuelve un
 * error genérico imposible de depurar.
 *
 * Con `desde` (una fecha) se para al llegar a ella en vez de a un número: es
 * lo que usa la sincronización completa para repasar todo lo que HELM tiene
 * guardado sin traerse lo de antes. Instagram las da de la más nueva a la más
 * antigua, así que en cuanto una página pasa de esa fecha ya no hay que seguir.
 * `limite` sigue mandando como tope, y `minimo` como suelo: aunque la fecha
 * quede cerca, se traen al menos esas (las últimas de siempre).
 */
export async function listMedia(token, limite = 60, { desde = null, minimo = 0, cuota } = {}) {
  const salida = []
  const corte = desde ? new Date(desde).getTime() : null
  const anterior = (m) => corte != null && m.timestamp && new Date(m.timestamp).getTime() < corte
  let url = `${API}/${VERSION}/me/media?${q({ fields: CAMPOS_MEDIA, limit: 25, access_token: token })}`
  while (url && salida.length < limite) {
    const page = await pedir(url, { cuota })
    const piezas = page.data || []
    for (const m of piezas) if (!anterior(m) || salida.length < minimo) salida.push(m)
    if (piezas.some(anterior) && salida.length >= minimo) break
    url = page.paging?.next || null
  }
  return salida.slice(0, limite)
}

/**
 * Las direcciones frescas del vídeo y la portada de UNA publicación.
 *
 * Las que guarda la sincronización (thumb_url) son del CDN de Meta y llevan
 * firma con caducidad: a los pocos días dan 403. Para componer una portada
 * hace falta la de ahora, así que se pide a la Graph API en el momento.
 */
export async function getMediaUrls(token, mediaId) {
  if (!/^\d{5,30}$/.test(String(mediaId || ''))) throw new IgError('Publicación no válida', 400)
  const d = await pedir(`${API}/${VERSION}/${mediaId}?${q({ fields: 'media_type,media_url,thumbnail_url', access_token: token })}`)
  return {
    tipo: d.media_type || '',
    video: d.media_type === 'VIDEO' ? d.media_url || '' : '',
    imagen: d.thumbnail_url || (d.media_type === 'IMAGE' ? d.media_url : '') || '',
  }
}

// Qué métricas tiene cada tipo de pieza. No son intercambiables: pedirle
// `ig_reels_avg_watch_time` a una foto es un 400, y pedirle `views` a un
// carrusel antiguo también. Por eso hay lista por tipo y, si aun así falla,
// una segunda pasada con lo mínimo que existe siempre.
const METRICAS_REEL = ['views', 'reach', 'likes', 'comments', 'saved', 'shares', 'total_interactions', 'ig_reels_avg_watch_time', 'ig_reels_video_view_total_time']
const METRICAS_FOTO = ['views', 'reach', 'likes', 'comments', 'saved', 'shares', 'total_interactions', 'profile_visits', 'follows']
const METRICAS_MINIMAS = ['reach']

function metricasDe(media) {
  const producto = String(media.media_product_type || '').toUpperCase()
  const tipo = String(media.media_type || '').toUpperCase()
  if (producto === 'REELS' || tipo === 'VIDEO') return METRICAS_REEL
  return METRICAS_FOTO
}

/**
 * Métricas de UNA publicación, como objeto { metrica: valor }.
 *
 * Nunca lanza: una pieza sin métricas (recién publicada, o de antes de que la
 * cuenta fuera profesional) no puede tumbar la sincronización de las otras
 * cincuenta. Devuelve lo que haya, y {} si no hay nada.
 *
 * Una lectura ENTERA trae siempre `views` (va en las dos listas); si falta, lo
 * que vuelve es la lista mínima o nada, y quien guarda tiene que saberlo para
 * no pisar con eso una lectura entera de antes (ver `sincronizar`).
 */
export async function getInsights(token, media, { cuota } = {}) {
  const intentar = async (metricas) => {
    const data = await pedir(`${API}/${VERSION}/${media.id}/insights?${q({ metric: metricas.join(','), access_token: token })}`, { cuota })
    const out = {}
    for (const m of data.data || []) {
      out[m.name] = m.values?.[0]?.value ?? m.total_value?.value ?? 0
    }
    return out
  }
  try {
    return await intentar(metricasDe(media))
  } catch (err) {
    if (err.statusCode === 401) throw err   // token muerto: eso sí para la sync
    if (err.cuota) return {}                // sin cuota no se insiste: otra llamada la gasta más
    try { return await intentar(METRICAS_MINIMAS) } catch { return {} }
  }
}

const fmtDiaMadrid = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' })

/**
 * Altas y bajas de seguidores de cada uno de los últimos `dias` días, como las
 * da Instagram (follows_and_unfollows por tipo: FOLLOWER = quien empezó a
 * seguir, NON_FOLLOWER = quien dejó de seguir o se fue). Solo para cuentas
 * con 100 seguidores o más, y con un día de retraso: el día que no viene, no
 * sale. Va día a día (una petición por día, de cuatro en cuatro).
 * Devuelve [{ dia: 'AAAA-MM-DD' de Madrid, altas, bajas }] del más antiguo al
 * más nuevo. Solo lanza si el token está muerto.
 */
export async function altasYBajas(token, { dias = 30, hoy = new Date() } = {}) {
  const fin = Math.floor(new Date(hoy).getTime() / 1000)
  const ventanas = Array.from({ length: dias }, (_, i) => fin - (dias - i) * 86_400)
  const out = []
  for (let i = 0; i < ventanas.length; i += 4) {
    const tanda = await Promise.all(ventanas.slice(i, i + 4).map(async (desde) => {
      try {
        const data = await pedir(`${API}/${VERSION}/me/insights?${q({
          metric: 'follows_and_unfollows', period: 'day', metric_type: 'total_value', breakdown: 'follow_type',
          since: desde, until: desde + 86_400, access_token: token,
        })}`)
        const res = data.data?.[0]?.total_value?.breakdowns?.[0]?.results || []
        if (!res.length) return null
        const de = (tipo) => Number(res.find(x => x.dimension_values?.[0] === tipo)?.value) || 0
        // El día es el de Madrid a mitad de la ventana de 24 h.
        return { dia: fmtDiaMadrid.format(new Date((desde + 43_200) * 1000)), altas: de('FOLLOWER'), bajas: de('NON_FOLLOWER') }
      } catch (err) {
        if (err.statusCode === 401) throw err
        return null
      }
    }))
    out.push(...tanda.filter(Boolean))
  }
  return out
}

// ── Config por perfil ──────────────────────────────────────────────────────
// config = { token, expiresAt, manual, userId, username, name, picture,
//            followers, mediaCount, lastSyncAt }

export async function getIgConfig(supabase, clientId) {
  const { data } = await supabase
    .from('user_integrations')
    .select('id, config, enabled, updated_at')
    .eq('client_id', clientId).eq('service', 'instagram')
    .is('member_id', null)
    .maybeSingle()
  return data || null
}

export async function saveIgConfig(supabase, clientId, config, enabled = true) {
  const existing = await getIgConfig(supabase, clientId)
  const row = {
    client_id: clientId,
    service: 'instagram',
    config,
    enabled,
    updated_at: new Date().toISOString(),
  }
  if (existing) {
    const { error } = await supabase.from('user_integrations').update(row).eq('id', existing.id)
    if (error) throw error
    return { ...existing, ...row }
  }
  const { data, error } = await supabase.from('user_integrations').insert(row).select().single()
  if (error) throw error
  return data
}

const DIEZ_DIAS = 10 * 24 * 60 * 60 * 1000

/**
 * Token válido para este perfil, renovándolo si le quedan menos de diez días.
 *
 * @throws 400 si el perfil no tiene Instagram enlazado; 401 si Meta ya no
 *         acepta el token (hay que volver a conectar la cuenta).
 */
export async function getToken(supabase, clientId) {
  const row = await getIgConfig(supabase, clientId)
  const cfg = row?.config || {}
  if (!cfg.token) throw new IgError('Este perfil no tiene Instagram conectado', 400)

  const caduca = Number(cfg.expiresAt) || 0
  if (caduca && caduca - Date.now() < DIEZ_DIAS) {
    try {
      const fresco = await refreshLongLived(cfg.token)
      const next = {
        ...cfg,
        token: fresco.access_token || cfg.token,
        expiresAt: Date.now() + (Number(fresco.expires_in) || 5_184_000) * 1000,
      }
      await saveIgConfig(supabase, clientId, next)
      return { token: next.token, config: next, row }
    } catch {
      // Si la renovación falla pero el token aún vale, se sigue con el viejo:
      // ya avisará el propio Meta cuando de verdad haya caducado.
      if (caduca > Date.now()) return { token: cfg.token, config: cfg, row }
      throw new IgError(IG_CADUCADO, 401)
    }
  }
  return { token: cfg.token, config: cfg, row }
}

// ── Publicación de reels ────────────────────────────────────────────────────
// Instagram API with Instagram Login. Requiere el scope
// instagram_business_content_publish (IG_SCOPES_PUBLICAR). Meta DESCARGA el
// vídeo de una URL PÚBLICA (no vale un enlace con sesión). Flujo en tres pasos:
// crear contenedor → esperar a que Meta procese el vídeo (FINISHED) → publicar.
// Tope de Meta: 25 publicaciones por API cada 24 h y por cuenta.

/** Crea el contenedor de un reel. Devuelve el creation_id. */
export async function crearContenedorReel(token, igUserId, { videoUrl, caption = '', coverUrl, shareToFeed = true, trial = false, graduationStrategy = 'MANUAL' } = {}) {
  if (!videoUrl) throw new IgError('Falta la URL pública del vídeo', 400)
  const params = { media_type: 'REELS', video_url: videoUrl, caption, access_token: token }
  if (trial) {
    // Reel de prueba: Instagram lo enseña solo a quien NO te sigue y no va al
    // feed. graduation_strategy: MANUAL (lo gradúas tú en la app) o SS_PERFORMANCE
    // (se gradúa solo si rinde). trial_params va como objeto JSON.
    params.trial_params = JSON.stringify({ graduation_strategy: graduationStrategy })
  } else {
    params.share_to_feed = shareToFeed ? 'true' : 'false'
  }
  if (coverUrl) params.cover_url = coverUrl
  const d = await pedir(`${API}/${VERSION}/${igUserId}/media?${q(params)}`, { method: 'POST' })
  if (!d?.id) throw new IgError('Instagram no devolvió el contenedor del reel', 502)
  return d.id
}

/** Estado del contenedor: IN_PROGRESS | FINISHED | ERROR | EXPIRED | PUBLISHED. */
export async function estadoContenedor(token, creationId) {
  const d = await pedir(`${API}/${VERSION}/${creationId}?${q({ fields: 'status_code,status', access_token: token })}`)
  return { code: d?.status_code || null, detalle: d?.status || null }
}

/** Publica un contenedor ya FINISHED. Devuelve el id del media publicado. */
export async function publicarContenedor(token, igUserId, creationId) {
  // Publicar es la llamada lenta de Meta: con los 20 s generales se agotaba el
  // tiempo de espera con el reel ya publicado.
  const d = await pedir(`${API}/${VERSION}/${igUserId}/media_publish?${q({ creation_id: creationId, access_token: token })}`, { method: 'POST', timeoutMs: TIMEOUT_PUBLICAR_MS })
  if (!d?.id) {
    const e = new IgError('Instagram no confirmó la publicación', 502)
    e.sinRespuesta = true
    throw e
  }
  return d.id
}

const TIMEOUT_PUBLICAR_MS = 60_000
const sinEspacios = (s) => String(s || '').replace(/\s+/g, ' ').trim()
// Meta da la fecha como 2026-11-16T13:28:00+0000 (sin los dos puntos del huso).
const fechaMs = (s) => Date.parse(String(s || '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))

/**
 * ¿Se publicó de verdad? Para cuando la llamada de publicar se queda sin
 * respuesta (tiempo de espera agotado, corte de red, 5xx): eso no dice si Meta
 * publicó o no, y dar el reel por fallido hace que se reintente y salga DOS veces.
 *
 * Dos pruebas, por orden de fiabilidad:
 *   · el propio contenedor pasa a PUBLISHED (es de ESTE intento, no hay confusión), y
 *   · entre las últimas publicaciones de la cuenta hay una creada después de
 *     `desde` con el mismo texto (da además el id y el enlace).
 *
 * Devuelve { publicado: true, mediaId, permalink } (mediaId y permalink pueden
 * ser null si el contenedor dice PUBLISHED pero la pieza no sale en la lista),
 * { publicado: false, seguro: true } si el contenedor acabó en ERROR/EXPIRED, o
 * { publicado: false, seguro: false } si tras esperar sigue sin saberse.
 */
export async function confirmaPublicacion(token, creationId, { caption = '', desde = Date.now(), intentos = 8, intervaloMs = 8000 } = {}) {
  const quiero = sinEspacios(caption)
  const margen = desde - 120_000 // por si el reloj de Meta y el nuestro no coinciden
  for (let i = 0; i < intentos; i++) {
    if (i) await new Promise(r => setTimeout(r, intervaloMs))
    const code = (await estadoContenedor(token, creationId).catch(() => null))?.code || null
    if (code === 'ERROR' || code === 'EXPIRED') return { publicado: false, seguro: true }
    const nuevas = (await listMedia(token, 10).catch(() => [])).filter(m => fechaMs(m.timestamp) >= margen)
    const igual = quiero ? nuevas.find(m => sinEspacios(m.caption) === quiero) : null
    if (code === 'PUBLISHED') {
      const m = igual || (nuevas.length === 1 ? nuevas[0] : null)
      return { publicado: true, mediaId: m?.id || null, permalink: m?.permalink || null }
    }
    if (igual) return { publicado: true, mediaId: igual.id, permalink: igual.permalink || null }
  }
  return { publicado: false, seguro: false }
}

/** El permalink de un media ya publicado (para enseñar el enlace). */
export async function permalinkDe(token, mediaId) {
  const d = await pedir(`${API}/${VERSION}/${mediaId}?${q({ fields: 'permalink', access_token: token })}`).catch(() => ({}))
  return d?.permalink || null
}

/**
 * Publica un reel de principio a fin para un perfil: coge su token, crea el
 * contenedor con la URL pública del vídeo, espera a que Meta lo procese y lo
 * publica. Devuelve { mediaId, creationId, permalink }.
 *
 * Si la llamada de publicar se queda sin respuesta, comprueba en la cuenta si
 * el reel salió (confirmaPublicacion): si salió, devuelve lo mismo con
 * `confirmadoDespues: true` (mediaId puede ser null); si no se llega a saber,
 * lanza un error con `dudoso = true`, que NO se debe reintentar a ciegas.
 *
 * @throws 400 si el perfil no tiene Instagram conectado o la cuenta no trae
 *         userId (reconectar); 401 si el token ya no vale; 502/504 si Meta falla
 *         o tarda demasiado en procesar el vídeo.
 */
export async function publicaReel(supabase, clientId, { videoUrl, caption = '', coverUrl, shareToFeed = true, trial = false, graduationStrategy = 'MANUAL', maxIntentos = 45, intervaloMs = 4000, onEstado, onDuda } = {}) {
  if (!videoUrl) throw new IgError('Falta la URL pública del vídeo', 400)
  const { token, config } = await getToken(supabase, clientId)
  const igUserId = config?.userId
  if (!igUserId) throw new IgError('La cuenta de Instagram no trae userId: vuelve a conectarla', 400)
  const creationId = await crearContenedorReel(token, igUserId, { videoUrl, caption, coverUrl, shareToFeed, trial, graduationStrategy })
  let listo = false
  for (let i = 0; i < maxIntentos; i++) {
    const { code } = await estadoContenedor(token, creationId)
    if (onEstado) { try { onEstado(code, i) } catch { /* el informador no debe tumbar la publicación */ } }
    if (code === 'FINISHED') { listo = true; break }
    if (code === 'ERROR' || code === 'EXPIRED') throw new IgError(`Instagram no pudo procesar el vídeo (${code})`, 502)
    await new Promise(r => setTimeout(r, intervaloMs))
  }
  if (!listo) throw new IgError('El vídeo tardó demasiado en procesarse en Instagram', 504)
  const desde = Date.now()
  let mediaId
  try {
    mediaId = await publicarContenedor(token, igUserId, creationId)
  } catch (e) {
    // Un rechazo de Meta (4xx) es un «no» claro. Lo demás —tiempo de espera
    // agotado, corte de red, 5xx, respuesta sin id— no dice si publicó: antes
    // de darlo por fallido se mira la cuenta.
    if (e?.statusCode >= 400 && e?.statusCode < 500) throw e
    if (onDuda) { try { onDuda(e) } catch { /* el informador no debe tumbar la publicación */ } }
    const c = await confirmaPublicacion(token, creationId, { caption, desde })
    if (c.publicado) {
      const permalink = c.permalink || (c.mediaId ? await permalinkDe(token, c.mediaId) : null)
      return { mediaId: c.mediaId, creationId, permalink, confirmadoDespues: true }
    }
    if (c.seguro) throw e
    const duda = new IgError(`no se sabe si el reel se publicó (${e.message} al publicar, y no aparece todavía entre las últimas publicaciones). Míralo en Instagram antes de reintentar.`, 504)
    duda.dudoso = true
    throw duda
  }
  const permalink = await permalinkDe(token, mediaId)
  return { mediaId, creationId, permalink }
}

// ── Mensajes directos (setter) ─────────────────────────────────────────────
// Con la «Instagram API with Instagram Login» los DM van por graph.instagram.com
// con el mismo token de la cuenta. Dos reglas de Meta que no se negocian:
//   · solo se contesta a quien ha escrito antes (no hay mensajes en frío), y
//   · solo hasta 24 h después de su último mensaje.

/** Suscribe la cuenta al webhook de la app para que lleguen sus DM. */
export async function suscribirMensajes(token) {
  return pedir(`${API}/${VERSION}/me/subscribed_apps?${q({ subscribed_fields: 'messages', access_token: token })}`, { method: 'POST' })
}

/** Manda un DM de texto. Devuelve { recipient_id, message_id }. */
export async function enviarDm(token, igUsuarioId, texto) {
  if (!/^\d{5,40}$/.test(String(igUsuarioId || ''))) throw new IgError('Destinatario no válido', 400)
  const t = String(texto || '').slice(0, 1000)
  if (!t.trim()) throw new IgError('El mensaje está vacío', 400)
  return pedir(`${API}/${VERSION}/me/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ recipient: { id: String(igUsuarioId) }, message: { text: t } }),
  })
}

/**
 * Nombre y usuario de quien escribe. Meta solo lo da si esa persona ha escrito
 * a la cuenta; si no lo da, el hilo sigue igual, con su id.
 */
export async function perfilDeRemitente(token, igUsuarioId) {
  try {
    return await pedir(`${API}/${VERSION}/${igUsuarioId}?${q({ fields: 'name,username', access_token: token })}`)
  } catch {
    return {}
  }
}

// ── Informe ────────────────────────────────────────────────────────────────
// Lo que se enseña de las métricas guardadas: la lista de piezas, un resumen
// y un estudio de qué tienen las que funcionan. Es un cálculo, no una opinión:
// lo usan la sección «Informe de contenido» del panel y la herramienta
// "metricas" del conector de Claude, y las dos tienen que decir lo mismo.

const DIAS_SEMANA = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
// El día de la semana en Madrid: un reel subido a las 00:30 de un martes es
// lunes en UTC, y la cuenta publica para gente de aquí.
const diaMadridDe = (iso) => {
  const corto = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'Europe/Madrid' }).format(new Date(iso))
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(corto)
}

const mediana = (xs) => {
  const o = xs.filter(x => x != null).sort((a, b) => a - b)
  if (!o.length) return null
  const m = Math.floor(o.length / 2)
  return o.length % 2 ? o[m] : Math.round(((o[m - 1] + o[m]) / 2) * 10) / 10
}
// Por mil visitas: es lo que deja comparar un reel de 8.000 con uno de 800.
const porMil = (v, visitas) => (visitas > 0 ? Math.round((v / visitas) * 10_000) / 10 : null)
// La primera línea del texto es lo más parecido a un título que tiene un reel.
const tituloDe = (caption) => String(caption || '').split('\n')[0].trim().slice(0, 140) || '(sin texto)'

function estudioDe(lista, medianaVisitas) {
  const corta = (p) => ({
    url: p.url, fecha: p.fecha, titulo: p.titulo, visitas: p.visitas,
    retencion_media_s: p.retencion_media_s, guardados_por_mil: p.guardados_por_mil,
  })
  const porVisitas = [...lista].sort((a, b) => b.visitas - a.visitas)
  const mejores = porVisitas.slice(0, 5).map(corta)
  // La cuenta resube piezas: el mismo título dos veces en una propuesta no dice nada.
  const temas = [...new Set(mejores.map(p => p.titulo))].slice(0, 3)
  const peores = porVisitas.slice(-5).reverse().map(corta)

  // Las que más se guardan, solo entre las que ha visto gente suficiente: con
  // 16 visitas, un guardado son 62 por mil y no significa nada.
  const mas_guardadas = lista
    .filter(p => p.guardados_por_mil != null && p.visitas >= (medianaVisitas || 0))
    .sort((a, b) => b.guardados_por_mil - a.guardados_por_mil).slice(0, 3).map(corta)

  const dias = DIAS_SEMANA.map((dia, i) => {
    const suyas = lista.filter(p => p.dia_semana === i)
    return { dia, publicaciones: suyas.length, mediana_visitas: mediana(suyas.map(p => p.visitas)) }
  })

  // ¿Las más vistas retienen más? El tercio de arriba contra el de abajo.
  const conRet = porVisitas.filter(p => p.retencion_media_s != null)
  const tercio = Math.floor(conRet.length / 3)
  const retencion = tercio >= 3 ? {
    tercio_mas_visto_s: mediana(conRet.slice(0, tercio).map(p => p.retencion_media_s)),
    tercio_menos_visto_s: mediana(conRet.slice(-tercio).map(p => p.retencion_media_s)),
    piezas_por_tercio: tercio,
  } : null

  // Las conclusiones solo dicen lo que los números aguantan: con menos de
  // tres piezas en un día, ese día no se compara.
  const conclusiones = []
  const proxima_semana = []
  // `always`: en español 7308 sale sin punto por defecto, y al lado de 12.400 parece otro tipo de número.
  const n = (v) => Math.round(v).toLocaleString('es-ES', { useGrouping: 'always' })
  if (mejores.length && medianaVisitas) {
    const veces = Math.round((mejores[0].visitas / medianaVisitas) * 10) / 10
    conclusiones.push(`La pieza más vista («${mejores[0].titulo.slice(0, 70)}») tiene ${n(mejores[0].visitas)} visitas, ${String(veces).replace('.', ',')} veces la mediana de la cuenta (${n(medianaVisitas)}).`)
    proxima_semana.push(`Volver sobre los temas de las más vistas con otro ángulo: ${temas.map(t => `«${t.slice(0, 60)}»`).join(', ')}.`)
  }
  const diasFiables = dias.filter(d => d.publicaciones >= 3 && d.mediana_visitas != null)
  if (diasFiables.length >= 2) {
    const orden = [...diasFiables].sort((a, b) => b.mediana_visitas - a.mediana_visitas)
    const mejor = orden[0], peor = orden.at(-1)
    if (mejor.mediana_visitas > peor.mediana_visitas * 1.25) {
      conclusiones.push(`Por día de publicación, ${mejor.dia} es el que mejor mediana tiene (${n(mejor.mediana_visitas)} visitas en ${mejor.publicaciones} piezas) y ${peor.dia} el que peor (${n(peor.mediana_visitas)} en ${peor.publicaciones}).`)
      proxima_semana.push(`Guardar las piezas más fuertes para ${orden.slice(0, 2).map(d => d.dia).join(' y ')}.`)
    } else {
      conclusiones.push('El día de publicación apenas cambia las visitas: no hay un día claramente mejor que otro.')
    }
  }
  if (retencion && retencion.tercio_mas_visto_s != null && retencion.tercio_menos_visto_s != null) {
    const a = retencion.tercio_mas_visto_s, b = retencion.tercio_menos_visto_s
    const s1 = (v) => String(Math.round(v * 10) / 10).replace('.', ',')
    if (a > b * 1.1) {
      conclusiones.push(`Las más vistas retienen más: ${s1(a)} s de media de visionado en el tercio de arriba frente a ${s1(b)} s en el de abajo.`)
      proxima_semana.push(`Cuidar los primeros segundos: las piezas que pasan de ${s1(a)} s de retención son las que llegan lejos.`)
    } else {
      conclusiones.push(`La retención no separa a las más vistas de las menos vistas (${s1(a)} s frente a ${s1(b)} s): lo que cambia el resultado es otra cosa, probablemente el tema o el gancho.`)
    }
  }
  if (mas_guardadas.length) {
    proxima_semana.push(`Hacer una pieza del tipo que más se guarda: «${mas_guardadas[0].titulo.slice(0, 60)}» (${String(mas_guardadas[0].guardados_por_mil).replace('.', ',')} guardados por mil visitas).`)
  }

  return { mejores, peores, mas_guardadas, por_dia_semana: dias, retencion, conclusiones, proxima_semana }
}

/**
 * El informe de un perfil con lo último sincronizado. No llama a Meta.
 *
 * El resumen y el estudio cuentan TODAS las piezas del periodo (en «Todo»,
 * todas las guardadas), sean las que sean: hasta el 3-dic-2026 se cortaba en
 * las 200 más recientes, y una cuenta con 364 enseñaba 526.673 visitas de
 * 1.642.680. `limite` solo recorta la lista que se devuelve, nunca las cifras.
 *
 * @param {object} o
 * @param {number} [o.dias]    solo las publicadas en los últimos N días
 * @param {number} [o.limite]  cuántas piezas se devuelven en `publicaciones`, de
 *                             la más reciente atrás. Sin él, todas las del periodo
 * @param {boolean} [o.textos] false: sin el texto entero de cada pieza (el panel
 *                             no lo pinta y son varios KB por publicación)
 * @returns {Promise<{conectado:boolean, cuenta?:object, resumen?:object, estudio?:object, publicaciones:object[]}>}
 */
export async function informeIg(supabase, clientId, { limite, dias, textos = true } = {}) {
  const cfg = (await getIgConfig(supabase, clientId))?.config || {}
  if (!cfg.token) return { conectado: false, publicaciones: [] }
  // `sincronizado`: la última vez que se trajeron las últimas piezas. `repasado`:
  // la última vez que se repasaron TODAS las guardadas (la completa de cada día).
  const cuenta = { usuario: cfg.username || null, seguidores: cfg.followers ?? null, sincronizado: cfg.lastSyncAt || null, repasado: cfg.lastFullSyncAt || null }

  const d = Number(dias)
  const desde = d > 0 ? new Date(Date.now() - d * 86_400_000).toISOString() : null
  // Por páginas: PostgREST corta en 1.000 filas sin avisar. El id desempata
  // las que tengan la misma fecha, para que entre páginas no se repita ni se
  // salte ninguna; las que no tengan fecha van al final.
  const data = await todasLasFilas(() => {
    let q = supabase.from('helm_ig_media')
      .select('permalink, caption, producto, tipo, thumb_url, publicado_en, visitas, alcance, likes, comentarios, guardados, compartidos, interacciones, retencion_media, visitas_perfil, seguidores_ganados')
      .eq('client_id', clientId)
    if (desde) q = q.gte('publicado_en', desde)
    return q.order('publicado_en', { ascending: false, nullsFirst: false }).order('id', { ascending: false })
  })

  const lista = data.map(p => ({
    url: p.permalink,
    // El día de Madrid, como el día de la semana de abajo: un reel de las 00:30
    // del martes no puede salir con fecha de lunes.
    fecha: p.publicado_en ? fmtDiaMadrid.format(new Date(p.publicado_en)) : null,
    dia_semana: p.publicado_en ? diaMadridDe(p.publicado_en) : null,
    formato: p.producto === 'REELS' ? 'reel' : p.tipo === 'CAROUSEL_ALBUM' ? 'carrusel' : p.tipo === 'VIDEO' ? 'vídeo' : 'foto',
    titulo: tituloDe(p.caption),
    texto: p.caption,
    visitas: p.visitas,
    alcance: p.alcance,
    likes: p.likes,
    comentarios: p.comentarios,
    guardados: p.guardados,
    compartidos: p.compartidos,
    interacciones: p.interacciones,
    retencion_media_s: p.retencion_media == null ? null : Number(p.retencion_media),
    visitas_perfil: p.visitas_perfil,
    seguidores_ganados: p.seguidores_ganados,
    guardados_por_mil: porMil(p.guardados, p.visitas),
    compartidos_por_mil: porMil(p.compartidos, p.visitas),
    interacciones_por_mil: porMil(p.interacciones, p.visitas),
  }))
  if (!lista.length) return { conectado: true, cuenta, publicaciones: [] }

  const conFecha = lista.filter(p => p.fecha)
  const resumen = {
    publicaciones: lista.length,
    desde: conFecha.at(-1)?.fecha ?? null,
    hasta: conFecha[0]?.fecha ?? null,
    visitas_totales: lista.reduce((t, p) => t + (Number(p.visitas) || 0), 0),
    mediana_visitas: mediana(lista.map(p => p.visitas)),
    mediana_retencion_s: mediana(lista.map(p => p.retencion_media_s)),
    mediana_guardados_por_mil: mediana(lista.map(p => p.guardados_por_mil)),
    mediana_compartidos_por_mil: mediana(lista.map(p => p.compartidos_por_mil)),
    mediana_interacciones_por_mil: mediana(lista.map(p => p.interacciones_por_mil)),
  }
  const estudio = estudioDe(lista, resumen.mediana_visitas)
  const tope = Math.floor(Number(limite))
  let publicaciones = tope > 0 ? lista.slice(0, tope) : lista
  if (textos === false) publicaciones = publicaciones.map(({ texto: _t, ...p }) => p)
  return { conectado: true, cuenta, resumen, estudio, publicaciones }
}

// Un token no se enseña entero jamás, ni al dueño de la cuenta: los pega en
// sitios donde no debe (chats, capturas) y sirve para leer su Instagram.
export const maskToken = (t) => {
  const s = String(t || '')
  return s ? `${s.slice(0, 6)}…${s.slice(-4)}` : null
}

export { IgError }
