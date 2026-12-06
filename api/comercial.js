// HELM — Administración comercial: la actividad del CRM de cada comercial.
//
// GET /api/comercial?clientId=&desde=AAAA-MM-DD&hasta=AAAA-MM-DD
//
// Solo para quien MANDA en el perfil (mandaEnPerfil: plataforma, administrador
// de la agencia, nivel propietario/admin, dueño). Un comercial no puede ver
// los números de sus compañeros: el panel esconde la sección y, como el
// endpoint se puede llamar a mano, aquí se vuelve a exigir.
//
// Devuelve los datos en bruto del rango (ya atribuidos a cada comercial) y el
// panel los cruza con los filtros (src/helm/views/AdminComercial.jsx):
//   · movimientos → cambios de etapa. De crm_movimientos (migración 133) si
//                   existe; si no, de los eventos de reports (solo contactado,
//                   interesado y venta: es lo único que guardaba el CRM).
//   · actividades → notas, llamadas, WhatsApp, emails… (crm_activities). Si la
//                   nota no dice quién la hizo, es del dueño del pipeline.
//   · partes      → el parte del Diario (reports manual): llamadas a mano.
//   · ventas      → la tabla sales del rango.
//   · embudo      → cuántos leads hay AHORA en cada etapa de cada pipeline.
import { supabase } from './lib/supabase.js'
import { applyCors, rateLimit, getClientIp } from './_lib/auth.js'
import { requireProfileAccess, mandaEnPerfil } from './_lib/access.js'
// Qué SIGNIFICA cada etapa (la misma regla que el panel): así «INTERESADOS»
// con la clave «nueva_etapa_11» cuenta como interesado.
import { mapaEtapas } from '../src/helm/crm/fases.js'

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/
const MAX_DIAS = 400
const TZ = 'Europe/Madrid'

// Igual que helm_norm_nombre en la base: así casa «~Ortega» con «Ortega».
export const normNombre = (t) => String(t || '').toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]/g, '')

const fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
/** El día (AAAA-MM-DD) en Madrid de una marca de tiempo. */
export const diaMadrid = (ts) => (ts ? fmtDia.format(new Date(ts)) : null)

// Los eventos de reports guardan la hora de Madrid sin zona: a ISO en UTC.
function madridAISO(local) {
  const supuesta = new Date(`${String(local).slice(0, 19)}Z`)
  if (Number.isNaN(supuesta.getTime())) return null
  const en = (tz) => new Date(supuesta.toLocaleString('en-US', { timeZone: tz }))
  return new Date(supuesta - (en(TZ) - en('UTC'))).toISOString()
}

const sumarDias = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

// Pagina hasta el final (PostgREST corta en 1000).
async function todas(consulta, { tope = 50000, bloque = 1000 } = {}) {
  const filas = []
  for (let desde = 0; desde < tope; desde += bloque) {
    const { data, error } = await consulta().range(desde, desde + bloque - 1)
    if (error) throw error
    filas.push(...(data || []))
    if (!data || data.length < bloque) break
  }
  return filas
}

