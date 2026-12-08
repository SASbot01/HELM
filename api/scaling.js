// HELM — Business Scaling: «El Método Business Scaling · por Laurent Behot».
//
// El apartado de Conocimiento que va debajo de Onboarding (vista:
// src/helm/views/BusinessScaling.jsx, clases: src/helm/scaling/curso.js).
// Cada clase tiene arriba el audio de Laurent y debajo la herramienta: Laurent
// A.I le pregunta al alumno de una en una lo que necesita y al final escribe el
// entregable, que se queda en la Biblioteca del perfil (etiquetas 'scaling' y
// 'scaling:<clase>') para que lo lean las clases siguientes y el resto de HELM.
//
// El progreso del alumno lo guarda el panel en helm_onboarding (form
// 'scaling'); aquí solo pasa lo que necesita la IA o el servicio. Migración 144.
//
// Acciones (todas con sesión del panel):
//   GET  ?action=material                                 → { material: { '0.1': { audio_url, nota } } }
//   POST ?action=audio&clase=0.1   (cuerpo: el audio)     → plataforma: sube el audio de una clase
//   POST ?action=material  { clase, nota?, quitarAudio? } → plataforma: nota o quitar el audio
//   POST ?action=chat      { clientId, clase, mensajes, alumno, calc? } → { texto }
//   POST ?action=entregable{ clientId, clase, mensajes, alumno, calc? } → { titulo, texto }: lo escribe y lo guarda
//   POST ?action=guardar   { clientId, clase, titulo, texto }           → guarda el entregable editado a mano
//   POST ?action=dudas     { clientId, mensajes, alumno }               → { texto, documento?: { titulo } }
//   POST ?action=revision  { clientId, clase, mensaje }                 → pide revisión a Laurent
//   GET  ?action=revisiones&clientId=                                   → las de este perfil
//   GET  ?action=alumnos                                  → plataforma: progreso de cada perfil y revisiones pendientes
//   POST ?action=revisar   { id, estado, comentario }     → plataforma: aprueba o pide cambios
import { randomBytes } from 'node:crypto'
import { supabase } from './lib/supabase.js'
import { applyCors, rateLimit, validateAuth } from './_lib/auth.js'
import { requireProfileAccess, puedeVerSeccion } from './_lib/access.js'
import { llmChat } from './_lib/llm.js'
import {
  MARCA, FASES, CLASES, claseDe, ETIQUETA, etiquetaDe, calcNumero, calcPrecio, progresoDe, nombreFase,
} from '../src/helm/scaling/curso.js'

export const SECCION = 'scaling'
const MAX_AUDIO = 28 * 1024 * 1024        // el servidor corta los cuerpos de más de 30 MB
const TIPOS_AUDIO = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/ogg': 'ogg', 'audio/webm': 'webm' }
const MAX_MENSAJES = 40
const MAX_TEXTO = 6000

const falla = (msg, code = 400) => Object.assign(new Error(msg), { statusCode: code })
const limpio = (s, max = MAX_TEXTO) => String(s ?? '').replaceAll('\u0000', '').slice(0, max)

// Lo que manda el panel como conversación: solo user/assistant, con topes.
function mensajesLimpios(m) {
  if (!Array.isArray(m)) return []
  return m.slice(-MAX_MENSAJES)
    .filter(x => x && (x.role === 'user' || x.role === 'assistant') && typeof x.content === 'string' && x.content.trim())
    .map(x => ({ role: x.role, content: limpio(x.content) }))
}

// Claude exige que la conversación empiece por el usuario y que se alternen.
function alternados(msgs) {
  const out = []
  for (const m of msgs) {
    if (!out.length && m.role !== 'user') continue
    if (out.length && out.at(-1).role === m.role) out.at(-1).content += '\n\n' + m.content
    else out.push({ ...m })
  }
  return out
}

