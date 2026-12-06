// HELM — Instagram: las métricas de lo que publica el perfil.
//
// Es la mitad que le faltaba a la sección de contenido. En Guiones se planifica
// y se escribe lo que se va a grabar; aquí se ve qué pasó después: cuántas
// visitas tiene cada vídeo, cuáles son los que funcionan y qué tienen en común.
//
// Las métricas NO se leen en vivo cada vez que alguien abre la sección: la API
// de Meta tiene cuota por hora y una cuenta con cien piezas serían cien
// llamadas por visita. Se sincronizan a una tabla propia (helm_ig_media) y la
// pantalla lee de ahí, que además deja histórico de lo que Instagram solo
// enseña de los últimos meses.
//
// Acciones:
//   GET    ?action=status   &clientId=              → si está conectada, y con quién
//   GET    ?action=auth-url &clientId=              → URL a la que mandar al usuario
//   GET    /api/instagram/callback?code=&state=     → vuelta de Meta (pública;
//                                                     ruta propia porque Meta no
//                                                     admite `?` en el redirect)
//   GET    ?action=informe  &clientId=&dias=        → métricas guardadas y su estudio
//   POST   ?action=link     { clientId, token }     → token de larga duración a mano
//   POST   ?action=sync     { clientId, limite }    → refresca perfil y métricas
//                                                     de las últimas publicaciones
//   POST   ?action=sync     { clientId, completa }  → encola el repaso de TODAS las
//                                                     guardadas (lo hace el worker)
//   DELETE ?action=unlink   &clientId=
import { supabase } from './lib/supabase.js'
import { applyCors, rateLimit, getClientIp, writeAudit, signJwt, verifyJwt } from './_lib/auth.js'
import { requireProfileAccess } from './_lib/access.js'
import {
  igAuthUrl, igRedirectUri, igCredsMissing, exchangeCode, exchangeLongLived,
  getPerfil, listMedia, getInsights, getIgConfig, saveIgConfig, getToken, maskToken, informeIg, suscribirMensajes,
  altasYBajas, puedePublicar,
} from './_lib/instagram.js'
import { todasLasFilas } from './_lib/filas.js'

const TABLA = 'helm_ig_media'
const LIMITE_POR_DEFECTO = 60
// La sincronización completa repasa todas las piezas guardadas, pero con dos
// frenos. Uno de tamaño: a cuatro métricas a la vez son unas 200 piezas por
// minuto, y el trabajo del worker tiene 15 (api/_lib/agentes/registro.js). Otro
// de cuota: en cuanto Meta dice que va gastado el 80 %, se deja de pedir y lo
// que falte se queda como estaba hasta la siguiente.
const TOPE_COMPLETA = 1500
const TOPE_DE_USO = 80

// Origen público de la app, para volver del callback al panel del perfil.
function appOrigin(req) {
  if (process.env.HELM_PUBLIC_URL) return process.env.HELM_PUBLIC_URL.replace(/\/$/, '')
  const fwdHost = req.headers['x-forwarded-host']
  if (fwdHost) return `${req.headers['x-forwarded-proto'] || 'https'}://${fwdHost}`
  return `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host || 'localhost:5173'}`
}

const num = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(n) : 0
}

// Lo que HELM guarda de una publicación. Solo campos que vienen de Instagram:
// las notas que alguien escriba sobre una pieza son suyas y la sync no las toca.
function filaDe(clientId, media, insights) {
  const visitas = num(insights.views)
  const alcance = num(insights.reach)
  return {
    client_id: clientId,
    media_id: String(media.id),
    tipo: media.media_type || '',
    producto: media.media_product_type || '',
    caption: media.caption ? String(media.caption).slice(0, 4000) : '',
    permalink: media.permalink || '',
    // Los reels traen `thumbnail_url`; las fotos, la imagen en `media_url`.
    thumb_url: media.thumbnail_url || media.media_url || '',
    publicado_en: media.timestamp ? new Date(media.timestamp).toISOString() : null,
    // Meta dejó de dar `views` en las piezas viejas de algunas cuentas. Cuando
    // no viene, el alcance es lo más parecido que hay: es preferible a un cero
    // que haría parecer que la pieza no la vio nadie.
    visitas: visitas || alcance,
    alcance,
    likes: num(insights.likes ?? media.like_count),
    comentarios: num(insights.comments ?? media.comments_count),
    guardados: num(insights.saved),
    compartidos: num(insights.shares),
    interacciones: num(insights.total_interactions),
    // Vienen en milisegundos; en segundos es como se lee un tiempo de visionado.
    retencion_media: insights.ig_reels_avg_watch_time ? Number(insights.ig_reels_avg_watch_time) / 1000 : null,
    tiempo_total: insights.ig_reels_video_view_total_time ? Number(insights.ig_reels_video_view_total_time) / 1000 : null,
    visitas_perfil: num(insights.profile_visits),
    seguidores_ganados: num(insights.follows),
    actualizado_en: new Date().toISOString(),
  }
}

