// HELM — Fathom por perfil: el cliente de su API, las cuentas conectadas y
// cómo entra cada reunión en helm_call_transcripts.
//
// La clave de Fathom es POR USUARIO (Fathom → Settings → API Access): ve lo
// que grabó ese usuario y lo que le compartieron. Por eso un perfil puede tener
// varias cuentas —una por comercial— y cada una vive en su fila de
// user_integrations (service='fathom', account_index 0,1,2…, member_id null):
//   config = { apiKey, last4, webhookId, webhookSecret, email, name, linkedAt, lastImportAt }
// El navegador nunca ve la clave ni el secreto: como mucho, last4.
//
// El webhook de Fathom manda la reunión pero NO dice de qué usuario es, así que
// cada cuenta tiene su propia URL (…/api/webhook/fathom?perfil=&cuenta=) y su
// propio secreto. Ver api/webhook/fathom.js.
import { supabase } from '../lib/supabase.js'
import { rellenaOutcome } from './llamadas-estudio.js'

export const FATHOM_API = 'https://api.fathom.ai/external/v1'
export const SERVICIO = 'fathom'

// Los cuatro orígenes de grabación. Los dos últimos solo existen en planes de
// equipo: si Fathom los rechaza, se crea el webhook con los dos primeros.
const TODOS_LOS_ORIGENES = ['my_recordings', 'shared_external_recordings', 'my_shared_with_team_recordings', 'shared_team_recordings']
const ORIGENES_BASICOS = ['my_recordings', 'shared_external_recordings']

// Las peticiones «pesadas» (meetings con transcript o resumen) tienen un tope
// de 30 por minuto: con una pausa de algo más de 2 s entre páginas no se roza.
const PAUSA_PESADA_MS = 2100

const dormir = (ms) => new Promise(r => setTimeout(r, ms))

// ── Cliente HTTP ───────────────────────────────────────────────────────────
// Ante un 429 se espera lo que diga Retry-After (con tope) y se reintenta: es
// lo que pide Fathom, y un import de 30 días no debería morir por ir rápido.
// `hastaMs` (marca de tiempo): el plazo de quien espera en pantalla. Ni la
// petición ni la espera de un 429 pasan de ahí: se corta con un error `plazo`
// y quien importa devuelve lo que lleva (y desde dónde seguir).
const TIMEOUT_MS = 30_000
const plazo = () => Object.assign(new Error('Se acabó el tiempo de esta tanda.'), { plazo: true, statusCode: 504 })

