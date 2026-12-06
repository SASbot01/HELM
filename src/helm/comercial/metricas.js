// HELM — Administración comercial · las métricas que salen del CRM.
//
// Funciones puras: reciben lo que devuelve GET /api/comercial y los filtros, y
// devuelven los números. Sin React, para poder probarlas con datos de verdad
// (tests/comercial-metricas.test.js).
//
// Cada pipeline tiene sus propias claves de etapa; aquí se agrupan en FASES
// comunes por el nombre de la clave, para poder comparar comerciales:
//   entrada → primer contacto → contactado → interesado → demo agendada →
//   demo hecha → negociación → venta → postventa      (y aparte: perdido)

export const FASES = [
  { key: 'entrada', label: 'Lead nuevo', re: /^(entrada|nuevo|new|lead)$/ },
  { key: 'primer_contacto', label: 'Primer contacto', re: /primer.?contacto|first/ },
  { key: 'contactado', label: 'Contactado', re: /^(contactado|contacted)$/ },
  { key: 'interesado', label: 'Interesado', re: /interes|cualific|qualif/ },
  { key: 'demo_agendada', label: 'Demo agendada', re: /demo.?(prep|agend|program)|agendad|scheduled|cita/ },
  { key: 'demo_hecha', label: 'Demo hecha', re: /demo.?(envi|hech|realiz|done)|propuesta|proposal/ },
  { key: 'negociacion', label: 'Negociación', re: /negoci/ },
  { key: 'venta', label: 'Venta', re: /ganad|won|cerrad|venta|vendid|pagad|cobrad|pago/ },
  { key: 'postventa', label: 'Cliente / postventa', re: /post|produc|entreg/ },
]
/**
 * El nombre que el perfil da a la etapa «contactado» en sus pipelines (en
 * web-seller es «Llamado», porque sus comerciales solo llaman). La CLAVE sigue
 * siendo 'contactado': la usan los triggers y faseDe; solo cambia lo que se lee.
 */
export function nombreContactado(pipelines) {
  for (const p of pipelines || []) {
    const s = (Array.isArray(p?.stages) ? p.stages : []).find(x => x?.key === 'contactado' && x.label)
    if (s) return String(s.label)
  }
  return 'Contactado'
}

/** Cambia «Contactado(s)» por el nombre del perfil en una etiqueta. */
export function conNombreContactado(label, nombre) {
  if (!nombre || nombre === 'Contactado') return label
  const plural = /[aeiou]$/i.test(nombre) ? nombre + 's' : nombre
  if (label === 'Contactados') return plural
  if (label === 'Contactado') return nombre
  return label
}

export const PERDIDO = { key: 'perdido', label: 'Perdido', re: /descart|perdid|lost|no.?interes/ }
const FASE_POST = FASES.find(f => f.key === 'postventa')
const ORDEN = Object.fromEntries(FASES.map((f, i) => [f.key, i]))

/**
 * La fase de un movimiento. El servidor (api/comercial.js) ya la calcula con
 * lo que SIGNIFICA cada etapa en su pipeline (src/helm/crm/fases.js): eso
 * acierta con claves genéricas como «nueva_etapa_11» = INTERESADOS. Solo si no
 * viene (datos viejos, o una etapa que ya no existe) se adivina por la clave.
 */
export const faseMov = (m) => (m && m.fase !== undefined ? m.fase : faseDe(m?.a))

/** La fase común de una clave de etapa (o null si no se reconoce). */
export function faseDe(stage) {
  const k = String(stage || '').toLowerCase()
  if (!k) return null
  if (PERDIDO.re.test(k)) return 'perdido'
  // Postventa antes que venta: «postventa» lleva «venta» dentro.
  if (FASE_POST.re.test(k)) return 'postventa'
  for (const f of FASES) if (f.re.test(k)) return f.key
  return null
}

export const TIPOS_ACTIVIDAD = [
  { key: 'call', label: 'Llamada', plural: 'Llamadas' },
  { key: 'note', label: 'Nota', plural: 'Notas' },
  { key: 'whatsapp', label: 'WhatsApp', plural: 'WhatsApp' },
  { key: 'email', label: 'Email', plural: 'Emails' },
  { key: 'meeting', label: 'Reunión', plural: 'Reuniones' },
  { key: 'task', label: 'Tarea', plural: 'Tareas' },
]
export const tipoLabel = (k) => TIPOS_ACTIVIDAD.find(t => t.key === k)?.label || k || '—'