// Las métricas se piden de cuatro en cuatro. En serie una cuenta con sesenta
// piezas tarda casi un minuto (y se pasa del límite de la función); de golpe,
// Meta responde con 429 y no se guarda nada. `seguir` se pregunta antes de cada
// tanda: si dice que no (la cuota), se devuelve lo que haya hasta ahí.
async function enTandas(items, tam, fn, seguir = () => true) {
  const out = []
  for (let i = 0; i < items.length && seguir(); i += tam) {
    out.push(...await Promise.all(items.slice(i, i + tam).map(fn)))
  }
  return out
}

// ¿La fila guardada viene de una lectura entera? La lista mínima solo trae el
// alcance: deja visitas = alcance y todo lo demás a cero.
const esEntera = (f) => f.visitas !== f.alcance || f.guardados > 0 || f.compartidos > 0
  || f.interacciones > 0 || f.retencion_media != null

/**
 * ¿Se guarda lo que ha dado Meta de esta pieza? Sí si es una lectura entera
 * (trae `views`) o si la pieza es nueva. Lo que no se hace es pisar una pieza
 * ya guardada con menos de lo que tenía: si Meta no ha dado nada (un fallo
 * suyo, la cuota), la fila se queda como estaba en vez de ponerse a cero; y si
 * solo ha dado el alcance, se guarda solo cuando lo guardado tampoco era más.
 * Repasar cada día todas las piezas de una cuenta no puede costarle las cifras
 * a ninguna.
 */
export function seGuarda(insights, guardada) {
  if (!guardada || 'views' in (insights || {})) return true
  if (!Object.keys(insights || {}).length) return false
  return !esEntera(guardada)
}

// El día de Madrid, que es el de la cuenta. Aquí y no importado de
// api/_lib/equipo.js: equipo.js importa este archivo y sería circular.
const fmtDiaMadrid = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' })

/**
 * La foto de los seguidores de hoy (día de Madrid) en helm_ig_seguidores.
 * Instagram solo da el número del momento: sin guardarlo cada día no hay forma
 * de saber a qué ritmo crece la cuenta, y el Estudio de contenido lo necesita
 * para estimar cuándo llega al siguiente hito. Varias fotos el mismo día se
 * pisan: queda la última. Solo con un número recién dado por Instagram: el de
 * config.followers puede ser de hace días, y apuntarlo como de hoy dejaría el
 * histórico plano. Nunca lanza: que falle la foto no tumba la sincronización
 * ni la conexión.
 */
export async function guardaSeguidores(clientId, seguidores, d = new Date()) {
  const n = Number(seguidores)
  if (!clientId || seguidores == null || !Number.isFinite(n) || n < 0) return
  try {
    const { error } = await supabase.from('helm_ig_seguidores')
      .upsert({ client_id: clientId, dia: fmtDiaMadrid.format(d), seguidores: Math.round(n) }, { onConflict: 'client_id,dia' })
    if (error) throw error
  } catch (e) {
    console.warn(`[instagram] no se pudo guardar la foto de seguidores de ${clientId}:`, e?.message || e)
  }
}

