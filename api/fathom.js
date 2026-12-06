// HELM — Fathom por perfil y el Estudio de llamadas (Llamadas → Estudio).
//
//   GET    ?action=status   &clientId=                 → cuentas conectadas (sin claves)
//   POST   ?action=link     { clientId, apiKey, etiqueta? } → valida la clave, crea el webhook y guarda
//   DELETE ?action=unlink   &clientId=&cuenta=          → borra el webhook en Fathom y la cuenta
//   POST   ?action=importar { clientId, dias?, cuenta?, cursores? } → trae las llamadas de los últimos N días
//   GET    ?action=lista    &clientId=&tipo=            → transcripciones (sin el texto entero) y la cola
//   GET    ?action=detalle  &clientId=&id=              → una, con su transcripción
//   POST   ?action=tipo     { clientId, id, tipo }       → equipo/venta a mano (y se reanaliza)
//   POST   ?action=analizar { clientId, id? }            → reanaliza una, o las pendientes (con tope)
//   GET    ?action=estudio  &clientId=                  → agregados de venta y de equipo
//
// Una cuenta por usuario de Fathom (su clave ve lo suyo y lo compartido con él):
// cada comercial puede conectar la suya. Ver api/_lib/fathom.js.
//
// Quién puede: entrar al perfil (requireProfileAccess) no basta. Hace falta
// tener la sección Llamadas (puedeVerSeccion, como Email marketing): las
// transcripciones tienen de todo, también las reuniones internas. Conectar
// una cuenta lo puede hacer cualquiera que vea la sección (cada comercial trae
// SU clave); desconectarla, quien la conectó o quien manda en el perfil.
import { supabase } from './lib/supabase.js'
import { applyCors, rateLimit, getClientIp, writeAudit } from './_lib/auth.js'
import { requireProfileAccess, puedeVerSeccion, mandaEnPerfil } from './_lib/access.js'
import { proveedorDe } from './_lib/llm.js'
import {
  SERVICIO, validarClave, crearWebhook, borrarWebhook, urlWebhook, listarReuniones,
  cuentasFathom, cuentaFathom, cuentaPublica, guardaReunion, buscaContacto,
} from './_lib/fathom.js'
import { encolaAnalisis, estadoCola, agregaVenta, agregaEquipo, SIN_TRANSCRIPCION } from './_lib/llamadas-estudio.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SECCION = 'llamadas'
// Lo que lleva la lista: todo menos el texto de la llamada y el crudo.
const COLUMNAS_LISTA = 'id, cuenta, call_id, contact_id, tipo, tipo_manual, title, starts_at, ends_at, duracion_seg, recorded_by, invitees, share_url, action_items, analisis, analisis_estado, analisis_error, analizado_en, created_at'
// Tope de un import: el túnel corta a los 100 s. Ni las peticiones a Fathom ni
// sus esperas pasan de aquí (api/_lib/fathom.js); lo que falte se sigue con
// los cursores que se devuelven.
const IMPORT_MAX_MS = 70_000

const fuera = (statusCode, message) => Object.assign(new Error(message), { statusCode })

// Cuántas se mandan a analizar solas tras importar o con «Analizar pendientes».
// Con el modelo local (CPU, minutos por llamada, y Ollama atiende de una en
// una a TODOS los perfiles) pocas: las más recientes; el resto queda
// «pendiente» para cuando se pida. Con Claude, más.
async function topeAnalisis(clientId) {
  const prov = await proveedorDe(clientId).catch(() => ({ tipo: 'local' }))
  return prov.tipo === 'claude' ? 40 : 10
}