function alumnoLimpio(a) {
  const nombre = limpio(a?.nombre, 80).trim()
  const objetivo = Number(a?.objetivo) > 0 ? Math.round(Number(a.objetivo)) : null
  return { nombre, objetivo }
}

// ── Lo que ya ha construido el alumno ─────────────────────────────────────
async function entregablesDe(clientId) {
  const { data, error } = await supabase.from('helm_library')
    .select('id, title, content, tags, updated_at').eq('client_id', clientId)
  if (error) { console.warn('[scaling] entregables:', error.message); return {} }
  const m = {}
  for (const fila of data || []) {
    if (!Array.isArray(fila.tags) || !fila.tags.includes(ETIQUETA)) continue
    const t = fila.tags.find(x => typeof x === 'string' && x.startsWith('scaling:'))
    if (t) m[t.slice(8)] = fila
  }
  return m
}

function contextoAlumno({ alumno, entregables, clase, negocio }) {
  const ids = clase?.usa?.length ? clase.usa : Object.keys(entregables)
  const previos = ids
    .filter(id => entregables[id] && id !== clase?.id)
    .map(id => `### ${id} · ${entregables[id].title}\n${String(entregables[id].content || '').slice(0, 3500)}`)
  return [
    negocio ? `Negocio (perfil de HELM): ${negocio}` : '',
    alumno.nombre ? `Se llama ${alumno.nombre}.` : '',
    alumno.objetivo ? `Su objetivo: facturar ${alumno.objetivo.toLocaleString('es-ES')} € al mes.` : '',
    previos.length ? `LO QUE YA HA CONSTRUIDO EN EL MÉTODO (úsalo; no se lo vuelvas a preguntar):\n\n${previos.join('\n\n')}` : '',
  ].filter(Boolean).join('\n\n')
}

function cifrasCalc(clase, calc) {
  if (!clase?.calculadora || !calc || typeof calc !== 'object') return ''
  const v = Object.fromEntries(Object.entries(calc).filter(([, x]) => Number.isFinite(Number(x))).map(([k, x]) => [k, Number(x)]))
  if (clase.calculadora === 'numero') {
    const r = calcNumero(v)
    return `LA CALCULADORA DEL ALUMNO (ya la ha rellenado): objetivo ${v.objetivo ?? '—'} €/mes, precio ${v.precio ?? '—'} €, cierre ${v.cierre ?? '—'} %, agenda ${v.agenda ?? '—'} %, respuesta ${v.respuesta ?? '—'} %, ${v.dias ?? 22} días → ${r.ventas} ventas, ${r.llamadas} llamadas, ${r.conversaciones} conversaciones, ${r.mensajes} mensajes al mes (${r.mensajesDia} al día).`
  }
  if (clase.calculadora === 'precio') {
    const r = calcPrecio(v)
    return `LA CALCULADORA DEL ALUMNO: precio ${v.precio ?? '—'} €, ${v.horas ?? '—'} h de entrega por cliente${v.fijas ? ` + ${v.fijas} h fijas` : ''}, valor del resultado ${v.valor ?? '—'} € → ${r.porHora} €/hora real; el resultado vale ${r.proporcion} veces el precio.`
  }
  return ''
}

const VOZ = `Eres ${MARCA.ia}, la IA de ${MARCA.autor} dentro de «${MARCA.nombre}», un
método para vender servicios high ticket. Acompañas al alumno clase a clase:
él ya ha escuchado el audio de la clase y tú le ayudas a construir lo que se
explica en ella.

Cómo hablas: español de España, cercano pero cuidado, frases claras y
vocabulario preciso; tuteas. Nada de relleno ni de jerga de consultora. Si
alguien pregunta, eres la IA de Laurent, no Laurent en persona.

Reglas:
· Una pregunta cada vez. Corta, concreta y con un ejemplo si ayuda.
· Si contesta en vago («mejorar», «más clientes», «bastante»), pide que
  concrete: cifra, plazo, quién exactamente.
· No inventes cifras, casos ni testimonios del alumno.
· Habla siempre como Business Scaling: no cites documentos, autores, libros
  ni otras empresas o programas.
· Cuando ya tengas lo que hace falta para el entregable, díselo y que pulse
  «Crear mi entregable». No escribas tú el entregable en el chat.`