/**
 * Rellena hacia atrás el histórico de seguidores (helm_ig_seguidores) de un
 * perfil que tiene menos de `minimo` días: con las altas y bajas de cada día
 * que da Instagram (altasYBajas, los últimos 30), el total al final de un día
 * es el de hoy menos lo neto de los días que vinieron después. Así el ritmo de
 * crecimiento del Estudio de contenido sale desde el primer día, y no a la
 * semana de empezar a hacer fotos. No pisa ninguna foto que ya esté (esas son
 * reales) y solo corre una vez: con 7 días o más, no hace nada.
 * Devuelve cuántos días ha añadido. Nunca lanza.
 */
export async function rellenaSeguidores(clientId, token, seguidoresHoy, { hoy = new Date(), minimo = 7, altasYBajasDe = altasYBajas } = {}) {
  const n = Number(seguidoresHoy)
  if (!clientId || !token || seguidoresHoy == null || !Number.isFinite(n)) return 0
  try {
    const { data, error } = await supabase.from('helm_ig_seguidores').select('dia').eq('client_id', clientId)
    if (error) throw error
    if ((data || []).length >= minimo) return 0
    const dias = await altasYBajasDe(token, { dias: 30, hoy })
    if (!dias.length) return 0
    const hoyDia = fmtDiaMadrid.format(hoy)
    const filas = []
    let total = n
    // Del más nuevo al más antiguo. Lo de hoy (si Instagram ya lo trae) se
    // resta sin apuntarlo: la foto de hoy es la real.
    for (const d of [...dias].sort((a, b) => (a.dia < b.dia ? 1 : -1))) {
      if (d.dia < hoyDia) filas.push({ client_id: clientId, dia: d.dia, seguidores: Math.max(0, Math.round(total)) })
      total -= (d.altas || 0) - (d.bajas || 0)
    }
    if (!filas.length) return 0
    const { error: e2 } = await supabase.from('helm_ig_seguidores')
      .upsert(filas, { onConflict: 'client_id,dia', ignoreDuplicates: true })
    if (e2) throw e2
    return filas.length
  } catch (e) {
    console.warn(`[instagram] no se pudo rellenar el histórico de seguidores de ${clientId}:`, e?.message || e)
    return 0
  }
}