export async function fathomFetch(apiKey, path, { method = 'GET', body, intentos = 3, esperaMaxMs = 30_000, hastaMs = Infinity } = {}) {
  for (let intento = 1; ; intento++) {
    const restante = hastaMs - Date.now()
    if (restante < 1000) throw plazo()
    const limite = Math.min(TIMEOUT_MS, restante)
    let r
    try {
      r = await fetch(`${FATHOM_API}${path}`, {
        method,
        headers: { 'X-Api-Key': apiKey, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(limite),
      })
    } catch (err) {
      if (limite < TIMEOUT_MS && (err?.name === 'TimeoutError' || err?.name === 'AbortError')) throw plazo()
      throw err
    }
    if (r.status === 429 && intento < intentos) {
      const seg = Number(r.headers.get('retry-after'))
      const espera = Math.min(Number.isFinite(seg) && seg >= 0 ? seg * 1000 : 5000, esperaMaxMs)
      if (Date.now() + espera + 1000 > hastaMs) throw plazo()
      await dormir(espera)
      continue
    }
    if (r.status === 204) return null
    const data = await r.json().catch(() => ({}))
    if (!r.ok) {
      const e = new Error(
        r.status === 401 || r.status === 403 ? 'Fathom no acepta esta clave (¿está bien copiada o la han revocado?).'
          : r.status === 429 ? 'Fathom pide ir más despacio (límite de peticiones). Prueba en un minuto.'
          : (data?.message || data?.error || `Fathom respondió ${r.status}`),
      )
      e.fathomStatus = r.status
      e.statusCode = r.status === 401 || r.status === 403 ? 400 : r.status === 429 ? 429 : 502
      throw e
    }
    return data
  }
}

/**
 * Comprueba la clave contra Fathom y saca de quién es. La API no tiene un
 * «quién soy»: se toma quien más aparece como `recorded_by` en la primera
 * página (con una clave nueva y sin grabaciones, se queda sin email).
 */
export async function validarClave(apiKey) {
  const data = await fathomFetch(apiKey, '/meetings')
  const items = Array.isArray(data?.items) ? data.items : []
  const veces = new Map()
  for (const m of items) {
    const email = String(m?.recorded_by?.email || '').toLowerCase()
    if (!email) continue
    const v = veces.get(email) || { n: 0, name: m.recorded_by.name || '' }
    v.n++
    veces.set(email, v)
  }
  const [email, info] = [...veces.entries()].sort((a, b) => b[1].n - a[1].n)[0] || [null, null]
  return { email, name: info?.name || null, reuniones: items.length }
}

/**
 * Reuniones creadas desde `desde` (ISO), con transcript, resumen y tareas.
 * Pagina por cursor (10 por página, fijo) hasta acabar, hasta `maxPaginas` o
 * hasta que no quepa otra página antes de `hastaMs` (marca de tiempo): HELM va
 * detrás de un túnel que corta a los 100 s y es mejor devolver lo importado y
 * decirlo que dar un 524.
 *
 * `alPasar(items)`: se llama con cada página según llega (se guarda página a
 * página, así lo que se devuelve como `cursor` es justo lo que falta). Sin él,
 * se juntan en `items`. `cursor`: por dónde seguir una importación cortada.
 * Si se corta, `cursor` es el de la primera página que NO se ha procesado.
 */
export async function listarReuniones(apiKey, { desde, maxPaginas = 20, hastaMs = Infinity, pausaMs = PAUSA_PESADA_MS, cursor = null, alPasar = null } = {}) {
  const items = []
  let paginas = 0
  let truncado = false
  // Lo que se deja de margen al final para guardar la última página.
  const margenMs = 8_000
  do {
    if (paginas >= maxPaginas || Date.now() + (paginas > 0 ? pausaMs : 0) + margenMs > hastaMs) { truncado = true; break }
    const q = new URLSearchParams({ include_transcript: 'true', include_summary: 'true', include_action_items: 'true' })
    if (desde) q.set('created_after', desde)
    if (cursor) q.set('cursor', cursor)
    if (paginas > 0 && pausaMs) await dormir(pausaMs)
    let data
    try {
      data = await fathomFetch(apiKey, `/meetings?${q}`, { hastaMs: hastaMs - margenMs })
    } catch (err) {
      if (err.plazo) { truncado = true; break }
      throw err
    }
    const pagina = Array.isArray(data?.items) ? data.items : []
    if (alPasar) await alPasar(pagina)
    else items.push(...pagina)
    cursor = data?.next_cursor || null
    paginas++
  } while (cursor)
  return { items, paginas, truncado, cursor: truncado ? cursor : null }
}

/** Crea el webhook de una cuenta. Devuelve { id, secret } (solo llegan aquí). */
export async function crearWebhook(apiKey, destino) {
  const cuerpo = (triggered_for) => ({
    destination_url: destino, triggered_for,
    include_transcript: true, include_summary: true, include_action_items: true,
  })
  let data
  try {
    data = await fathomFetch(apiKey, '/webhooks', { method: 'POST', body: cuerpo(TODOS_LOS_ORIGENES) })
  } catch (err) {
    // Plan sin equipo: rechaza los orígenes de equipo con un 4xx. Se reintenta
    // con los dos que tiene cualquier plan. Una clave mala o un 429 no.
    const s = err.fathomStatus
    // Sin respuesta (caducó o se cortó la red), el aviso PUEDE haberse creado
    // en Fathom sin que sepamos su id: se dice para que no quede huérfano.
    if (!s) {
      console.warn('[fathom] crear webhook sin respuesta; puede haber quedado creado en Fathom para', destino, err?.message || err)
      throw Object.assign(new Error('Fathom no contestó a tiempo al crear el aviso automático. Si en Fathom → Settings → API Access aparece un webhook hacia HELM, bórralo antes de volver a probar.'), { statusCode: 502 })
    }
    if (s < 400 || s >= 500 || s === 401 || s === 403 || s === 429) throw err
    data = await fathomFetch(apiKey, '/webhooks', { method: 'POST', body: cuerpo(ORIGENES_BASICOS) })
  }
  if (!data?.id || !data?.secret) throw Object.assign(new Error('Fathom no devolvió el id o el secreto del webhook.'), { statusCode: 502 })
  return { id: String(data.id), secret: String(data.secret) }
}

/** Borra el webhook. Si ya no existe, da igual: lo que se quería era que no estuviera. */
export async function borrarWebhook(apiKey, id) {
  try {
    await fathomFetch(apiKey, `/webhooks/${encodeURIComponent(id)}`, { method: 'DELETE' })
  } catch (err) {
    if (err.fathomStatus !== 404) throw err
  }
}

/** La URL del webhook de una cuenta. Sin HELM_PUBLIC_URL no hay a dónde mandar. */
export function urlWebhook(clientId, cuenta, base = process.env.HELM_PUBLIC_URL) {
  if (!base) throw Object.assign(new Error('Falta HELM_PUBLIC_URL en el servidor: Fathom no sabría a dónde mandar las llamadas.'), { statusCode: 500 })
  return `${String(base).replace(/\/+$/, '')}/api/webhook/fathom?perfil=${encodeURIComponent(clientId)}&cuenta=${encodeURIComponent(cuenta)}`
}

// ── Cuentas por perfil ─────────────────────────────────────────────────────

export async function cuentasFathom(clientId, db = supabase) {
  const { data, error } = await db.from('user_integrations')
    .select('id, config, enabled, account_index, account_label, updated_at')
    .eq('client_id', clientId).eq('service', SERVICIO).is('member_id', null)
  if (error) throw error
  return (data || []).sort((a, b) => Number(a.account_index) - Number(b.account_index))
}

export async function cuentaFathom(clientId, cuenta, db = supabase) {
  const { data, error } = await db.from('user_integrations')
    .select('id, config, enabled, account_index, account_label, updated_at')
    .eq('client_id', clientId).eq('service', SERVICIO).is('member_id', null)
    .eq('account_index', String(cuenta)).maybeSingle()
  if (error) throw error
  return data || null
}

/** Lo que el navegador puede ver de una cuenta (sin clave ni secreto). */
export function cuentaPublica(row) {
  const c = row?.config || {}
  const n = Number(row?.account_index) || 0
  return {
    cuenta: n,
    etiqueta: row?.account_label || c.name || c.email || `Cuenta ${n + 1}`,
    email: c.email || null,
    name: c.name || null,
    last4: c.last4 || null,
    linkedAt: c.linkedAt || null,
    lastImportAt: c.lastImportAt || null,
    webhook: Boolean(c.webhookId),
    enabled: row?.enabled !== false,
  }
}

// ── La reunión, tal como se guarda ─────────────────────────────────────────

/**
 * ¿Llamada de equipo o de venta? Lo dice Fathom con los dominios de los
 * invitados; si no lo dice, se mira si hay algún invitado de fuera.
 */
export function clasificaTipo(m) {
  const t = m?.calendar_invitees_domains_type
  if (t === 'only_internal') return 'equipo'
  if (t === 'one_or_more_external') return 'venta'
  const inv = Array.isArray(m?.calendar_invitees) ? m.calendar_invitees : []
  return inv.some(i => i?.is_external) ? 'venta' : 'equipo'
}

const fecha = (v) => { const d = v ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null }

/** La reunión de Fathom → las columnas de helm_call_transcripts. */
export function normalizaReunion(m) {
  const inicio = fecha(m?.recording_start_time) || fecha(m?.scheduled_start_time) || fecha(m?.created_at)
  const fin = fecha(m?.recording_end_time) || fecha(m?.scheduled_end_time)
  const duracion = inicio && fin ? Math.max(0, Math.round((new Date(fin) - new Date(inicio)) / 1000)) : null
  const transcript = (Array.isArray(m?.transcript) ? m.transcript : []).map(l => ({
    speaker: l?.speaker?.display_name || '',
    email: l?.speaker?.matched_calendar_invitee_email || null,
    text: String(l?.text || ''),
    timestamp: l?.timestamp || '',
  })).filter(l => l.text)
  const invitees = (Array.isArray(m?.calendar_invitees) ? m.calendar_invitees : []).map(i => ({
    name: i?.name || null,
    email: i?.email ? String(i.email).toLowerCase() : null,
    email_domain: i?.email_domain || null,
    is_external: Boolean(i?.is_external),
    speaker: i?.matched_speaker_display_name || null,
  }))
  const actionItems = (Array.isArray(m?.action_items) ? m.action_items : []).map(a => ({
    description: String(a?.description || ''),
    completed: Boolean(a?.completed),
    timestamp: a?.recording_timestamp || null,
    playback_url: a?.recording_playback_url || null,
    assignee: a?.assignee ? { name: a.assignee.name || null, email: a.assignee.email || null } : null,
  })).filter(a => a.description)
  // raw: lo que mandó Fathom, menos lo pesado. Sirve para depurar sin volver a pedirlo.
  const { transcript: _t, default_summary: _s, action_items: _a, ...resto } = m || {}
  return {
    external_id: m?.recording_id != null ? String(m.recording_id) : '',
    title: m?.title || m?.meeting_title || 'Llamada sin título',
    starts_at: inicio,
    ends_at: fin,
    duracion_seg: duracion,
    recorded_by: m?.recorded_by || null,
    invitees,
    url: m?.url || null,
    share_url: m?.share_url || null,
    meeting_url: m?.meeting_url || null,
    language: m?.transcript_language || null,
    transcript,
    summary_md: m?.default_summary?.markdown_formatted || null,
    action_items: actionItems,
    raw: { ...resto, lineas: transcript.length },
  }
}

/**
 * La URL de la videollamada, comparable: sin protocolo, sin www, sin query ni
 * barra final, en minúsculas. «https://meet.google.com/abc-defg-hij?authuser=0»
 * y «meet.google.com/abc-defg-hij/» son la misma.
 */
export function normalizaUrl(u) {
  if (!u) return ''
  try {
    const url = new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`)
    return (url.hostname.replace(/^www\./, '') + url.pathname.replace(/\/+$/, '')).toLowerCase()
  } catch { return '' }
}

// Los emails de una llamada del calendario, sin el propio (self: el dueño del
// calendario sale en todas sus llamadas y casaría con cualquiera).
const emailsDeLlamada = (c) => new Set([
  ...(Array.isArray(c?.attendees) ? c.attendees.filter(a => !a?.self).map(a => String(a?.email || '').toLowerCase()) : []),
  String(c?.organizer_email || '').toLowerCase(),
].filter(Boolean))

// La misma URL vale hasta 2 h de diferencia: con una sala fija (Zoom personal,
// un Meet de siempre) todas las llamadas del día comparten enlace, y a 12 h
// una grabación de la tarde casaba con la llamada de la mañana.
export const VENTANA_URL_MIN = 120
export const VENTANA_EMAIL_MIN = 20

/** ¿Son la misma reunión? (la grabaron dos cuentas conectadas: misma sala y misma hora). */
export function mismaReunion(a, b) {
  const ua = normalizaUrl(a?.meeting_url), ub = normalizaUrl(b?.meeting_url)
  if (!ua || ua !== ub || !a?.starts_at || !b?.starts_at) return false
  return Math.abs(new Date(a.starts_at) - new Date(b.starts_at)) <= 30 * 60_000
}

/**
 * Empareja una reunión de Fathom con una llamada del calendario (helm_calls).
 * Vale la misma URL de videollamada a ±2 h (las recurrentes y las salas fijas
 * comparten enlace), o empezar a ±20 min con algún invitado en común. Gana la
 * de la misma URL y, entre iguales, la más cercana en hora.
 *
 * Los emails que cuentan: no el de quien grabó (sale en todas sus llamadas) ni
 * el «self» del calendario; y en venta, solo los de fuera, que son los que
 * dicen qué llamada es. `ocupadas`: ids de llamadas ya enlazadas a otra
 * grabación (de otra reunión), que no se pueden repetir.
 * Pura, para poder probarla sin base.
 */
export function emparejaLlamada(reunion, llamadas, { tipo = null, ocupadas = null } = {}) {
  if (!reunion?.starts_at) return null
  const t = new Date(reunion.starts_at).getTime()
  const url = normalizaUrl(reunion.meeting_url)
  const grabador = String(reunion.recorded_by?.email || '').toLowerCase()
  const emails = new Set((reunion.invitees || [])
    .filter(i => tipo !== 'venta' || i?.is_external)
    .map(i => String(i?.email || '').toLowerCase())
    .filter(e => e && e !== grabador))
  let mejor = null
  for (const c of llamadas || []) {
    if (!c?.starts_at || c.status === 'cancelada' || ocupadas?.has(c.id)) continue
    const min = Math.abs(new Date(c.starts_at).getTime() - t) / 60_000
    const mismaUrl = Boolean(url) && normalizaUrl(c.meet_url) === url && min <= VENTANA_URL_MIN
    const comun = min <= VENTANA_EMAIL_MIN && [...emailsDeLlamada(c)].some(e => emails.has(e))
    if (!mismaUrl && !comun) continue
    // La misma URL pesa más que coincidir en hora: se ordena por (url, minutos).
    const puntos = (mismaUrl ? 0 : 1e6) + min
    if (!mejor || puntos < mejor.puntos) mejor = { llamada: c, puntos }
  }
  return mejor?.llamada || null
}

async function buscaLlamada(db, clientId, reunion, tipo) {
  if (!reunion.starts_at) return null
  const t = new Date(reunion.starts_at).getTime()
  const { data, error } = await db.from('helm_calls')
    .select('id, starts_at, meet_url, attendees, organizer_email, status, outcome, contact_id')
    .eq('client_id', clientId)
    .gte('starts_at', new Date(t - VENTANA_URL_MIN * 60_000).toISOString())
    .lte('starts_at', new Date(t + VENTANA_URL_MIN * 60_000).toISOString())
    .limit(100)
  if (error) throw error
  const candidatas = data || []
  if (!candidatas.length) return null
  // Las que ya tienen otra grabación colgada no valen, salvo que sea la misma
  // reunión grabada desde otra cuenta (misma sala y hora).
  const { data: ligadas, error: e2 } = await db.from('helm_call_transcripts')
    .select('call_id, external_id, meeting_url, starts_at')
    .eq('client_id', clientId).in('call_id', candidatas.map(c => c.id))
  if (e2) throw e2
  const ocupadas = new Set((ligadas || [])
    .filter(x => x.external_id !== reunion.external_id && !mismaReunion(x, reunion))
    .map(x => x.call_id))
  return emparejaLlamada(reunion, candidatas, { tipo, ocupadas })
}

/**
 * El contacto del CRM de los invitados de fuera. Sin distinguir mayúsculas
 * (como la sincronización de Google, api/google.js) y, con varios invitados,
 * el primero de la lista que esté en el CRM (no uno cualquiera).
 */
export async function buscaContacto(db, clientId, invitees) {
  const emails = [...new Set((invitees || []).filter(i => i?.is_external && i.email).map(i => String(i.email).toLowerCase()))]
    .filter(e => /^[^\s",()\\]+@[^\s",()\\]+$/.test(e))   // lo que no rompa el filtro de PostgREST
    .slice(0, 20)
  if (!emails.length) return null
  // ilike sin comodines = igual sin mayúsculas; «_» es comodín en ilike, así
  // que se vuelve a comparar en código.
  const { data, error } = await db.from('crm_contacts').select('id, email')
    .eq('client_id', clientId).or(emails.map(e => `email.ilike."${e}"`).join(',')).limit(50)
  if (error) throw error
  const porEmail = new Map((data || []).filter(c => c.email).map(c => [String(c.email).toLowerCase(), c.id]))
  for (const e of emails) if (porEmail.has(e)) return porEmail.get(e)
  return null
}

const COLUMNAS_PREVIAS = 'id, tipo, tipo_manual, call_id, contact_id, analisis_estado, webhook_id, lineas:raw->lineas, resumen:analisis->>resumen'

/**
 * Guarda (o actualiza) una reunión de Fathom en el perfil: la clasifica, la
 * cuelga de su llamada del calendario y de su contacto del CRM. Lo que alguien
 * cambió a mano (el tipo) no se pisa. Devuelve si hay que analizarla.
 * `webhookId`: si es el mismo aviso que ya se aplicó, no se hace nada.
 */
export async function guardaReunion(clientId, cuenta, meeting, { db = supabase, webhookId = null, _reintento = false } = {}) {
  const r = normalizaReunion(meeting)
  if (!r.external_id) throw Object.assign(new Error('La reunión no trae recording_id.'), { statusCode: 400 })

  const { data: antes, error: ePrevia } = await db.from('helm_call_transcripts').select(COLUMNAS_PREVIAS)
    .eq('client_id', clientId).eq('source', 'fathom').eq('external_id', r.external_id).maybeSingle()
  if (ePrevia) throw ePrevia
  if (webhookId && antes?.webhook_id === webhookId) return { id: antes.id, duplicado: true, analizar: false }

  const tipo = antes?.tipo_manual ? antes.tipo : clasificaTipo(meeting)
  const llamada = antes?.call_id ? null : await buscaLlamada(db, clientId, r, tipo)
  const callId = antes?.call_id || llamada?.id || null
  let contactId = antes?.contact_id || null
  if (!contactId && tipo === 'venta') contactId = (await buscaContacto(db, clientId, r.invitees)) || llamada?.contact_id || null

  // Se reanaliza si no hay análisis bueno o si ahora llega transcript y antes no.
  const analizar = !antes || antes.analisis_estado !== 'hecho' || (!Number(antes.lineas) && r.transcript.length > 0)
  const fila = {
    ...r, client_id: clientId, source: 'fathom', cuenta: Number(cuenta) || 0, tipo,
    call_id: callId, contact_id: contactId, updated_at: new Date().toISOString(),
    ...(webhookId ? { webhook_id: webhookId } : {}),
    ...(analizar ? { analisis_estado: 'pendiente', analisis_error: null } : {}),
  }
  if (antes) {
    // Una actualización que llega sin transcripción, resumen, tareas o
    // invitados (Fathom aún procesando, un plan que no los incluye, otra cuenta
    // que la ve compartida) no borra lo que ya había: se queda lo guardado.
    if (!r.transcript.length) { delete fila.transcript; fila.raw = { ...r.raw, lineas: Number(antes.lineas) || 0 } }
    if (!r.summary_md) delete fila.summary_md
    if (!r.action_items.length) delete fila.action_items
    if (!r.invitees.length) delete fila.invitees
    // La cuenta es la que la trajo primero: si otra cuenta la ve compartida,
    // no se la «roba» (contaría en la que no es).
    delete fila.cuenta
  }

  let id = antes?.id
  if (!antes) {
    const { data, error } = await db.from('helm_call_transcripts').insert(fila).select('id').single()
    if (error?.code === '23505' && !_reintento) {
      // El webhook y la importación han llegado a la vez y la otra ya la creó:
      // se vuelve a empezar con esa fila delante (respeta su tipo manual, su
      // webhook_id y no cuenta como nueva).
      return guardaReunion(clientId, cuenta, meeting, { db, webhookId, _reintento: true })
    }
    if (error) throw error
    id = data.id
  } else {
    const { error } = await db.from('helm_call_transcripts').update(fila).eq('id', antes.id)
    if (error) throw error
  }

  // La llamada del calendario: si estaba «agendada», ya se hizo (hay grabación).
  if (llamada && llamada.status === 'agendada') {
    await db.from('helm_calls').update({ status: 'hecha', updated_at: new Date().toISOString() })
      .eq('id', llamada.id).eq('status', 'agendada')
  }
  // Se acaba de enlazar con su llamada y el análisis ya estaba hecho (la
  // grabación entró antes de sincronizar el calendario): «Qué pasó» se rellena
  // ahora, que el análisis no se va a repetir. Nunca pisa uno escrito.
  if (llamada && antes?.resumen && !analizar) await rellenaOutcome(llamada.id, antes.resumen, db).catch(() => false)
  return { id, nuevo: !antes, tipo, call_id: callId, analizar }
}