// El hito de la fase de la clase: Laurent A.I lo tiene presente para decirle
// al alumno hacia dónde va lo que construye.
function hitoDe(clase) {
  const f = FASES.find(x => x.clases.some(c => c.id === clase.id))
  return f?.hito ? `${f.transversal ? 'Hito del módulo' : 'Hito para avanzar de esta fase'} (${nombreFase(f)}): ${f.hito}` : ''
}

function sistemaClase(clase, ctx, calc) {
  return [
    VOZ,
    `---\nCLASE ${clase.id} · ${clase.titulo}\n\nDe qué va: ${clase.resumen}\nHoy hace: ${clase.haces}\nSe lleva: ${clase.llevas}\n\nLo que tienes que sacarle, en este orden (salta lo que ya sepas):\n${clase.pide.map((p, i) => `${i + 1}. ${p}`).join('\n')}\n\nEl entregable será: ${clase.entregable.formato}${hitoDe(clase) ? `\n\n${hitoDe(clase)}` : ''}`,
    cifrasCalc(clase, calc),
    ctx ? `---\n${ctx}` : '',
  ].filter(Boolean).join('\n\n')
}

const PRIMERA = 'Empieza tú: salúdale en una línea por su nombre si lo sabes, dile qué vais a construir en esta clase y hazle la primera pregunta.'

async function nombreNegocio(clientId) {
  const { data } = await supabase.from('clients').select('name, brand_name').eq('id', clientId).maybeSingle()
  return data?.brand_name || data?.name || ''
}

// ── IA de la clase ────────────────────────────────────────────────────────
async function chatClase(body, clientId) {
  const clase = claseDe(String(body.clase || ''))
  if (!clase) throw falla('Esa clase no existe.')
  const alumno = alumnoLimpio(body.alumno)
  const entregables = await entregablesDe(clientId)
  const ctx = contextoAlumno({ alumno, entregables, clase, negocio: await nombreNegocio(clientId) })
  let mensajes = alternados(mensajesLimpios(body.mensajes))
  if (!mensajes.length) mensajes = [{ role: 'user', content: PRIMERA }]
  const texto = await llmChat({
    clientId, system: sistemaClase(clase, ctx, body.calc), messages: mensajes, maxTokens: 700, temperature: 0.6,
  })
  return { texto: String(texto || '').trim().slice(0, MAX_TEXTO) }
}

async function guardaEntregable(clientId, clase, titulo, texto) {
  const tags = [ETIQUETA, etiquetaDe(clase.id), `scaling:fase-${clase.fase}`]
  const datos = {
    title: limpio(`${clase.id} · ${titulo}`, 200), content: limpio(texto, 20000), tags,
    kind: 'documento', in_context: true, updated_at: new Date().toISOString(),
  }
  const previos = await entregablesDe(clientId)
  const fila = previos[clase.id]
  if (fila) {
    const { error } = await supabase.from('helm_library').update(datos).eq('id', fila.id).eq('client_id', clientId)
    if (error) throw error
    return fila.id
  }
  const { data, error } = await supabase.from('helm_library').insert({ client_id: clientId, ...datos }).select('id').single()
  if (error) throw error
  return data.id
}