// Trae las últimas publicaciones con sus métricas y las guarda, y apunta la
// foto de seguidores del día. La usan el botón de sincronizar del panel, la
// sincronización del worker (api/_lib/metricas-ig.js) y el analista del equipo
// de agentes (api/_lib/equipo.js), que la llama antes de comparar reels.
//
// Con `completa` no se queda en las últimas `limite`: repasa TODAS las piezas
// que HELM tiene guardadas de la cuenta, desde la más antigua (y lo que se haya
// publicado después y no tuviera), y como poco las últimas `limite`. No trae lo
// anterior a eso: el histórico empieza donde empezó. La hace el worker una vez
// al día por cuenta (api/_lib/metricas-ig.js): una cuenta que publica quince
// reels al día saca las de hace una semana de las últimas 90, y sin esto sus
// cifras se quedaban en las de aquel día.
export async function sincronizar(clientId, limite = LIMITE_POR_DEFECTO, { completa = false } = {}) {
  const { token, config } = await getToken(supabase, clientId)
  const cuota = { uso: 0, agotada: false }
  const hayCuota = () => !cuota.agotada && cuota.uso < TOPE_DE_USO
  const deTabla = (error) => Object.assign(new Error(error.message), { code: error.code, tabla: true })

  // Lo que ya hay guardado: dice hasta dónde llega una completa y evita pisar
  // una lectura entera con una a medias (seGuarda).
  let guardadas
  try {
    guardadas = new Map((await todasLasFilas(() => supabase.from(TABLA)
      .select('id, media_id, publicado_en, visitas, alcance, guardados, compartidos, interacciones, retencion_media')
      .eq('client_id', clientId).order('id', { ascending: true }))).map(f => [String(f.media_id), f]))
  } catch (error) { throw deTabla(error) }
  const fechas = [...guardadas.values()].map(f => f.publicado_en).filter(Boolean).sort()
  const todas = Boolean(completa && fechas.length)

  const perfil = await getPerfil(token).catch(() => ({}))
  const medias = todas
    ? await listMedia(token, TOPE_COMPLETA, { desde: fechas[0], minimo: limite, cuota })
    : await listMedia(token, limite, { cuota })
  const insights = await enTandas(medias, 4, (m) => getInsights(token, m, { cuota }).catch(() => ({})), hayCuota)
  // Si la cuota cortó las tandas, las piezas a las que no se llegó ni se miran.
  const filas = []
  insights.forEach((ins, i) => {
    if (seGuarda(ins, guardadas.get(String(medias[i].id)))) filas.push(filaDe(clientId, medias[i], ins || {}))
  })

  // De 200 en 200: con el texto de cada pieza, una completa de golpe son megas.
  for (let i = 0; i < filas.length; i += 200) {
    const { error } = await supabase.from(TABLA).upsert(filas.slice(i, i + 200), { onConflict: 'client_id,media_id' })
    if (error) throw deTabla(error)
  }

  const pendientes = medias.length - insights.length
  // Una completa a la que no le ha llegado la cuota no cuenta como hecha: la
  // siguiente del día lo vuelve a intentar. Dar con el tope de tamaño sí
  // cuenta (repetirla no llegaría más lejos), y se dice cuántas quedan fuera.
  const completaHecha = Boolean(completa) && !pendientes
  const ultima = medias.at(-1)?.timestamp ? new Date(medias.at(-1).timestamp).toISOString() : null
  const fueraDelTope = todas && ultima && medias.length >= TOPE_COMPLETA ? fechas.filter(f => new Date(f).toISOString() < ultima).length : 0
  // La config se vuelve a leer justo antes de guardar: una completa tarda
  // minutos, y si entretanto alguien reconecta la cuenta (token nuevo, permiso
  // de publicar) no se le puede pisar con lo que había al empezar.
  const ahora = (await getIgConfig(supabase, clientId))?.config || config
  await saveIgConfig(supabase, clientId, {
    ...ahora,
    username: perfil.username || ahora.username || null,
    name: perfil.name || ahora.name || null,
    picture: perfil.profile_picture_url || ahora.picture || null,
    followers: perfil.followers_count ?? ahora.followers ?? null,
    mediaCount: perfil.media_count ?? ahora.mediaCount ?? null,
    lastSyncAt: new Date().toISOString(),
    ...(completaHecha ? { lastFullSyncAt: new Date().toISOString() } : {}),
  })
  // Si getPerfil falló (va con .catch), lo de arriba es el número de antes: no es foto de hoy.
  const followersFresco = perfil.followers_count != null
  if (followersFresco) {
    await guardaSeguidores(clientId, perfil.followers_count)
    // La primera vez (menos de 7 días de fotos), el último mes con lo que da Instagram.
    await rellenaSeguidores(clientId, token, perfil.followers_count)
  }

  const sinTocar = insights.length - filas.length
  return {
    sincronizadas: filas.length,
    ...(completa ? { completa: completaHecha } : {}),
    // Piezas de las que Meta no ha dado una lectura entera: siguen con lo que tenían.
    ...(sinTocar ? { sin_tocar: sinTocar } : {}),
    // Piezas a las que no se ha llegado porque la cuota de Meta iba justa.
    ...(pendientes ? { pendientes, cuota: cuota.agotada ? 'agotada' : `${cuota.uso} %` } : {}),
    // Piezas guardadas más antiguas que las TOPE_COMPLETA que se repasan de una vez.
    ...(fueraDelTope ? { fuera_del_tope: fueraDelTope } : {}),
    username: perfil.username || config.username || null,
    followers: perfil.followers_count ?? config.followers ?? null,
    followersFresco,
    lastSyncAt: new Date().toISOString(),
  }
}

/**
 * Encola en el worker la sincronización completa de un perfil (repasar todas
 * las piezas guardadas tarda minutos: no cabe en una petición del panel). La
 * clave lleva la hora: pedirla dos veces seguidas no la repite, y entonces
 * `encolada` vuelve en false. `piezas` son las que hay guardadas, que es lo que
 * se va a repasar.
 */