export default async function handler(req, res) {
  applyCors(req, res)
  if (req.method === 'OPTIONS') return res.status(200).end()

  const action = req.query.action
  const ip = getClientIp(req)
  // Por IP antes de autenticar (holgado: una oficina comparte IP y el panel
  // refresca solo mientras analiza) y por usuario y perfil después.
  const gate = rateLimit({ key: `fathom:${ip}`, max: 240, windowMs: 60_000 })
  if (!gate.ok) {
    res.setHeader('Retry-After', String(gate.retryAfter))
    return res.status(429).json({ error: 'Demasiadas peticiones', retryAfter: gate.retryAfter })
  }

  const clientId = req.query.clientId || req.body?.clientId
  // Un solo perfil por petición: el que se comprueba es el que se usa.
  if (req.query?.clientId && req.body?.clientId && String(req.query.clientId) !== String(req.body.clientId)) {
    return res.status(400).json({ error: 'El perfil de la URL y el del cuerpo no coinciden' })
  }
  if (!clientId || !UUID.test(String(clientId))) return res.status(400).json({ error: 'clientId requerido' })

  let auth
  try {
    auth = await requireProfileAccess(req, clientId)
    if (!(await puedeVerSeccion(auth, clientId, SECCION))) throw fuera(403, 'Tu rol no tiene acceso a Llamadas en este perfil.')
  } catch (err) {
    if ((err.statusCode || 500) >= 500) console.error('[fathom] acceso', err?.message || err)
    return res.status(err.statusCode || 401).json({ error: (err.statusCode || 500) >= 500 ? 'No se ha podido comprobar el acceso.' : err.message })
  }
  const g1 = rateLimit({ key: `fathom-u:${auth?.userId || ip}:${clientId}`, max: 90, windowMs: 60_000 })
  if (!g1.ok) {
    res.setHeader('Retry-After', String(g1.retryAfter))
    return res.status(429).json({ error: 'Demasiadas peticiones', retryAfter: g1.retryAfter })
  }

  try {
    // ── status ───────────────────────────────────────────────────────────
    if (req.method === 'GET' && action === 'status') {
      const filas = await cuentasFathom(clientId)
      const cuentas = []
      for (const f of filas) {
        const { count } = await supabase.from('helm_call_transcripts').select('id', { count: 'exact', head: true })
          .eq('client_id', clientId).eq('cuenta', Number(f.account_index) || 0)
        cuentas.push({ ...cuentaPublica(f), llamadas: count || 0 })
      }
      return res.status(200).json({ linked: cuentas.length > 0, cuentas })
    }

    // ── link ─────────────────────────────────────────────────────────────
    // Se valida la clave y se crea el webhook ANTES de guardar: si algo falla,
    // no queda una cuenta a medias (y si falla guardar, se borra el webhook).
    if (req.method === 'POST' && action === 'link') {
      const apiKey = String(req.body?.apiKey || '').trim()
      if (!apiKey || apiKey.length < 10 || apiKey.length > 500 || /\s/.test(apiKey)) return res.status(400).json({ error: 'Pega la clave de API de Fathom' })
      const filas = await cuentasFathom(clientId)
      if (filas.some(f => f.config?.apiKey === apiKey)) return res.status(409).json({ error: 'Esa clave ya está conectada en este perfil' })
      if (filas.length >= 20) return res.status(400).json({ error: 'Este perfil ya tiene 20 cuentas de Fathom' })
      // Una clave de Fathom ve TODO lo de su usuario (sus llamadas con todos sus
      // clientes y lo que le comparten): en dos perfiles, las llamadas de un
      // cliente acabarían en el perfil de otro. Una clave, un perfil.
      const { data: enOtro, error: eOtro } = await supabase.from('user_integrations').select('client_id')
        .eq('service', SERVICIO).eq('config->>apiKey', apiKey).neq('client_id', clientId).limit(1)
      if (eOtro) throw eOtro
      if (enOtro?.length) {
        return res.status(409).json({ error: 'Esa clave de Fathom ya está conectada en otro perfil de HELM. Todo lo que ve esa cuenta entraría en los dos: desconéctala allí primero (o usa la clave de otra persona).' })
      }

      let info
      try { info = await validarClave(apiKey) } catch (err) {
        return res.status(err.statusCode === 429 ? 429 : 400).json({ error: err.message })
      }
      // Número nuevo, sin reutilizar el de una cuenta desconectada: sus llamadas
      // se quedan con su número y no deben sumarse a la cuenta que llegue después.
      const { data: ultima } = await supabase.from('helm_call_transcripts').select('cuenta')
        .eq('client_id', clientId).order('cuenta', { ascending: false }).limit(1)
      const cuenta = Math.max(
        filas.reduce((m, f) => Math.max(m, Number(f.account_index) + 1 || 0), 0),
        ultima?.[0] ? Number(ultima[0].cuenta) + 1 : 0,
      )
      let webhook
      try { webhook = await crearWebhook(apiKey, urlWebhook(clientId, cuenta)) } catch (err) {
        return res.status(err.statusCode && err.statusCode < 500 ? err.statusCode : 502)
          .json({ error: `No se pudo crear el aviso automático en Fathom: ${err.message}` })
      }
      const etiqueta = String(req.body?.etiqueta || '').trim().slice(0, 80) || info.name || info.email || `Cuenta ${cuenta + 1}`
      const config = {
        apiKey, last4: apiKey.slice(-4), webhookId: webhook.id, webhookSecret: webhook.secret,
        email: info.email, name: info.name, linkedAt: new Date().toISOString(), lastImportAt: null,
        // Quien la conectó puede desconectarla aunque no mande en el perfil.
        linkedBy: auth?.userId || null,
      }
      const { error } = await supabase.from('user_integrations').insert({
        client_id: clientId, member_id: null, service: SERVICIO, account_index: String(cuenta),
        account_label: etiqueta, config, enabled: true, updated_at: new Date().toISOString(),
      })
      if (error) {
        await borrarWebhook(apiKey, webhook.id).catch(e => console.warn('[fathom] webhook huérfano', webhook.id, e?.message || e))
        // Dos altas a la vez con el mismo número: el índice único de la 138 lo para.
        if (error.code === '23505') return res.status(409).json({ error: 'Se estaba conectando otra cuenta a la vez. Prueba otra vez.' })
        console.error('[fathom] guardar cuenta', error.message)
        return res.status(500).json({ error: 'No se pudo guardar la cuenta. Prueba otra vez.' })
      }
      await writeAudit({ clientId, action: 'fathom.linked', req, metadata: { cuenta, email: info.email } })
      return res.status(200).json({ linked: true, cuenta, etiqueta, email: info.email, reuniones: info.reuniones })
    }

    // ── unlink ───────────────────────────────────────────────────────────
    // Las llamadas ya importadas se quedan: son del perfil, no de la clave.
    if (req.method === 'DELETE' && action === 'unlink') {
      const fila = await cuentaFathom(clientId, String(req.query.cuenta ?? ''))
      if (!fila) return res.status(404).json({ error: 'Esa cuenta no está conectada' })
      const suya = Boolean(auth?.userId) && fila.config?.linkedBy === auth.userId
      if (!suya && !(await mandaEnPerfil(auth, clientId))) {
        return res.status(403).json({ error: 'Solo puede desconectarla quien la conectó o quien administra el perfil.' })
      }
      let aviso = null
      if (fila.config?.apiKey && fila.config?.webhookId) {
        try { await borrarWebhook(fila.config.apiKey, fila.config.webhookId) } catch (err) {
          aviso = `No se pudo borrar el aviso en Fathom (${err.message}). Bórralo a mano en Fathom → Settings → API Access si sigue ahí.`
        }
      }
      const { error } = await supabase.from('user_integrations').delete().eq('id', fila.id)
      if (error) throw error
      await writeAudit({ clientId, action: 'fathom.unlinked', req, metadata: { cuenta: fila.account_index } })
      return res.status(200).json({ ok: true, aviso })
    }

    // ── importar ─────────────────────────────────────────────────────────
    // Página a página: se pide una a Fathom, se guarda y se mira el reloj. Si
    // no da tiempo a todo, se devuelve `cursores` ({cuenta: cursor}; '' = desde
    // el principio) y el panel sigue con otra petición, sin volver a recorrer
    // lo ya traído.
    if (req.method === 'POST' && action === 'importar') {
      const cursores = req.body?.cursores && typeof req.body.cursores === 'object' && !Array.isArray(req.body.cursores) ? req.body.cursores : null
      if (cursores && Object.values(cursores).some(c => typeof c !== 'string' || c.length > 1000)) return res.status(400).json({ error: 'cursores no válidos' })
      // Empezar una importación, 4 cada 10 min; seguir una cortada, más.
      const g = cursores
        ? rateLimit({ key: `fathom-seguir:${clientId}`, max: 30, windowMs: 10 * 60_000 })
        : rateLimit({ key: `fathom-importar:${clientId}`, max: 4, windowMs: 10 * 60_000 })
      if (!g.ok) return res.status(429).json({ error: 'Ya se ha importado hace nada. Espera unos minutos.', retryAfter: g.retryAfter })
      const dias = Math.min(90, Math.max(1, Math.round(Number(req.body?.dias) || 30)))
      let filas = await cuentasFathom(clientId)
      if (req.body?.cuenta != null) filas = filas.filter(f => String(f.account_index) === String(req.body.cuenta))
      if (cursores) filas = filas.filter(f => Object.hasOwn(cursores, String(f.account_index)))
      if (!filas.length) return res.status(400).json({ error: 'No hay ninguna cuenta de Fathom conectada' })

      const desde = new Date(Date.now() - dias * 86_400_000).toISOString()
      const hastaMs = Date.now() + IMPORT_MAX_MS
      const r = { dias, revisadas: 0, nuevas: 0, actualizadas: 0, venta: 0, equipo: 0, enlazadas: 0, errores: [], incompleto: false }
      const siguientes = {}
      const analizar = []
      for (const f of filas) {
        const cuenta = Number(f.account_index) || 0
        const nombre = cuentaPublica(f).etiqueta
        const desdeCursor = cursores?.[String(f.account_index)] || null
        // Sin tiempo ni para empezar esta cuenta: queda para la siguiente tanda.
        if (Date.now() > hastaMs - 10_000) { r.incompleto = true; siguientes[cuenta] = desdeCursor || ''; continue }
        const guardaPagina = async (items) => {
          for (const m of items) {
            r.revisadas++
            try {
              const g2 = await guardaReunion(clientId, cuenta, m)
              if (g2.nuevo) r.nuevas++; else r.actualizadas++
              r[g2.tipo]++
              if (g2.call_id) r.enlazadas++
              if (g2.analizar) analizar.push(g2.id)
            } catch (err) {
              if (r.errores.length < 10) r.errores.push(`${m?.title || m?.recording_id}: ${err.statusCode && err.statusCode < 500 ? err.message : 'no se pudo guardar'}`)
              if (!(err.statusCode < 500)) console.error('[fathom] guardar reunión', err?.message || err)
            }
          }
        }
        let lote
        try {
          lote = await listarReuniones(f.config.apiKey, { desde, hastaMs, cursor: desdeCursor, alPasar: guardaPagina })
        } catch (err) {
          r.errores.push(`${nombre}: ${err.message}`)
          continue
        }
        if (lote.truncado) { r.incompleto = true; siguientes[cuenta] = lote.cursor || desdeCursor || '' }
        // Se relee la fila antes de escribir: si alguien cambió la config
        // mientras se importaba, no se pisa con la copia de hace un minuto.
        const fresca = await cuentaFathom(clientId, f.account_index).catch(() => null)
        if (fresca) {
          await supabase.from('user_integrations')
            .update({ config: { ...fresca.config, lastImportAt: new Date().toISOString() }, updated_at: new Date().toISOString() })
            .eq('id', fresca.id)
        }
      }
      // El análisis va aparte y con tope: las más recientes (Fathom las da de
      // más nueva a más antigua). El resto queda «pendiente» en el panel.
      const tope = analizar.length ? await topeAnalisis(clientId) : 0
      const ya = analizar.slice(0, tope)
      if (ya.length) encolaAnalisis(ya, clientId)
      return res.status(200).json({ ...r, cursores: r.incompleto ? siguientes : null, analizando: ya.length, sinAnalizar: analizar.length - ya.length })
    }

    // ── lista ────────────────────────────────────────────────────────────
    // Con la cola de este perfil: el panel distingue «en cola» de «pendiente»
    // (tras reiniciar helm-api la cola se vacía y nada se analiza solo).
    if (req.method === 'GET' && action === 'lista') {
      let q = supabase.from('helm_call_transcripts').select(COLUMNAS_LISTA)
        .eq('client_id', clientId).order('starts_at', { ascending: false, nullsFirst: false }).limit(300)
      if (['equipo', 'venta'].includes(req.query.tipo)) q = q.eq('tipo', req.query.tipo)
      const { data, error } = await q
      if (error) throw error
      return res.status(200).json({ llamadas: data || [], cola: estadoCola(clientId) })
    }

    // ── detalle ──────────────────────────────────────────────────────────
    if (req.method === 'GET' && action === 'detalle') {
      const id = String(req.query.id || '')
      if (!UUID.test(id)) return res.status(400).json({ error: 'id requerido' })
      const { data, error } = await supabase.from('helm_call_transcripts')
        .select(`${COLUMNAS_LISTA}, url, meeting_url, language, transcript, summary_md`)
        .eq('client_id', clientId).eq('id', id).maybeSingle()
      if (error) throw error
      if (!data) return res.status(404).json({ error: 'No existe' })
      let llamada = null
      if (data.call_id) {
        const { data: c } = await supabase.from('helm_calls').select('id, title, starts_at, status, outcome, meet_url')
          .eq('client_id', clientId).eq('id', data.call_id).maybeSingle()
        llamada = c || null
      }
      let contacto = null
      if (data.contact_id) {
        const { data: c } = await supabase.from('crm_contacts').select('id, name, email, company')
          .eq('client_id', clientId).eq('id', data.contact_id).maybeSingle()
        contacto = c || null
      }
      const cola = estadoCola(clientId)
      return res.status(200).json({ llamada: data, calendario: llamada, contacto, enCola: cola.actual === id || cola.enCola.includes(id) })
    }

    // ── tipo ─────────────────────────────────────────────────────────────
    if (req.method === 'POST' && action === 'tipo') {
      const id = String(req.body?.id || '')
      const tipo = req.body?.tipo
      if (!UUID.test(id) || !['equipo', 'venta'].includes(tipo)) return res.status(400).json({ error: 'id y tipo (equipo|venta) requeridos' })
      // El análisis de antes era del otro tipo: se tira y se rehace.
      const { data, error } = await supabase.from('helm_call_transcripts')
        .update({ tipo, tipo_manual: true, analisis: null, analisis_estado: 'pendiente', analisis_error: null, updated_at: new Date().toISOString() })
        .eq('client_id', clientId).eq('id', id).select('id, contact_id, invitees')
      if (error) throw error
      if (!data?.length) return res.status(404).json({ error: 'No existe' })
      // Pasada a venta a mano: se busca su contacto del CRM, que al entrar
      // como equipo no se buscó.
      if (tipo === 'venta' && !data[0].contact_id) {
        const contactId = await buscaContacto(supabase, clientId, data[0].invitees || []).catch(() => null)
        if (contactId) await supabase.from('helm_call_transcripts').update({ contact_id: contactId }).eq('id', id).eq('client_id', clientId)
      }
      encolaAnalisis(id, clientId)
      return res.status(200).json({ ok: true, tipo })
    }

    // ── analizar ─────────────────────────────────────────────────────────
    if (req.method === 'POST' && action === 'analizar') {
      let ids
      if (req.body?.id) {
        if (!UUID.test(String(req.body.id))) return res.status(400).json({ error: 'id no válido' })
        const { data, error } = await supabase.from('helm_call_transcripts').select('id').eq('client_id', clientId).eq('id', req.body.id)
        if (error) throw error
        ids = (data || []).map(r => r.id)
        if (!ids.length) return res.status(404).json({ error: 'No existe' })
      } else {
        // Las pendientes y con error, las más recientes primero y con el mismo
        // tope que al importar. Las que fallaron porque Fathom no mandó nada
        // no: volverían a fallar igual (se reintentan al llegar su transcripción).
        const { data, error } = await supabase.from('helm_call_transcripts').select('id, analisis_estado, analisis_error')
          .eq('client_id', clientId).neq('analisis_estado', 'hecho')
          .order('starts_at', { ascending: false, nullsFirst: false }).limit(300)
        if (error) throw error
        const cola = estadoCola(clientId)
        const ocupadas = new Set([...cola.enCola, cola.actual].filter(Boolean))
        const tope = await topeAnalisis(clientId)
        ids = (data || []).filter(r => r.analisis_error !== SIN_TRANSCRIPCION && !ocupadas.has(r.id)).map(r => r.id).slice(0, tope)
      }
      if (ids.length) {
        await supabase.from('helm_call_transcripts').update({ analisis_estado: 'pendiente', analisis_error: null }).in('id', ids).eq('client_id', clientId)
        encolaAnalisis(ids, clientId)
      }
      return res.status(200).json({ encoladas: ids.length })
    }

    // ── estudio ──────────────────────────────────────────────────────────
    if (req.method === 'GET' && action === 'estudio') {
      const { data, error } = await supabase.from('helm_call_transcripts')
        .select('id, tipo, call_id, title, starts_at, duracion_seg, action_items, analisis, analisis_estado')
        .eq('client_id', clientId).order('starts_at', { ascending: false, nullsFirst: false }).limit(1000)
      if (error) throw error
      const filas = data || []
      return res.status(200).json({ venta: agregaVenta(filas), equipo: agregaEquipo(filas) })
    }

    return res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    const missing = err?.code === '42P01' || /does not exist|schema cache/i.test(err?.message || '')
    if (missing) return res.status(503).json({ error: 'Falta aplicar la migración 138_llamadas_fathom.sql', migracion: true })
    console.error('[fathom]', action, err?.message || err)
    // Al navegador no le llegan los detalles de la base (tablas, constraints).
    const code = err.statusCode || 500
    return res.status(code).json({ error: code < 500 ? err.message : 'No se ha podido hacer. Prueba otra vez.' })
  }
}
