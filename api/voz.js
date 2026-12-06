// HELM — herramientas para el agente de voz (Alex habla con HELM por teléfono).
//
// Las llama el agente de voz (ElevenLabs Agents, «herramientas de servidor») durante
// la llamada. Respuestas cortas y en frases, pensadas para leerse en voz alta.
//
//   POST /api/voz?action=resumen                                   → leads de hoy y cómo va la Fábrica
//   POST /api/voz?action=leads          { perfil?, dias? }         → los leads de hoy (o de los últimos N días)
//   POST /api/voz?action=fabrica        { estado?, buscar? }       → tareas de la Fábrica
//   POST /api/voz?action=fabrica_mover  { tarea, estado, nota? }   → cambia de etapa una tarea (con nota fechada)
//   POST /api/voz?action=fabrica_anotar { tarea, nota }            → añade una nota fechada
//   POST /api/voz?action=fabrica_crear  { titulo, detalle?, agente?, estado?, perfil? } → tarea nueva
//   POST /api/voz?action=encargo        { instruccion }            → algo que HACER: lo hace una sesión de Claude en el minipc
//   POST /api/voz?action=encargos                                  → cómo van los últimos encargos
//
// Ámbito: los perfiles de la agencia de Silvestre AI (como los avisos de WhatsApp).
// Autenticación: cabecera «x-voz-secreto» = VOZ_SECRETO de .env.server (sin él no responde: 503)
// y, si hay VOZ_PIN, el campo «pin» que Alex dice al empezar la llamada (5 fallos → 1 h cerrado). Para revocar: cambiar VOZ_SECRETO y reiniciar helm-api.
// Las escrituras no se confirman aquí: el agente tiene orden de leerle a Alex lo que va a
// hacer y esperar su «sí» antes de llamar (ver ~/helm-ops/voz/agente.json).
import { timingSafeEqual, createHash } from 'node:crypto'
import { supabase } from './lib/supabase.js'
import { rateLimit, getClientIp } from './_lib/auth.js'
import { AGENTES, ESTADOS } from './fabrica.js'

const TZ = 'Europe/Madrid'
const PERFIL_CASA = () => (process.env.WA_PERFIL_SLUG || 'silvestre').trim()
const NOMBRE_ESTADO = { backlog: 'Por hacer', curso: 'En curso', revision: 'En revisión', bloqueada: 'Bloqueada', hecho: 'Hecho' }
const PLURAL_ESTADO = { backlog: 'por hacer', curso: 'en curso', revision: 'en revisión', bloqueada: 'bloqueadas', hecho: 'hechas' }

// ── utilidades ──────────────────────────────────────────────────────────────
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim()
const VACIAS = new Set(['de', 'la', 'el', 'los', 'las', 'y', 'a', 'en', 'del', 'que', 'un', 'una', 'para', 'con', 'por', 'lo', 'al', 'tarea'])
const palabras = (s) => norm(s).split(' ').filter(p => p.length > 1 && !VACIAS.has(p))

function igualSeguro(a, b) {
  const ha = createHash('sha256').update(String(a)).digest()
  const hb = createHash('sha256').update(String(b)).digest()
  return timingSafeEqual(ha, hb)
}