/** Días entre dos fechas (incluidas), y cuántos de lunes a viernes. */
export function diasDelRango(desde, hasta) {
  const dias = []
  const d = new Date(`${desde}T12:00:00Z`)
  const fin = new Date(`${hasta}T12:00:00Z`)
  while (d <= fin && dias.length < 1000) {
    dias.push(d.toISOString().slice(0, 10))
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return dias
}
export const esLaborable = (iso) => {
  const w = new Date(`${iso}T12:00:00Z`).getUTCDay()
  return w !== 0 && w !== 6
}

const SIN = '__sin__' // comercial sin identificar (pipeline sin dueño)

/**
 * Aplica los filtros a los datos del endpoint.
 * filtros: { persona, pipeline, tipo, fase, dia }
 *   persona  → id de helm_team, '__sin__' o '' (todos)
 *   pipeline → id o ''
 *   tipo     → '' | 'etapa' | clave de actividad (call, note…)
 *   fase     → '' | clave de FASES/perdido (solo movimientos)
 *   dia      → '' | AAAA-MM-DD
 */
export function filtrar(datos, filtros = {}) {
  const { persona = '', pipeline = '', tipo = '', fase = '', dia = '' } = filtros
  const okPersona = (r) => !persona || (persona === SIN ? !r.person_id : r.person_id === persona)
  const okPipe = (r) => !pipeline || r.pipeline_id === pipeline
  const okDia = (r) => !dia || r.dia === dia
  const movimientos = (datos?.movimientos || []).filter(m =>
    okPersona(m) && okPipe(m) && okDia(m)
    && (!tipo || tipo === 'etapa')
    && (!fase || faseMov(m) === fase))
  const actividades = (datos?.actividades || []).filter(a =>
    okPersona(a) && okPipe(a) && okDia(a)
    && (!tipo || tipo === a.type) && !fase)
  const partes = (datos?.partes || []).filter(p => okPersona(p) && okDia(p) && !pipeline && !fase && (!tipo || tipo === 'call'))
  const ventas = (datos?.ventas || []).filter(v => okPersona(v) && okDia(v) && !pipeline && (!tipo || tipo === 'etapa') && (!fase || fase === 'venta'))
  return { movimientos, actividades, partes, ventas }
}

function acumulador() {
  return {
    contactos: new Set(),      // contactos distintos trabajados (movidos o con actividad)
    leads: new Set(),          // leads que le entraron (alta en «entrada»)
    fases: Object.fromEntries([...FASES.map(f => [f.key, new Set()]), ['perdido', new Set()]]),
    movimientos: 0,
    llamadasCrm: 0, llamadasParte: 0,
    actividades: Object.fromEntries(TIPOS_ACTIVIDAD.map(t => [t.key, 0])),
    minutos: 0,
    ventasTabla: 0, facturado: 0, cobrado: 0, importeCrm: 0,
    dias: new Set(),           // días con algo de actividad
    ultimo: null,
    alcanzado: new Map(),      // contacto → fase más alta alcanzada en el rango
  }
}

function sumar(acc, { movimientos, actividades, partes, ventas }) {
  for (const m of movimientos) {
    const f = faseMov(m)
    acc.movimientos += 1
    if (m.dia) acc.dias.add(m.dia)
    if (!acc.ultimo || m.at > acc.ultimo) acc.ultimo = m.at
    if (f === 'entrada' && !m.de) { if (m.contact_id) acc.leads.add(m.contact_id); continue }
    if (m.contact_id) acc.contactos.add(m.contact_id)
    if (f && acc.fases[f]) acc.fases[f].add(m.contact_id || m.id)
    if (f === 'venta') acc.importeCrm += Number(m.amount) || 0
    if (f && f !== 'perdido' && ORDEN[f] != null && m.contact_id) {
      const prev = acc.alcanzado.get(m.contact_id)
      if (prev == null || ORDEN[f] > prev) acc.alcanzado.set(m.contact_id, ORDEN[f])
    }
  }
  for (const a of actividades) {
    if (a.contact_id) acc.contactos.add(a.contact_id)
    if (acc.actividades[a.type] != null) acc.actividades[a.type] += 1
    if (a.type === 'call') acc.llamadasCrm += 1
    acc.minutos += Number(a.duration) || 0
    if (a.dia) acc.dias.add(a.dia)
    if (!acc.ultimo || a.at > acc.ultimo) acc.ultimo = a.at
  }
  for (const p of partes) {
    acc.llamadasParte += Number(p.calls_made) || 0
    if (Number(p.calls_made) && p.dia) acc.dias.add(p.dia)
  }
  for (const v of ventas) {
    acc.ventasTabla += 1
    acc.facturado += Number(v.revenue) || 0
    acc.cobrado += Number(v.cash_collected) || 0
  }
}

const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null)