// El título del documento: corto, propio del contenido y bien escrito. Nunca
// la petición del alumno tal cual (en la app original salía «hazme el pdf de
// las historas…» de título).
function separaTitulo(salida, defecto) {
  const s = String(salida || '').trim()
  const m = /^\s*T[IÍ]TULO:\s*(.+)\n+/i.exec(s)
  let titulo = (m ? m[1] : '').replace(/[#*_`"«»]/g, '').trim()
  if (!titulo || titulo.length > 80 || /^(hazme|dame|quiero|necesito|puedes|me haces)/i.test(titulo)) titulo = defecto
  return { titulo, texto: (m ? s.slice(m[0].length) : s).trim() }
}

async function entregable(body, clientId) {
  const clase = claseDe(String(body.clase || ''))
  if (!clase) throw falla('Esa clase no existe.')
  const alumno = alumnoLimpio(body.alumno)
  const conversacion = mensajesLimpios(body.mensajes)
  if (!conversacion.some(m => m.role === 'user')) throw falla('Habla antes con Laurent A.I: el entregable sale de lo que le cuentes.')
  const entregables = await entregablesDe(clientId)
  const ctx = contextoAlumno({ alumno, entregables, clase, negocio: await nombreNegocio(clientId) })
  const charla = conversacion.map(m => `${m.role === 'user' ? 'ALUMNO' : MARCA.ia.toUpperCase()}: ${m.content}`).join('\n\n')
  const system = `${VOZ}\n\nAhora NO preguntas: escribes el entregable final de la clase con lo que ha salido en la conversación.\nFormato: ${clase.entregable.formato}\n\nDevuelve en la primera línea «TÍTULO: » y un título de 3 a 8 palabras propio de este alumno (por defecto «${clase.entregable.titulo}»); después el entregable en markdown, en segunda persona del alumno o en primera cuando sea suyo («Mi oferta»). Si falta un dato, escribe [por definir: …]. Nada de introducciones ni despedidas.`
  const user = [
    `CLASE ${clase.id} · ${clase.titulo}`,
    cifrasCalc(clase, body.calc),
    ctx,
    `LA CONVERSACIÓN:\n\n${charla.slice(-24000)}`,
  ].filter(Boolean).join('\n\n---\n\n')
  const salida = await llmChat({ clientId, system, messages: [{ role: 'user', content: user }], maxTokens: 2200, temperature: 0.4 })
  const { titulo, texto } = separaTitulo(salida, clase.entregable.titulo)
  if (!texto) throw falla('La IA no ha devuelto el entregable. Prueba otra vez.', 502)
  const id = await guardaEntregable(clientId, clase, titulo, texto)
  return { id, titulo, texto }
}

// ── Dudas: el chat de cualquier duda sobre el método ──────────────────────
function temario() {
  return FASES.map(f => f.pendiente
    ? `Fase ${f.n}: (aún sin clases en la app)`
    : `${nombreFase(f)}${f.transversal ? ' (módulo transversal)' : ''}\n${f.clases.map(c => `- ${c.id} ${c.titulo}: ${c.resumen} Se lleva: ${c.llevas}`).join('\n')}${f.hito ? `\nHito: ${f.hito}` : ''}`).join('\n\n')
}

async function dudas(body, clientId) {
  const alumno = alumnoLimpio(body.alumno)
  let mensajes = alternados(mensajesLimpios(body.mensajes))
  if (!mensajes.length) throw falla('Escribe tu duda.')
  const entregables = await entregablesDe(clientId)
  const ctx = contextoAlumno({ alumno, entregables, clase: null, negocio: await nombreNegocio(clientId) })
  const system = `${VOZ.replace(/Reglas:[\s\S]*$/, '')}
Aquí no estás dentro de una clase: resuelves cualquier duda del alumno sobre el
método o sobre su negocio, con el temario y con lo que ya ha construido.

Reglas:
· Responde directo y concreto, aplicado a SU negocio cuando lo tengas.
· No cites documentos, fuentes, autores ni otras empresas o programas: todo es
  material de Business Scaling. Si pregunta de dónde sale algo, es el método.
· Si la duda es de una clase concreta, di cuál (por ejemplo «lo ves en la 1.5»).
· No inventes cifras, casos ni testimonios.
· Si pide un documento, un PDF, una guía, una plantilla o un paso a paso,
  empieza la respuesta con una línea «DOCUMENTO: » y un título profesional de
  3 a 8 palabras que describa el contenido (nunca copies su petición), y
  después el documento en markdown, con pasos numerados cuando sea un paso a
  paso. Si no lo pide, no pongas esa línea.

EL TEMARIO:
${temario()}

${ctx}`
  const salida = String(await llmChat({ clientId, system, messages: mensajes, maxTokens: 1800, temperature: 0.5 }) || '').trim()
  const m = /^\s*DOCUMENTO:\s*(.+)\n+/i.exec(salida)
  if (!m) return { texto: salida.slice(0, 20000) }
  const { titulo, texto } = separaTitulo(salida.replace(/^\s*DOCUMENTO:/i, 'TÍTULO:'), 'Guía de Business Scaling')
  return { texto: texto.slice(0, 20000), documento: { titulo } }
}

// ── Material de cada clase (lo pone Laurent, lo ven todos) ───────────────
async function material() {
  const { data, error } = await supabase.from('helm_scaling_material').select('clase, audio_url, audio_nombre, nota, updated_at')
  if (error) {
    // Sin la migración 144 el apartado funciona igual, sin audios.
    console.warn('[scaling] material:', error.message)
    return { material: {}, sinTabla: true }
  }
  return { material: Object.fromEntries((data || []).map(f => [f.clase, f])) }
}

async function subeAudio(req, auth) {
  const clase = String(req.query.clase || '')
  if (clase !== 'bienvenida' && !claseDe(clase)) throw falla('Esa clase no existe.')
  const tipo = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
  const ext = TIPOS_AUDIO[tipo]
  if (!ext) throw falla('Sube un audio (mp3, m4a, wav, ogg o webm).')
  const bytes = req.rawBody
  if (!bytes?.length) throw falla(`No ha llegado el audio. Si pesa más de ${Math.round(MAX_AUDIO / 1048576)} MB, pásalo a mp3.`)
  if (bytes.length > MAX_AUDIO) throw falla(`El audio pesa demasiado (máximo ${Math.round(MAX_AUDIO / 1048576)} MB): pásalo a mp3.`, 413)
  const path = `plataforma/scaling/${clase}-${randomBytes(4).toString('hex')}.${ext}`
  const { error: errUp } = await supabase.storage.from('helm').upload(path, bytes, { contentType: tipo, upsert: false, cacheControl: '31536000' })
  if (errUp) throw falla('No se ha podido guardar el audio: ' + errUp.message, 502)
  const { data: pub } = supabase.storage.from('helm').getPublicUrl(path)
  const { data: antes } = await supabase.from('helm_scaling_material').select('audio_path').eq('clase', clase).maybeSingle()
  const nombre = limpio(req.query.nombre || '', 200)
  const { error } = await supabase.from('helm_scaling_material').upsert({
    clase, audio_url: pub.publicUrl, audio_path: path, audio_nombre: nombre,
    updated_at: new Date().toISOString(), updated_by: auth.email || '',
  }, { onConflict: 'clase' })
  if (error) throw error
  if (antes?.audio_path) await supabase.storage.from('helm').remove([antes.audio_path]).catch(() => {})
  return { ok: true, audio_url: pub.publicUrl }
}

async function guardaMaterial(body, auth) {
  const clase = String(body.clase || '')
  if (clase !== 'bienvenida' && !claseDe(clase)) throw falla('Esa clase no existe.')
  const { data: antes } = await supabase.from('helm_scaling_material').select('*').eq('clase', clase).maybeSingle()
  const fila = { clase, updated_at: new Date().toISOString(), updated_by: auth.email || '' }
  if (typeof body.nota === 'string') fila.nota = limpio(body.nota, 4000)
  if (body.quitarAudio) {
    Object.assign(fila, { audio_url: '', audio_path: '', audio_nombre: '' })
    if (antes?.audio_path) await supabase.storage.from('helm').remove([antes.audio_path]).catch(() => {})
  }
  const { error } = await supabase.from('helm_scaling_material').upsert(fila, { onConflict: 'clase' })
  if (error) throw error
  return { ok: true }
}

// ── Revisiones ────────────────────────────────────────────────────────────
async function pideRevision(body, clientId, auth) {
  const clase = claseDe(String(body.clase || ''))
  if (!clase) throw falla('Esa clase no existe.')
  const fila = (await entregablesDe(clientId))[clase.id]
  if (!fila) throw falla('Crea antes el entregable de esta clase.')
  const { data: abierta } = await supabase.from('helm_scaling_revisiones').select('id')
    .eq('client_id', clientId).eq('clase', clase.id).eq('estado', 'pendiente').limit(1)
  const datos = {
    mensaje: limpio(body.mensaje, 2000), entregable_titulo: fila.title, entregable_texto: String(fila.content || '').slice(0, 20000),
    pedida_por: auth.email || '',
  }
  if (abierta?.length) {
    const { error } = await supabase.from('helm_scaling_revisiones').update({ ...datos, created_at: new Date().toISOString() }).eq('id', abierta[0].id)
    if (error) throw error
    return { ok: true, id: abierta[0].id }
  }
  const { data, error } = await supabase.from('helm_scaling_revisiones')
    .insert({ client_id: clientId, clase: clase.id, ...datos }).select('id').single()
  if (error) throw error
  return { ok: true, id: data.id }
}

async function revisionesDe(clientId) {
  const { data, error } = await supabase.from('helm_scaling_revisiones')
    .select('id, clase, mensaje, estado, comentario, revisada_at, created_at')
    .eq('client_id', clientId).order('created_at', { ascending: false }).limit(200)
  if (error) { console.warn('[scaling] revisiones:', error.message); return { revisiones: [] } }
  return { revisiones: data || [] }
}

async function alumnos() {
  const [{ data: docs, error: e1 }, { data: revs, error: e2 }] = await Promise.all([
    supabase.from('helm_onboarding').select('client_id, answers, updated_at').eq('form', 'scaling'),
    supabase.from('helm_scaling_revisiones').select('*').order('created_at', { ascending: false }).limit(300),
  ])
  if (e1) throw e1
  if (e2) console.warn('[scaling] revisiones:', e2.message)
  const ids = [...new Set([...(docs || []).map(d => d.client_id), ...(revs || []).map(r => r.client_id)])]
  const { data: perfiles } = ids.length
    ? await supabase.from('clients').select('id, slug, name, brand_name').in('id', ids)
    : { data: [] }
  const nombre = Object.fromEntries((perfiles || []).map(p => [p.id, { nombre: p.brand_name || p.name, slug: p.slug }]))
  const lista = (docs || []).map(d => {
    const p = progresoDe(d.answers)
    return {
      clientId: d.client_id, ...nombre[d.client_id],
      alumno: d.answers?.alumno?.nombre || '', objetivo: d.answers?.alumno?.objetivo || null,
      hechas: p.hechas, total: p.total, toca: p.toca ? `${p.toca.id} ${p.toca.titulo}` : 'Todo hecho',
      ultima: d.updated_at,
    }
  }).sort((a, b) => String(b.ultima).localeCompare(String(a.ultima)))
  const revisiones = (revs || []).map(r => ({ ...r, ...nombre[r.client_id] }))
  return { alumnos: lista, revisiones }
}

async function revisar(body, auth) {
  const estado = String(body.estado || '')
  if (!['aprobada', 'cambios'].includes(estado)) throw falla('Estado no válido.')
  const { error } = await supabase.from('helm_scaling_revisiones').update({
    estado, comentario: limpio(body.comentario, 4000), revisada_por: auth.email || '', revisada_at: new Date().toISOString(),
  }).eq('id', String(body.id || ''))
  if (error) throw error
  return { ok: true }
}

// ── Entrada ───────────────────────────────────────────────────────────────
const CON_IA = new Set(['chat', 'entregable', 'dudas'])

export default async function handler(req, res) {
  applyCors(req, res)
  if (req.method === 'OPTIONS') return res.status(200).end()
  const action = String(req.query.action || '')
  try {
    // Lo de la plataforma (Laurent): material y revisiones de todos.
    if (['audio', 'material', 'alumnos', 'revisar'].includes(action) && !(action === 'material' && req.method === 'GET')) {
      const auth = await validateAuth(req, { required: true })
      if (!auth.plataforma) throw falla('Solo la plataforma puede hacer esto.', 403)
      if (action === 'audio' && req.method === 'POST') return res.status(200).json(await subeAudio(req, auth))
      if (action === 'material' && req.method === 'POST') return res.status(200).json(await guardaMaterial(req.body || {}, auth))
      if (action === 'alumnos' && req.method === 'GET') return res.status(200).json(await alumnos())
      if (action === 'revisar' && req.method === 'POST') return res.status(200).json(await revisar(req.body || {}, auth))
      throw falla('Acción no válida.')
    }
    if (action === 'material') {
      await validateAuth(req, { required: true })
      return res.status(200).json(await material())
    }

    const clientId = req.query.clientId || req.body?.clientId || null
    if (req.query?.clientId && req.body?.clientId && String(req.query.clientId) !== String(req.body.clientId)) {
      throw falla('El perfil de la URL y el del cuerpo no coinciden')
    }
    if (!clientId) throw falla('clientId requerido')
    const auth = await requireProfileAccess(req, clientId)
    if (!(await puedeVerSeccion(auth, clientId, SECCION))) throw falla('Business Scaling no está abierto para tu rol en este perfil.', 403)

    if (CON_IA.has(action)) {
      const gate = rateLimit({ key: `scaling:${clientId}`, max: 30, windowMs: 60_000 })
      if (!gate.ok) {
        res.setHeader('Retry-After', String(gate.retryAfter))
        return res.status(429).json({ error: 'Demasiadas peticiones seguidas: espera un momento.' })
      }
    }
    const body = req.body || {}
    if (req.method === 'POST' && action === 'chat') return res.status(200).json(await chatClase(body, clientId))
    if (req.method === 'POST' && action === 'entregable') return res.status(200).json(await entregable(body, clientId))
    if (req.method === 'POST' && action === 'guardar') {
      const clase = claseDe(String(body.clase || ''))
      if (!clase) throw falla('Esa clase no existe.')
      const titulo = limpio(body.titulo, 120).replace(/^\d+\.\d+\s*·\s*/, '').trim() || clase.entregable.titulo
      if (!String(body.texto || '').trim()) throw falla('El entregable está vacío.')
      return res.status(200).json({ id: await guardaEntregable(clientId, clase, titulo, body.texto) })
    }
    if (req.method === 'POST' && action === 'dudas') return res.status(200).json(await dudas(body, clientId))
    if (req.method === 'POST' && action === 'revision') return res.status(200).json(await pideRevision(body, clientId, auth))
    if (req.method === 'GET' && action === 'revisiones') return res.status(200).json(await revisionesDe(clientId))
    throw falla('Acción no válida.')
  } catch (err) {
    const code = err.statusCode || 500
    if (code >= 500) console.error(`[scaling] ${action}:`, err?.message || err)
    return res.status(code).json({ error: code >= 500 && !err.statusCode ? 'No se ha podido completar. Inténtalo de nuevo.' : err.message })
  }
}

// Para las pruebas.
export const _interno = { separaTitulo, alternados, mensajesLimpios, sistemaClase, CLASES, chatClase, entregable, dudas, temario }