export async function encolaCompleta(clientId, cuando = new Date()) {
  const { data, error } = await supabase.from('agent_jobs').upsert({
    tipo: 'metricas',
    payload: { clientId, completa: true },
    clave: `metricas:${clientId}:completa:${cuando.toISOString().slice(0, 13)}`,
    estado: 'pendiente', max_intentos: 2, correr_tras: cuando.toISOString(),
  }, { onConflict: 'clave', ignoreDuplicates: true }).select('id')
  if (error) throw new Error(`No se pudo encolar la sincronización completa: ${error.message}`)
  const { count } = await supabase.from(TABLA).select('id', { count: 'exact', head: true }).eq('client_id', clientId)
  return { encolada: (data || []).length > 0, piezas: count ?? null }
}

export default async function handler(req, res) {
  applyCors(req, res)
  if (req.method === 'OPTIONS') return res.status(200).end()

  const action = req.query.action
  const ip = getClientIp(req)
  const gate = rateLimit({ key: `instagram:${ip}`, max: 40, windowMs: 60_000 })
  if (!gate.ok) {
    res.setHeader('Retry-After', String(gate.retryAfter))
    return res.status(429).json({ error: 'Demasiadas peticiones', retryAfter: gate.retryAfter })
  }

  // ── GET ?action=callback ─────────────────────────────────────────────────
  // Pública a propósito: la abre Meta en el navegador del usuario, sin el JWT
  // de HELM. Quien manda es el `state` firmado que salió de auth-url.
  if (req.method === 'GET' && action === 'callback') {
    const origin = appOrigin(req)
    // writeHead y no res.redirect: el segundo solo existe en el runtime de
    // Vercel, y el servidor de desarrollo (scripts/api-server.mjs) no lo tiene.
    const volver = (slug, params) => {
      res.writeHead(302, { Location: `${origin}/${slug || 'admin'}?${new URLSearchParams(params)}` })
      return res.end()
    }

    const { code, state, error: oauthError } = req.query
    let payload = null
    try {
      payload = await verifyJwt(String(state || ''))
      if (payload.kind !== 'instagram-oauth') throw new Error('state inesperado')
    } catch {
      return volver('admin', { instagram: 'error', msg: 'La conexión ha caducado. Inténtalo otra vez desde Contenido.' })
    }
    if (oauthError || !code) {
      return volver(payload.slug, { instagram: 'error', msg: 'Has cancelado la conexión con Instagram.' })
    }

    try {
      // Meta añade "#_" al final del code cuando vuelve del navegador móvil.
      const corto = await exchangeCode(String(code).replace(/#_$/, ''), igRedirectUri(req))
      const largo = await exchangeLongLived(corto.access_token)
      const perfil = await getPerfil(largo.access_token).catch(() => ({}))
      if (payload.esperado && perfil.username && perfil.username.toLowerCase() !== String(payload.esperado).toLowerCase()) {
        return volver(payload.slug, { instagram: 'error', msg: `Has entrado como @${perfil.username}, pero este perfil es de @${payload.esperado}. Cierra sesión en Instagram, entra con @${payload.esperado} y vuelve a intentarlo.` })
      }
      const prev = (await getIgConfig(supabase, payload.clientId))?.config || {}

      await saveIgConfig(supabase, payload.clientId, {
        ...prev,
        token: largo.access_token,
        expiresAt: Date.now() + (Number(largo.expires_in) || 5_184_000) * 1000,
        manual: false,
        userId: perfil.user_id || corto.user_id || prev.userId || null,
        username: perfil.username || prev.username || null,
        name: perfil.name || prev.name || null,
        picture: perfil.profile_picture_url || prev.picture || null,
        followers: perfil.followers_count ?? prev.followers ?? null,
        mediaCount: perfil.media_count ?? prev.mediaCount ?? null,
        // Si esta conexión era para el setter, la cuenta se suscribe al webhook
        // de DM ahora mismo; si Meta no lo deja (app sin el permiso aprobado),
        // se apunta el motivo para enseñarlo en el setter.
        ...(payload.mensajes ? await suscribirMensajes(largo.access_token)
          .then(() => ({ mensajes: true, mensajesError: null, mensajesDesde: new Date().toISOString() }))
          .catch(e => ({ mensajes: false, mensajesError: e.message || 'Meta no ha dejado activar los mensajes' })) : {}),
        // Si la conexión pidió permiso de publicación, se recuerda para el panel.
        ...(payload.publicar ? { publicar: true, publicarDesde: new Date().toISOString() } : {}),
      })
      // La primera foto de seguidores, si Instagram ha dado el número.
      if (perfil.followers_count != null) await guardaSeguidores(payload.clientId, perfil.followers_count)
      await writeAudit({ clientId: payload.clientId, action: 'instagram.linked', req, metadata: { username: perfil.username || null, mensajes: Boolean(payload.mensajes) } })
      return volver(payload.slug, { instagram: 'ok' })
    } catch (err) {
      return volver(payload.slug, { instagram: 'error', msg: err.message || 'Instagram ha rechazado la conexión.' })
    }
  }

  const clientId = req.query.clientId || req.body?.clientId
  // Un solo perfil por petición: el que se comprueba es el que se usa. Si
  // vienen los dos (URL y cuerpo) y no coinciden, no se adivina cuál vale.
  if (req.query?.clientId && req.body?.clientId && String(req.query.clientId) !== String(req.body.clientId)) {
    return res.status(400).json({ error: 'El perfil de la URL y el del cuerpo no coinciden' })
  }
  if (!clientId) return res.status(400).json({ error: 'clientId requerido' })

  try {
    await requireProfileAccess(req, clientId)
  } catch (err) {
    return res.status(err.statusCode || 401).json({ error: err.message })
  }

  const { data: client } = await supabase
    .from('clients').select('id, name, slug').eq('id', clientId).maybeSingle()
  if (!client) return res.status(404).json({ error: 'Perfil no encontrado' })

  try {
    // ── GET ?action=status ─────────────────────────────────────────────────
    if (req.method === 'GET' && action === 'status') {
      const row = await getIgConfig(supabase, clientId)
      const cfg = row?.config || {}
      const linked = Boolean(row?.enabled && cfg.token)
      return res.status(200).json({
        linked,
        // Pregunta real a Meta (ver puedePublicar): true, false o null si no contesta.
        publicar: linked ? await puedePublicar(cfg.token) : null,
        oauth: !igCredsMissing(),
        manual: Boolean(cfg.manual),
        username: cfg.username || null,
        name: cfg.name || null,
        picture: cfg.picture || null,
        followers: cfg.followers ?? null,
        mediaCount: cfg.mediaCount ?? null,
        token: maskToken(cfg.token),
        expiresAt: cfg.expiresAt || null,
        lastSyncAt: cfg.lastSyncAt || null,
      })
    }

    // ── GET ?action=informe ────────────────────────────────────────────────
    // Lee de la tabla, no de Meta: abrir la sección no gasta cuota.
    // Todas las piezas del periodo, sin tope (antes 200: «Todo» y cualquier
    // periodo con más piezas se quedaban cortos). Sin el texto entero de cada
    // una, que la pantalla no pinta.
    if (req.method === 'GET' && action === 'informe') {
      return res.status(200).json(await informeIg(supabase, clientId, { dias: req.query.dias, textos: false }))
    }

    // ── GET ?action=auth-url ───────────────────────────────────────────────
    if (req.method === 'GET' && action === 'auth-url') {
      if (igCredsMissing()) {
        return res.status(400).json({
          error: 'Al servidor le faltan IG_APP_ID e IG_APP_SECRET. Mientras tanto, conecta la cuenta pegando un token de larga duración.',
        })
      }
      // ?mensajes=1 lo pide el setter de Instagram: además de las métricas,
      // permiso para leer y contestar los DM de la cuenta.
      const mensajes = req.query.mensajes === '1'
      // ?publicar=1 añade el permiso de publicar reels (instagram_business_content_publish).
      const publicar = req.query.publicar === '1'
      // Al reconectar para publicar, la cuenta que vuelva de Meta tiene que ser la
      // misma que ya estaba: Instagram entra con la sesión que haya abierta en ese
      // navegador, y sin esto se podría colgar otra cuenta de este perfil.
      const esperado = publicar ? ((await getIgConfig(supabase, clientId))?.config?.username || null) : null
      const state = await signJwt({ kind: 'instagram-oauth', clientId, slug: client.slug, mensajes, publicar, esperado }, { expiresIn: 600 })
      return res.status(200).json({ url: igAuthUrl({ state, redirectUri: igRedirectUri(req), mensajes, publicar }) })
    }

    // ── POST ?action=link ──────────────────────────────────────────────────
    // Token de larga duración pegado a mano. Se valida contra Instagram antes
    // de guardarlo: si no vale, no se guarda (mismo trato que la clave de Stripe).
    if (req.method === 'POST' && action === 'link') {
      const token = String(req.body?.token || '').trim()
      if (token.length < 20) return res.status(400).json({ error: 'Ese token no tiene pinta de serlo' })

      let perfil
      try {
        perfil = await getPerfil(token)
      } catch (err) {
        return res.status(400).json({ error: `Instagram rechazó el token: ${err.message}` })
      }

      const prev = (await getIgConfig(supabase, clientId))?.config || {}
      await saveIgConfig(supabase, clientId, {
        ...prev,
        token,
        // Un token pegado a mano ya viene con su vida hecha y no sabemos
        // cuánta le queda. Se le suponen 60 días y se renueva como el resto.
        expiresAt: Date.now() + 5_184_000 * 1000,
        manual: true,
        userId: perfil.user_id || null,
        username: perfil.username || null,
        name: perfil.name || null,
        picture: perfil.profile_picture_url || null,
        followers: perfil.followers_count ?? null,
        mediaCount: perfil.media_count ?? null,
      })
      if (perfil.followers_count != null) await guardaSeguidores(clientId, perfil.followers_count)
      await writeAudit({ clientId, action: 'instagram.linked', req, metadata: { username: perfil.username || null, manual: true } })
      return res.status(200).json({ linked: true, username: perfil.username || null, followers: perfil.followers_count ?? null })
    }

    // ── DELETE ?action=unlink ──────────────────────────────────────────────
    // Se borra la credencial, no las métricas: el histórico de lo que funcionó
    // es del negocio y no tiene por qué evaporarse por desconectar la cuenta.
    if (req.method === 'DELETE' && action === 'unlink') {
      const row = await getIgConfig(supabase, clientId)
      if (row) {
        const { error } = await supabase.from('user_integrations').delete().eq('id', row.id)
        if (error) return res.status(500).json({ error: error.message })
      }
      await writeAudit({ clientId, action: 'instagram.unlinked', req })
      return res.status(200).json({ linked: false })
    }

    // ── POST ?action=sync ──────────────────────────────────────────────────
    // Con `completa`, el repaso de todas las piezas guardadas: no se hace aquí
    // (son minutos), se le encarga al worker y se contesta al momento.
    if (req.method === 'POST' && action === 'sync' && req.body?.completa === true) {
      if (!(await getIgConfig(supabase, clientId))?.config?.token) {
        return res.status(400).json({ error: 'Este perfil no tiene Instagram conectado' })
      }
      return res.status(202).json(await encolaCompleta(clientId))
    }
    if (req.method === 'POST' && action === 'sync') {
      const limite = Math.min(Math.max(Number(req.body?.limite) || LIMITE_POR_DEFECTO, 1), 200)
      try {
        return res.status(200).json(await sincronizar(clientId, limite))
      } catch (err) {
        if (!err.tabla) throw err
        // 42P01 = falta aplicar migrations/helm_instagram.sql. Es el único
        // fallo que el usuario puede arreglar, así que se dice con nombre.
        const falta = err.code === '42P01' || /does not exist|schema cache/i.test(err.message || '')
        return res.status(falta ? 400 : 500).json({
          error: falta ? 'Falta aplicar migrations/helm_instagram.sql en Supabase.' : err.message,
        })
      }
    }

    return res.status(400).json({ error: 'Acción no soportada' })
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message || 'Error inesperado' })
  }
}