function cerrar(acc, laborables) {
  const n = (k) => acc.fases[k].size
  // Una venta es un contacto que llegó a venta o directamente a postventa.
  const vendidos = new Set([...acc.fases.venta, ...acc.fases.postventa])
  const ventas = Math.max(vendidos.size, acc.ventasTabla)
  // Contactos que llegaron AL MENOS a cada fase (si saltó etapas, cuentan las de
  // en medio). Es la base de la conversión entre etapas.
  const alMenos = FASES.map((f, i) => [...acc.alcanzado.values()].filter(v => v >= i).length)
  const embudo = FASES.slice(1).map((f, j) => {
    const i = j + 1
    return { key: f.key, label: f.label, n: alMenos[i], conv: i > 1 ? pct(alMenos[i], alMenos[i - 1]) : null }
  })
  const llamadas = acc.llamadasCrm + acc.llamadasParte
  const contactos = acc.contactos.size
  return {
    contactos,
    contactosDia: laborables ? Math.round((contactos / laborables) * 10) / 10 : contactos,
    leads: acc.leads.size,
    primerContacto: n('primer_contacto'),
    contactados: n('contactado'),
    interesados: n('interesado'),
    demosAgendadas: n('demo_agendada'),
    demosHechas: n('demo_hecha'),
    negociacion: n('negociacion'),
    ventas,
    perdidos: n('perdido'),
    movimientos: acc.movimientos,
    llamadas, llamadasCrm: acc.llamadasCrm, llamadasParte: acc.llamadasParte,
    notas: acc.actividades.note,
    whatsapp: acc.actividades.whatsapp,
    emails: acc.actividades.email,
    reuniones: acc.actividades.meeting,
    actividades: Object.values(acc.actividades).reduce((s, x) => s + x, 0),
    minutos: acc.minutos,
    // Lo registrado en Ventas y el importe del lead al moverlo a venta se
    // solapan: se toma el mayor de los dos, no la suma.
    facturado: Math.max(acc.facturado, acc.importeCrm),
    cobrado: acc.cobrado,
    diasActivos: acc.dias.size,
    ultimo: acc.ultimo,
    embudo,
    conv: {
      contactoInteres: pct(n('interesado'), contactos),
      interesDemo: pct(n('demo_agendada'), n('interesado')),
      demoVenta: pct(ventas, Math.max(n('demo_hecha'), n('demo_agendada'))),
      contactoVenta: pct(ventas, contactos),
      perdida: pct(n('perdido'), contactos),
    },
  }
}

/** Los comerciales que aparecen: los del equipo con pipeline o con actividad. */
export function comerciales(datos) {
  const conDatos = new Set()
  for (const k of ['movimientos', 'actividades', 'partes', 'ventas']) {
    for (const r of datos?.[k] || []) conDatos.add(r.person_id || SIN)
  }
  for (const p of datos?.pipelines || []) if (p.dueno?.id) conDatos.add(p.dueno.id)
  const lista = (datos?.equipo || [])
    .filter(p => conDatos.has(p.id) || (p.active && ['call_caller', 'closer', 'setter', 'cdm'].includes(p.role)))
    .map(p => ({ id: p.id, name: p.name, role: p.role, active: p.active }))
  if (conDatos.has(SIN)) lista.push({ id: SIN, name: 'Sin comercial', role: '', active: true })
  return lista
}

/** Una fila de métricas por comercial (y el total del equipo). */
export function porComercial(datos, filtros = {}) {
  const dias = diasDelRango(datos.desde, datos.hasta)
  const laborables = (filtros.dia ? [filtros.dia] : dias).filter(esLaborable).length || 1
  const filas = comerciales(datos)
    .filter(c => !filtros.persona || c.id === filtros.persona)
    .map(c => {
      const acc = acumulador()
      sumar(acc, filtrar(datos, { ...filtros, persona: c.id }))
      return { ...c, ...cerrar(acc, laborables) }
    })
  const accT = acumulador()
  sumar(accT, filtrar(datos, filtros))
  return { filas, total: cerrar(accT, laborables), laborables }
}