export default async function handler(req, res) {
  applyCors(req, res)
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método no permitido' })
  if (!rateLimit({ key: `comercial:${getClientIp(req)}`, max: 30, windowMs: 60_000 }).ok) {
    return res.status(429).json({ error: 'Demasiadas peticiones' })
  }

  const { clientId } = req.query
  let { desde, hasta } = req.query
  if (!clientId) return res.status(400).json({ error: 'Falta clientId' })

  try {
    const auth = await requireProfileAccess(req, clientId)
    if (!(await mandaEnPerfil(auth, clientId))) {
      return res.status(403).json({ error: 'La administración comercial es solo para los administradores del perfil.' })
    }

    const hoy = diaMadrid(Date.now())
    if (!RE_FECHA.test(hasta || '')) hasta = hoy
    if (!RE_FECHA.test(desde || '')) desde = sumarDias(hasta, -29)
    if (desde > hasta) [desde, hasta] = [hasta, desde]
    if ((new Date(hasta) - new Date(desde)) / 86_400_000 > MAX_DIAS) desde = sumarDias(hasta, -MAX_DIAS)
    // Se pide un día de margen a cada lado (el corte es en hora de Madrid) y se
    // recorta después por el día de Madrid.
    const iniTs = `${sumarDias(desde, -1)}T00:00:00Z`
    const finTs = `${sumarDias(hasta, 1)}T23:59:59Z`
    const enRango = (dia) => dia && dia >= desde && dia <= hasta

    // ── Equipo y pipelines ────────────────────────────────────────────────
    const [{ data: equipo, error: eEq }, { data: pipes, error: ePi }] = await Promise.all([
      supabase.from('helm_team').select('id, name, role, active, login_id').eq('client_id', clientId),
      supabase.from('crm_pipelines').select('id, name, stages, is_default, created_at').eq('client_id', clientId),
    ])
    if (eEq) throw eEq
    if (ePi) throw ePi

    const porNombre = new Map()
    for (const p of equipo || []) {
      const k = normNombre(p.name)
      // Si hay dos con el mismo nombre, manda el activo.
      if (k && (!porNombre.has(k) || p.active)) porNombre.set(k, p)
    }
    // Dueño de cada pipeline: el miembro con el mismo nombre (como el trigger).
    const duenoPipe = new Map()
    for (const pi of pipes || []) {
      const p = porNombre.get(normNombre(pi.name))
      duenoPipe.set(pi.id, p ? { id: p.id, name: p.name } : null)
    }
    const pipeDefecto = [...(pipes || [])].sort((a, b) =>
      (b.is_default === true) - (a.is_default === true) || String(a.created_at).localeCompare(String(b.created_at)))[0]?.id || null

    // ── Contactos (para atribuir y para el embudo) ────────────────────────
    const contactos = await todas(() => supabase.from('crm_contacts')
      .select('id, name, pipeline_id, status, deal_value, created_at, assigned_to, assigned_cold_caller, assigned_setter, assigned_closer')
      .eq('client_id', clientId).order('id'))
    const contactoPorId = new Map(contactos.map(c => [c.id, c]))
    const duenoDeContacto = (contactId) => {
      const c = contactoPorId.get(contactId)
      if (!c) return null
      return duenoPipe.get(c.pipeline_id || pipeDefecto) || null
    }
    // Quien lleva el lead (caller, setter, closer o responsable), si es del
    // equipo. Es a quien se atribuye lo que no dice quién lo hizo en un
    // pipeline que no es de nadie (antes salía «Sin comercial»).
    const genteDeContacto = (contactId) => {
      const c = contactoPorId.get(contactId)
      if (!c) return null
      for (const n of [c.assigned_cold_caller, c.assigned_setter, c.assigned_closer, c.assigned_to]) {
        const p = porNombre.get(normNombre(n))
        if (p) return { id: p.id, name: p.name }
      }
      return null
    }

    // El significado de las etapas de cada pipeline.
    const etapasDe = new Map((pipes || []).map(p => [p.id, mapaEtapas(Array.isArray(p.stages) ? p.stages : [])]))
    const faseEn = (pipelineId, stage) => {
      const m = etapasDe.get(pipelineId || pipeDefecto)
      if (!m || !m.has(stage)) return undefined   // el panel lo adivinará por la clave
      return m.get(stage).fase
    }

    const embudo = {}
    const embudoFases = {}
    for (const c of contactos) {
      const pid = c.pipeline_id || pipeDefecto || 'sin'
      embudo[pid] = embudo[pid] || {}
      const k = c.status || ''
      embudo[pid][k] = (embudo[pid][k] || 0) + 1
      const f = faseEn(c.pipeline_id, k)
      if (f !== undefined) {
        embudoFases[pid] = embudoFases[pid] || {}
        embudoFases[pid][f || 'otra'] = (embudoFases[pid][f || 'otra'] || 0) + 1
      }
    }

    // ── Movimientos de etapa ──────────────────────────────────────────────
    let fuente = 'movimientos'
    let movimientos = []
    const { error: eMov } = await supabase.from('crm_movimientos')
      .select('id').eq('client_id', clientId).limit(1)
    if (eMov) {
      // Sin la migración 133: lo que hay en reports.
      fuente = 'reportes'
      const reps = await todas(() => supabase.from('reports')
        .select('id, date, person_id, name, events')
        .eq('client_id', clientId).eq('source', 'evento')
        .gte('date', desde).lte('date', hasta).order('date'))
      for (const r of reps) {
        for (const [i, e] of (Array.isArray(r.events) ? r.events : []).entries()) {
          const at = madridAISO(e.at || `${r.date}T12:00:00`)
          movimientos.push({
            id: `${r.id}:${i}`, at, dia: diaMadrid(at) || r.date,
            person_id: r.person_id, person_name: r.name || '',
            contact_id: e.contact_id || null, contact_name: e.contact_name || '',
            pipeline_id: contactoPorId.get(e.contact_id)?.pipeline_id || null,
            de: null, a: e.stage || e.tipo || '', amount: Number(e.amount) || 0, origen: 'reporte',
          })
        }
      }
    } else {
      const filas = await todas(() => supabase.from('crm_movimientos')
        .select('id, at, person_id, person_name, contact_id, contact_name, pipeline_id, de, a, amount, origen')
        .eq('client_id', clientId).gte('at', iniTs).lte('at', finTs).order('at'))
      movimientos = filas.map(m => ({ ...m, dia: diaMadrid(m.at), amount: Number(m.amount) || 0 }))
        .filter(m => enRango(m.dia))
    }
    // Cada movimiento con su fase real y, si no tiene comercial, el de quien
    // lleva el lead.
    movimientos = movimientos.map(m => {
      const fase = faseEn(m.pipeline_id || contactoPorId.get(m.contact_id)?.pipeline_id, m.a)
      if (m.person_id) return { ...m, fase }
      const g = genteDeContacto(m.contact_id)
      return g ? { ...m, fase, person_id: g.id, person_name: g.name, atribuida: 'responsable' } : { ...m, fase }
    })

    // ── Actividades (notas, llamadas…) ────────────────────────────────────
    const acts = await todas(() => supabase.from('crm_activities')
      .select('id, contact_id, type, custom_type, title, description, outcome, duration_minutes, performed_by, performed_by_id, performed_at')
      .eq('client_id', clientId).gte('performed_at', iniTs).lte('performed_at', finTs).order('performed_at'))
    const actividades = []
    for (const a of acts) {
      const dia = diaMadrid(a.performed_at)
      if (!enRango(dia)) continue
      let person_id = a.performed_by_id || null
      let person_name = a.performed_by || ''
      let atribuida = 'registro'
      if (!person_id && person_name) {
        const p = porNombre.get(normNombre(person_name))
        if (p) person_id = p.id
      }
      if (!person_id) {
        const d = duenoDeContacto(a.contact_id)
        if (d) { person_id = d.id; person_name = d.name; atribuida = 'pipeline' }
      }
      if (!person_id) {
        const g = genteDeContacto(a.contact_id)
        if (g) { person_id = g.id; person_name = g.name; atribuida = 'responsable' }
      }
      const c = contactoPorId.get(a.contact_id)
      actividades.push({
        id: a.id, at: a.performed_at, dia, person_id, person_name, atribuida,
        contact_id: a.contact_id, contact_name: c?.name || '', pipeline_id: c?.pipeline_id || null,
        type: a.type === 'custom' ? (a.custom_type || 'custom') : a.type,
        title: a.title || '', outcome: a.outcome || '',
        description: String(a.description || '').slice(0, 400),
        duration: a.duration_minutes || 0,
      })
    }

    // ── Partes del Diario (llamadas a mano) ───────────────────────────────
    const { data: partesRaw, error: ePa } = await supabase.from('reports')
      .select('date, person_id, name, role, calls_made, closes, appointments_booked, scheduled_calls, qualified, lost, follow_ups, conversations_opened')
      .eq('client_id', clientId).eq('source', 'manual').gte('date', desde).lte('date', hasta)
    if (ePa) throw ePa
    const partes = (partesRaw || []).map(p => ({
      ...p, dia: p.date,
      person_id: p.person_id || porNombre.get(normNombre(p.name))?.id || null,
    }))

    // ── Ventas ────────────────────────────────────────────────────────────
    const { data: ventasRaw, error: eVe } = await supabase.from('sales')
      .select('id, date, client_name, product, revenue, cash_collected, closer, setter, status, contact_id')
      .eq('client_id', clientId).gte('date', desde).lte('date', hasta)
    if (eVe) throw eVe
    const ventas = (ventasRaw || []).map(v => {
      const p = porNombre.get(normNombre(v.closer)) || duenoDeContacto(v.contact_id) || genteDeContacto(v.contact_id)
      return { ...v, dia: v.date, person_id: p?.id || null, person_name: p?.name || v.closer || '' }
    })

    return res.status(200).json({
      desde, hasta, fuente,
      equipo: (equipo || []).map(p => ({ id: p.id, name: p.name, role: p.role, active: p.active })),
      pipelines: (pipes || []).map(p => ({ id: p.id, name: p.name, stages: p.stages, dueno: duenoPipe.get(p.id) })),
      movimientos, actividades, partes, ventas, embudo, embudoFases,
    })
  } catch (err) {
    const status = err.statusCode || 500
    if (status >= 500) console.error('[comercial]', err)
    return res.status(status).json({ error: status >= 500 ? 'Error al leer la actividad comercial' : err.message })
  }
}