/** Fecha AAAA-MM-DD en Madrid. */
const fechaMadrid = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d)
/** Instante UTC en que empieza (en Madrid) el día de hace `atras` días. */
function inicioDia(atras = 0) {
  const ahora = new Date()
  const [y, m, d] = fechaMadrid(ahora).split('-').map(Number)
  const guess = new Date(Date.UTC(y, m - 1, d - atras, 0, 0, 0))
  // desfase de Madrid respecto a UTC en ese momento
  const partes = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(guess).map(p => [p.type, p.value]))
  const comoMadrid = Date.UTC(+partes.year, +partes.month - 1, +partes.day, +partes.hour, +partes.minute)
  return new Date(guess.getTime() - (comoMadrid - guess.getTime()))
}
/** «hoy», «ayer» o «el 27 de noviembre». */
function diaDicho(iso) {
  const f = fechaMadrid(new Date(iso))
  if (f === fechaMadrid()) return 'hoy'
  if (f === fechaMadrid(new Date(Date.now() - 864e5))) return 'ayer'
  return 'el ' + new Intl.DateTimeFormat('es-ES', { timeZone: TZ, day: 'numeric', month: 'long' }).format(new Date(iso))
}
const hora = (iso) => new Intl.DateTimeFormat('es-ES', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

function error(msg, code = 400) { const e = new Error(msg); e.statusCode = code; return e }

// ── ámbito: perfiles de la agencia de Silvestre AI ─────────────────────────
async function perfiles() {
  const { data: casa, error: e1 } = await supabase.from('clients').select('id, slug, name, agencia_id').eq('slug', PERFIL_CASA()).maybeSingle()
  if (e1) throw e1
  if (!casa) throw error('No encuentro el perfil de Silvestre AI', 500)
  let lista = [casa]
  if (casa.agencia_id) {
    const { data, error: e2 } = await supabase.from('clients').select('id, slug, name, agencia_id, active').eq('agencia_id', casa.agencia_id)
    if (e2) throw e2
    lista = [casa, ...(data || []).filter(c => c.id !== casa.id && c.active !== false)]
  }
  return { casa, lista, porId: new Map(lista.map(c => [c.id, c])) }
}

function buscaPerfil(lista, texto) {
  if (!texto) return null
  const t = norm(texto)
  return lista.find(c => norm(c.slug) === t || norm(c.name) === t)
    || lista.find(c => norm(c.name).includes(t) || norm(c.slug).includes(t) || t.includes(norm(c.name)))
    || null
}

const nombrePerfil = (c) => c?.name || c?.slug || 'sin perfil'

// ── leads ──────────────────────────────────────────────────────────────────
async function leadsDesde(ids, desde) {
  const { data, error: e } = await supabase.from('crm_contacts')
    .select('id, client_id, name, email, phone, company, source, utm_source, created_at')
    .in('client_id', ids).gte('created_at', desde.toISOString())
    .order('created_at', { ascending: false }).limit(200)
  if (e) throw e
  return data || []
}

async function accionLeads(body) {
  const { lista, porId } = await perfiles()
  const dias = Math.min(Math.max(parseInt(body.dias, 10) || 1, 1), 31)
  let ambito = lista
  if (body.perfil) {
    const p = buscaPerfil(lista, body.perfil)
    if (!p) return { texto: `No encuentro el perfil «${body.perfil}». Los perfiles son: ${lista.map(nombrePerfil).join(', ')}.` }
    ambito = [p]
  }
  const leads = await leadsDesde(ambito.map(c => c.id), inicioDia(dias - 1))
  const cuando = dias === 1 ? 'hoy' : `en los últimos ${dias} días`
  if (!leads.length) return { texto: `No ha entrado ningún lead ${cuando}${ambito.length === 1 ? ` en ${nombrePerfil(ambito[0])}` : ''}.`, leads: [] }
  const filas = leads.slice(0, 15).map(l => ({
    perfil: nombrePerfil(porId.get(l.client_id)),
    nombre: l.name || l.email || l.phone || 'sin nombre',
    origen: l.source || l.utm_source || null,
    hora: dias === 1 ? hora(l.created_at) : diaDicho(l.created_at),
  }))
  const frases = filas.map(f => `${f.nombre}, de ${f.perfil}${f.origen ? `, por ${f.origen}` : ''}, ${dias === 1 ? 'a las ' : ''}${f.hora}`)
  return {
    texto: `${leads.length === 1 ? 'Ha entrado un lead' : `Han entrado ${leads.length} leads`} ${cuando}. ${frases.join('. ')}${leads.length > 15 ? '. Y hay más.' : '.'}`,
    leads: filas,
  }
}

// ── Fábrica ────────────────────────────────────────────────────────────────
async function tareas(ids, { estados } = {}) {
  let q = supabase.from('fabrica_tareas').select('id, client_id, agente, estado, titulo, detalle, fase, notas, updated_at').in('client_id', ids)
  if (estados) q = q.in('estado', estados)
  const { data, error: e } = await q.order('updated_at', { ascending: false }).limit(500)
  if (e) throw e
  return data || []
}

/** Encuentra una tarea por su título dicho en voz alta (o el principio de su id). */
function eligeTarea(lista, texto) {
  const t = String(texto || '').trim()
  if (!t) return { error: 'Dime qué tarea.' }
  const porId = lista.filter(x => x.id.startsWith(t.toLowerCase()))
  if (porId.length === 1) return { tarea: porId[0] }
  const buscadas = palabras(t)
  if (!buscadas.length) return { error: 'No he entendido qué tarea.' }
  const puntuadas = lista.map(x => {
    const enTitulo = new Set(palabras(`${x.titulo} ${x.fase || ''}`))
    const aciertos = buscadas.filter(p => enTitulo.has(p) || [...enTitulo].some(q => q.startsWith(p) || p.startsWith(q))).length
    return { x, nota: aciertos / buscadas.length + (x.estado === 'hecho' ? -0.05 : 0) }
  }).filter(p => p.nota >= 0.5).sort((a, b) => b.nota - a.nota)
  if (!puntuadas.length) return { error: `No encuentro ninguna tarea que se parezca a «${t}».` }
  if (puntuadas.length > 1 && puntuadas[0].nota - puntuadas[1].nota < 0.15) {
    return { dudas: puntuadas.slice(0, 4).map(p => p.x) }
  }
  return { tarea: puntuadas[0].x }
}

const describe = (x) => `«${x.titulo}», ${NOMBRE_ESTADO[x.estado] || x.estado}`

async function accionFabrica(body) {
  const { lista } = await perfiles()
  const estado = body.estado && ESTADOS.includes(body.estado) ? body.estado : null
  const todas = await tareas(lista.map(c => c.id), { estados: estado ? [estado] : ['curso', 'revision', 'bloqueada', 'backlog'] })
  let elegidas = todas
  if (body.buscar) {
    const b = palabras(body.buscar)
    elegidas = todas.filter(x => { const w = palabras(`${x.titulo} ${x.fase || ''}`); return b.every(p => w.some(q => q.startsWith(p))) })
  }
  const cuenta = (e) => elegidas.filter(x => x.estado === e).length
  if (!elegidas.length) return { texto: 'No hay tareas que cumplan eso.', tareas: [] }
  const orden = ['bloqueada', 'revision', 'curso', 'backlog']
  const top = [...elegidas].sort((a, b) => orden.indexOf(a.estado) - orden.indexOf(b.estado)).slice(0, 10)
  const resumen = estado ? `${elegidas.length} en ${NOMBRE_ESTADO[estado]}` :
    orden.filter(cuenta).map(e => `${cuenta(e)} ${PLURAL_ESTADO[e]}`).join(', ')
  return {
    texto: `Hay ${resumen}. ${top.map(describe).join('. ')}${elegidas.length > 10 ? '. Y algunas más.' : '.'}`,
    tareas: top.map(x => ({ id: x.id.slice(0, 8), titulo: x.titulo, estado: x.estado, agente: x.agente })),
  }
}

async function cargaParaEscribir(body) {
  const { lista } = await perfiles()
  const todas = await tareas(lista.map(c => c.id))
  const r = eligeTarea(todas, body.tarea)
  if (r.error) return { respuesta: { texto: r.error } }
  if (r.dudas) return { respuesta: { texto: `Hay varias parecidas: ${r.dudas.map(describe).join('; ')}. ¿Cuál de ellas?`, dudas: r.dudas.map(x => ({ id: x.id.slice(0, 8), titulo: x.titulo })) } }
  return { tarea: r.tarea }
}

const notaVoz = (texto) => ({ fecha: fechaMadrid(), texto: `${hora(new Date().toISOString())} (por teléfono): ${String(texto).slice(0, 1500)}` })

async function accionMover(body) {
  if (!ESTADOS.includes(body.estado)) throw error(`Estado no válido. Usa uno de: ${ESTADOS.join(', ')}`)
  const { tarea, respuesta } = await cargaParaEscribir(body)
  if (respuesta) return respuesta
  if (tarea.estado === body.estado && !body.nota) return { texto: `${describe(tarea)}: ya estaba ahí.` }
  const notas = Array.isArray(tarea.notas) ? tarea.notas : []
  const nota = notaVoz(body.nota || `pasa de ${NOMBRE_ESTADO[tarea.estado]} a ${NOMBRE_ESTADO[body.estado]}`)
  const { error: e } = await supabase.from('fabrica_tareas').update({ estado: body.estado, notas: [...notas, nota], updated_at: new Date().toISOString() }).eq('id', tarea.id)
  if (e) throw e
  return { texto: `Hecho: «${tarea.titulo}» pasa a ${NOMBRE_ESTADO[body.estado]}.`, id: tarea.id.slice(0, 8) }
}

async function accionAnotar(body) {
  if (!String(body.nota || '').trim()) throw error('Falta la nota')
  const { tarea, respuesta } = await cargaParaEscribir(body)
  if (respuesta) return respuesta
  const notas = Array.isArray(tarea.notas) ? tarea.notas : []
  const { error: e } = await supabase.from('fabrica_tareas').update({ notas: [...notas, notaVoz(body.nota)], updated_at: new Date().toISOString() }).eq('id', tarea.id)
  if (e) throw e
  return { texto: `Apuntado en «${tarea.titulo}».`, id: tarea.id.slice(0, 8) }
}

async function accionCrear(body) {
  const titulo = String(body.titulo || '').trim().slice(0, 200)
  if (titulo.length < 3) throw error('Falta el título')
  const { casa, lista } = await perfiles()
  const perfil = body.perfil ? buscaPerfil(lista, body.perfil) : casa
  if (!perfil) return { texto: `No encuentro el perfil «${body.perfil}».` }
  const agente = AGENTES.find(a => norm(a) === norm(body.agente)) || AGENTES.find(a => body.agente && norm(a).includes(norm(body.agente))) || 'Operaciones y entrega'
  const estado = ESTADOS.includes(body.estado) ? body.estado : 'backlog'
  const fila = {
    client_id: casa.id, agente, estado, titulo,
    detalle: String(body.detalle || '').slice(0, 4000) || null,
    fase: perfil.id === casa.id ? 'Silvestre AI' : nombrePerfil(perfil),
    notas: [notaVoz(`creada por teléfono${body.detalle ? `: ${body.detalle}` : ''}`)],
  }
  const { data, error: e } = await supabase.from('fabrica_tareas').insert(fila).select('id').single()
  if (e) throw e
  return { texto: `Creada «${titulo}» en ${NOMBRE_ESTADO[estado]}, carril ${agente}.`, id: data.id.slice(0, 8) }
}

// ── encargos: lo que Alex pide HACER (lo ejecuta una sesión de Claude en el minipc) ──
// Tabla helm_voz_encargos; el minipc la mira cada minuto (~/helm-ops/voz/encargos.mjs),
// lanza la sesión y, al acabar, guarda el resultado y avisa a Alex por Telegram.
async function accionEncargo(body) {
  const instruccion = String(body.instruccion || '').trim()
  if (instruccion.length < 8) throw error('Falta la instrucción (qué quieres que se haga, con detalle).')
  const { data: abiertos } = await supabase.from('helm_voz_encargos').select('id').in('estado', ['pendiente', 'en_marcha'])
  if ((abiertos || []).length >= 5) return { texto: 'Ya hay cinco encargos sin acabar. Espera a que termine alguno antes de pedir más.' }
  const { data, error: e } = await supabase.from('helm_voz_encargos').insert({ instruccion: instruccion.slice(0, 4000) }).select('id').single()
  if (e) throw e
  return { texto: 'Encargo apuntado. Una sesión de Claude se pone con él en un minuto y, cuando acabe, te escribo por Telegram con el resultado.', id: data.id.slice(0, 8) }
}

async function accionEncargos() {
  const { data, error: e } = await supabase.from('helm_voz_encargos').select('id, instruccion, estado, resultado, created_at, updated_at')
    .order('created_at', { ascending: false }).limit(5)
  if (e) throw e
  if (!data?.length) return { texto: 'No hay encargos todavía.', encargos: [] }
  const NOM = { pendiente: 'esperando a empezar', en_marcha: 'en marcha', hecho: 'hecho', fallido: 'no se pudo hacer' }
  const frases = data.map(x => {
    const que = x.instruccion.length > 90 ? x.instruccion.slice(0, 87).replace(/\s+\S*$/, '') + '…' : x.instruccion
    const res = x.resultado ? ` Resultado: ${x.resultado.length > 300 ? x.resultado.slice(0, 297) + '…' : x.resultado}` : ''
    return `«${que}», ${diaDicho(x.created_at)}: ${NOM[x.estado] || x.estado}.${res}`
  })
  return { texto: frases.join(' '), encargos: data.map(x => ({ id: x.id.slice(0, 8), estado: x.estado })) }
}

// ── resumen del día ────────────────────────────────────────────────────────
async function accionResumen() {
  const { lista, porId } = await perfiles()
  const ids = lista.map(c => c.id)
  const [leads, abiertas] = await Promise.all([leadsDesde(ids, inicioDia(0)), tareas(ids, { estados: ['curso', 'revision', 'bloqueada'] })])
  const porPerfil = {}
  for (const l of leads) { const n = nombrePerfil(porId.get(l.client_id)); porPerfil[n] = (porPerfil[n] || 0) + 1 }
  const partes = []
  partes.push(leads.length ? `Hoy han entrado ${leads.length} leads: ${Object.entries(porPerfil).map(([n, k]) => `${k} de ${n}`).join(', ')}.` : 'Hoy no ha entrado ningún lead todavía.')
  const de = (e) => abiertas.filter(x => x.estado === e)
  partes.push(`En la Fábrica hay ${de('curso').length} tareas en curso, ${de('revision').length} en revisión y ${de('bloqueada').length} bloqueadas.`)
  if (de('bloqueada').length) partes.push(`Bloqueadas: ${de('bloqueada').slice(0, 4).map(x => `«${x.titulo}»`).join(', ')}.`)
  if (de('revision').length) partes.push(`Esperando tu revisión: ${de('revision').slice(0, 4).map(x => `«${x.titulo}»`).join(', ')}.`)
  const hoy = fechaMadrid()
  const movidasHoy = abiertas.filter(x => fechaMadrid(new Date(x.updated_at)) === hoy).length
  if (movidasHoy) partes.push(`Hoy se han movido ${movidasHoy} de ellas.`)
  return { texto: partes.join(' '), leads_hoy: leads.length, curso: de('curso').length, revision: de('revision').length, bloqueadas: de('bloqueada').length }
}

// Fallos de PIN (global: el agente llama siempre desde los servidores de ElevenLabs).
const PIN = globalThis.__helmVozPin ||= { fallos: 0, desde: 0, hasta: 0 }

const ACCIONES = {
  resumen: accionResumen, leads: accionLeads, fabrica: accionFabrica,
  fabrica_mover: accionMover, fabrica_anotar: accionAnotar, fabrica_crear: accionCrear,
  encargo: accionEncargo, encargos: accionEncargos,
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const secreto = process.env.VOZ_SECRETO
  if (!secreto) return res.status(503).json({ error: 'Voz apagada (falta VOZ_SECRETO)' })
  if (!rateLimit({ key: `voz:${getClientIp(req) || 'x'}`, max: 120, windowMs: 60_000 }).ok) return res.status(429).json({ error: 'Demasiadas llamadas' })
  const dado = req.headers['x-voz-secreto'] || ''
  if (!dado || !igualSeguro(dado, secreto)) return res.status(401).json({ error: 'No autorizado' })
  if (req.method !== 'POST' && req.method !== 'GET') return res.status(405).json({ error: 'Usa POST' })
  const fn = ACCIONES[req.query?.action]
  if (!fn) return res.status(404).json({ error: `Acción desconocida. Hay: ${Object.keys(ACCIONES).join(', ')}` })
  const body = req.body && typeof req.body === 'object' ? req.body : { ...(req.query || {}) }
  // PIN de Alex (VOZ_PIN): el número de teléfono lo puede marcar cualquiera, así que cada
  // herramienta exige el PIN que Alex dice al empezar la llamada. 5 fallos → 1 hora cerrado.
  const pin = process.env.VOZ_PIN
  if (pin) {
    const ahora = Date.now()
    if (PIN.hasta > ahora) return res.status(403).json({ ok: false, texto: 'HELM no atiende por teléfono durante un rato por demasiados PIN incorrectos.' })
    const ok = /^\d{4,8}$/.test(String(body.pin || '')) && igualSeguro(String(body.pin), pin)
    if (!ok) {
      PIN.fallos = PIN.desde > ahora - 3_600_000 ? PIN.fallos + 1 : 1
      if (PIN.fallos === 1) PIN.desde = ahora
      if (PIN.fallos >= 5) { PIN.hasta = ahora + 3_600_000; PIN.fallos = 0 }
      console.warn(`[voz] PIN incorrecto (${req.query?.action})`)
      return res.status(403).json({ ok: false, texto: PIN.hasta > ahora ? 'Demasiados PIN incorrectos: HELM no atiende por teléfono durante una hora.' : 'El PIN no es correcto. Pídeselo otra vez.' })
    }
    PIN.fallos = 0
  }
  try {
    const r = await fn(body)
    console.log(`[voz] ${req.query.action} ok`)
    return res.status(200).json({ ok: true, ...r })
  } catch (e) {
    console.error(`[voz] ${req.query.action}:`, e?.message || e)
    return res.status(e.statusCode || 500).json({ ok: false, texto: e.statusCode ? e.message : 'Ha fallado HELM al hacer eso.', error: e?.message || String(e) })
  }
}