/** Las métricas día a día (del rango, o de un comercial si hay filtro). */
export function porDia(datos, filtros = {}) {
  const dias = diasDelRango(datos.desde, datos.hasta)
  const f = filtrar(datos, { ...filtros, dia: '' })
  const grupos = new Map(dias.map(d => [d, { movimientos: [], actividades: [], partes: [], ventas: [] }]))
  for (const k of ['movimientos', 'actividades', 'partes', 'ventas']) {
    for (const r of f[k]) grupos.get(r.dia)?.[k].push(r)
  }
  return dias.map(d => {
    const acc = acumulador()
    sumar(acc, grupos.get(d))
    return { dia: d, laborable: esLaborable(d), ...cerrar(acc, 1) }
  }).reverse()
}

/** Contactos trabajados por comercial y día: el mapa de calor del equipo. */
export function calorEquipo(datos, filtros = {}) {
  const dias = diasDelRango(datos.desde, datos.hasta)
  const f = filtrar(datos, { ...filtros, dia: '' })
  const celdas = new Map()
  const toca = (pid, dia, cid) => {
    const k = `${pid || SIN}|${dia}`
    if (!celdas.has(k)) celdas.set(k, new Set())
    if (cid) celdas.get(k).add(cid)
  }
  for (const m of f.movimientos) if (!(faseMov(m) === 'entrada' && !m.de)) toca(m.person_id, m.dia, m.contact_id)
  for (const a of f.actividades) toca(a.person_id, a.dia, a.contact_id)
  const filas = comerciales(datos).filter(c => !filtros.persona || c.id === filtros.persona).map(c => ({
    ...c, dias: dias.map(d => celdas.get(`${c.id}|${d}`)?.size || 0),
  }))
  const max = Math.max(1, ...filas.flatMap(r => r.dias))
  return { dias, filas, max }
}

/** Cada movimiento y cada actividad, en una sola lista, lo último primero. */
export function detalle(datos, filtros = {}) {
  const f = filtrar(datos, filtros)
  const filas = [
    ...f.movimientos.map(m => ({
      id: 'm' + m.id, at: m.at, dia: m.dia, person_id: m.person_id, person_name: m.person_name,
      contact_id: m.contact_id, contact_name: m.contact_name, pipeline_id: m.pipeline_id,
      clase: 'etapa', de: m.de, a: m.a, fase: faseMov(m), amount: m.amount, origen: m.origen, atribuida: m.atribuida,
    })),
    ...f.actividades.map(a => ({
      id: 'a' + a.id, at: a.at, dia: a.dia, person_id: a.person_id, person_name: a.person_name,
      contact_id: a.contact_id, contact_name: a.contact_name, pipeline_id: a.pipeline_id,
      clase: 'actividad', type: a.type, texto: [a.title, a.description].filter(Boolean).join(' · '),
      outcome: a.outcome, duration: a.duration, atribuida: a.atribuida,
    })),
    ...f.ventas.map(v => ({
      id: 'v' + v.id, at: `${v.date}T12:00:00.000Z`, dia: v.dia, person_id: v.person_id, person_name: v.person_name,
      contact_id: v.contact_id, contact_name: v.client_name, clase: 'venta',
      texto: v.product || '', amount: Number(v.revenue) || 0, cobrado: Number(v.cash_collected) || 0,
    })),
  ]
  return filas.sort((x, y) => String(y.at).localeCompare(String(x.at)))
}

/** La foto de ahora: cuántos leads hay en cada fase (de un pipeline o de todos). */
export function embudoActual(datos, { pipeline = '', persona = '' } = {}) {
  const cuenta = Object.fromEntries([...FASES.map(f => [f.key, 0]), ['perdido', 0], ['otra', 0]])
  for (const p of datos?.pipelines || []) {
    if (pipeline && p.id !== pipeline) continue
    if (persona && (persona === SIN ? p.dueno?.id : p.dueno?.id !== persona)) continue
    // Si el servidor ya trae el embudo por FASE (con el significado de cada
    // etapa), se usa ese; si no, se adivina por la clave.
    const porFase = datos?.embudoFases?.[p.id]
    if (porFase) {
      for (const [fase, n] of Object.entries(porFase)) cuenta[cuenta[fase] != null ? fase : 'otra'] += n
      continue
    }
    for (const [stage, n] of Object.entries(datos?.embudo?.[p.id] || {})) {
      cuenta[faseDe(stage) || 'otra'] += n
    }
  }
  return cuenta
}

export { SIN }
