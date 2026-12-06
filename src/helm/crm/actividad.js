// HELM — CRM · registrar actividad guiado: qué ha pasado y qué cambia por ello.
//
// Antes, registrar una llamada era escribir una nota libre: el lead se quedaba
// en su columna, la cita no existía y la venta había que darla de alta aparte.
// Así ningún número del equipo salía solo. Ahora se elige QUÉ ha pasado con
// botones (verde avanza, ámbar repite, rojo se cae) y al guardar, por reglas:
//   · el lead cambia de etapa (a la que SIGNIFICA eso en su pipeline),
//   · se crea la cita o se marca la que había (hecha / no-show),
//   · la fecha de «volver a llamar» pasa a ser su próxima acción,
//   · un cierre abre «Registrar venta».
//
// Las reglas van por FASE (./fases.js), no por clave de etapa: cada pipeline
// llama a sus columnas como quiere y aquí se busca la que signifique eso.
// Funciones puras: el formulario está en ./RegistrarActividad.jsx.
import { mapaEtapas, limpia } from './fases.js'

const RE_REAGENDA = /re ?agend|reagend|no ?show|no asist/

export const TIPOS_GUIADOS = [
  { key: 'caller', label: 'Llamada', sub: 'caller', tipo: 'call' },
  { key: 'triaje', label: 'Triaje', sub: 'setter', tipo: 'call' },
  { key: 'closer', label: 'Llamada de cierre', sub: 'closer', tipo: 'meeting' },
  { key: 'whatsapp', label: 'WhatsApp', tipo: 'whatsapp' },
  { key: 'email', label: 'Email', tipo: 'email' },
  { key: 'nota', label: 'Nota', tipo: 'note' },
]

// El árbol de preguntas de cada tipo. Cada opción lleva su tono y, o bien la
// siguiente pregunta, o bien el efecto al guardar.
//   fase        etapa a la que va (la primera del pipeline con esa fase)
//   soloAvanza  no lo mueve si ya está igual o más adelante
//   intento     «no contesta»: pasa al siguiente «Contactado» del pipeline
//               (1 Contactado → 2 Contactado → 3 Contactado) y no más allá
//   cita        'pedir' = crear cita con fecha; 'hecha' | 'no_show' = marcar la
//               cita pendiente que tenga
//   proxima     'pedir' = pedir fecha de próxima acción; 'manana' = mañana 10:00
//   venta       abre «Registrar venta» al guardar
//   semaforo    marca la cualificación (verde/amarillo/rojo)
const AGENDA = (resumenSi, resumenNo) => ({
  pregunta: '¿Agendó cita?',
  opciones: [
    { key: 'si', label: 'Sí, con fecha', tono: 'verde', efecto: { fase: 'demo_agendada', soloAvanza: true, cita: 'pedir', resumen: resumenSi } },
    { key: 'no', label: 'Todavía no', tono: 'ambar', efecto: { fase: 'interesado', soloAvanza: true, proxima: 'pedir', resumen: resumenNo } },
  ],
})

export const ARBOL = {
  caller: {
    pregunta: '¿Contestó?',
    opciones: [
      {
        key: 'si', label: 'Contestó', tono: 'verde',
        siguiente: {
          pregunta: '¿Le interesa?',
          opciones: [
            { key: 'si', label: 'Le interesa', tono: 'verde', siguiente: AGENDA('Interesado · cita agendada', 'Interesado, sin cita aún') },
            { key: 'luego', label: 'Volver a llamar', tono: 'ambar', efecto: { fase: 'contactado', soloAvanza: true, proxima: 'pedir', resumen: 'Pide que le llamen más tarde' } },
            { key: 'no', label: 'No le interesa', tono: 'rojo', efecto: { fase: 'perdido', resumen: 'No le interesa' } },
          ],
        },
      },
      { key: 'no', label: 'No contesta', tono: 'ambar', efecto: { intento: true, proxima: 'manana', resumen: 'No contesta' } },
      { key: 'mal', label: 'Número mal', tono: 'rojo', efecto: { fase: 'perdido', resumen: 'Número equivocado' } },
    ],
  },
  triaje: {
    pregunta: '¿Cualifica?',
    opciones: [
      { key: 'si', label: 'Cualifica', tono: 'verde', semaforo: 'verde', siguiente: AGENDA('Cualificado · cita con closer', 'Cualificado, sin cita aún') },
      { key: 'duda', label: 'Dudoso', tono: 'ambar', efecto: { fase: 'seguimiento', soloAvanza: true, proxima: 'pedir', semaforo: 'amarillo', resumen: 'Dudoso' } },
      { key: 'no', label: 'No cualifica', tono: 'rojo', efecto: { fase: 'perdido', semaforo: 'rojo', resumen: 'No cualifica' } },
    ],
  },
  closer: {
    pregunta: '¿Se presentó?',
    opciones: [
      {
        key: 'si', label: 'Se presentó', tono: 'verde',
        siguiente: {
          pregunta: '¿Cómo acabó?',
          opciones: [
            { key: 'cierra', label: 'Cierra', tono: 'verde', efecto: { fase: 'venta', cita: 'hecha', venta: true, resumen: 'Cerrado' } },
            { key: 'seguimiento', label: 'Seguimiento', tono: 'ambar', efecto: { fase: 'demo_hecha', cita: 'hecha', proxima: 'pedir', resumen: 'Seguimiento tras la llamada' } },
            { key: 'no', label: 'No cierra', tono: 'rojo', efecto: { fase: 'perdido', cita: 'hecha', resumen: 'No cierra' } },
          ],
        },
      },
      { key: 'no', label: 'No show', tono: 'rojo', efecto: { fase: 'seguimiento', reagendar: true, cita: 'no_show', proxima: 'pedir', resumen: 'No se presentó' } },
    ],
  },
  whatsapp: {
    pregunta: '¿Respondió?',
    opciones: [
      { key: 'si', label: 'Respondió', tono: 'verde', efecto: { fase: 'contactado', soloAvanza: true, resumen: 'Respondió por WhatsApp' } },
      { key: 'no', label: 'Sin respuesta', tono: 'ambar', efecto: { proxima: 'manana', resumen: 'Sin respuesta por WhatsApp' } },
    ],
  },
  email: {
    pregunta: '¿Respondió?',
    opciones: [
      { key: 'si', label: 'Respondió', tono: 'verde', efecto: { fase: 'contactado', soloAvanza: true, resumen: 'Respondió al correo' } },
      { key: 'no', label: 'Sin respuesta', tono: 'ambar', efecto: { proxima: 'manana', resumen: 'Sin respuesta al correo' } },
    ],
  },
  nota: null,
}

// Si el pipeline no tiene ninguna etapa con esa fase, la siguiente mejor.
const ALTERNATIVAS = {
  demo_agendada: ['demo_agendada', 'interesado'],
  demo_hecha: ['demo_hecha', 'negociacion', 'seguimiento', 'demo_agendada'],
  negociacion: ['negociacion', 'demo_hecha'],
  seguimiento: ['seguimiento', 'contactado'],
  interesado: ['interesado', 'contactado'],
  contactado: ['contactado', 'primer_contacto'],
  primer_contacto: ['primer_contacto', 'contactado'],
  perdido: ['perdido'],
  venta: ['venta', 'postventa'],
  postventa: ['postventa', 'venta'],
}

/**
 * Recorre el árbol con las respuestas dadas. Devuelve la pregunta pendiente
 * (si falta alguna), el efecto final y el camino de etiquetas.
 */
export function recorre(tipo, respuestas = []) {
  let nodo = ARBOL[tipo]
  const camino = []
  if (!nodo) return { pregunta: null, efecto: { resumen: '' }, camino, completo: true }
  let semaforo = null
  for (let i = 0; ; i++) {
    const r = respuestas[i]
    const op = nodo.opciones.find(o => o.key === r)
    if (!op) return { pregunta: nodo, nivel: i, efecto: null, camino, completo: false }
    camino.push(op.label)
    if (op.semaforo) semaforo = op.semaforo
    if (op.efecto) {
      return { pregunta: null, efecto: { ...op.efecto, semaforo: op.efecto.semaforo || semaforo }, camino, completo: true }
    }
    nodo = op.siguiente
  }
}

/**
 * La etapa a la que va el lead con este efecto. null = se queda donde está.
 *   stages  etapas del pipeline (en orden)
 *   actual  clave de su etapa ahora
 */
export function etapaDestino(stages = [], actual, efecto) {
  if (!efecto || !stages.length) return null
  const mapa = mapaEtapas(stages)
  const idx = (k) => stages.findIndex(s => s.key === k)
  const iActual = idx(actual)
  const faseActual = mapa.get(actual)?.fase

  if (efecto.intento) {
    // «No contesta»: un intento más. Pasa al siguiente «Contactado» si lo hay
    // (los pipelines que cuentan intentos tienen 1, 2 y 3 Contactado) o, desde
    // la entrada, al primero. Nunca retrocede ni salta a otra fase.
    const contactados = stages.filter(s => ['contactado', 'primer_contacto'].includes(mapa.get(s.key)?.fase))
    if (!contactados.length) return null
    if (!faseActual || faseActual === 'entrada') {
      const primero = contactados[0]
      return idx(primero.key) > iActual ? primero.key : null
    }
    const i = contactados.findIndex(s => s.key === actual)
    if (i >= 0 && i < contactados.length - 1) return contactados[i + 1].key
    return null
  }

  if (!efecto.fase) return null
  for (const fase of ALTERNATIVAS[efecto.fase] || [efecto.fase]) {
    // Entre varias etapas de seguimiento, la de «volver a agendar» es para un
    // no-show; el resto del seguimiento va a la otra.
    const deLaFase = stages.filter(s => mapa.get(s.key)?.fase === fase)
    const reagenda = deLaFase.filter(s => RE_REAGENDA.test(limpia(s.label)))
    const resto = deLaFase.filter(s => !RE_REAGENDA.test(limpia(s.label)))
    const destino = (efecto.reagendar ? reagenda[0] || resto[0] : resto[0] || reagenda[0]) || null
    if (!destino) continue
    if (destino.key === actual) return null
    // «Solo avanza»: un lead que ya va por delante (o está ganado) no vuelve
    // atrás porque alguien apunte un WhatsApp.
    if (efecto.soloAvanza) {
      const tipoActual = mapa.get(actual)?.tipo
      if (tipoActual === 'ganada') return null
      if (iActual >= 0 && idx(destino.key) <= iActual && tipoActual !== 'perdida') return null
    }
    return destino.key
  }
  return null
}

/** Mañana a las 10:00 en la hora de este navegador, para un datetime-local. */
export function mananaALas(hora = 10) {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  d.setHours(hora, 0, 0, 0)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

// «mañana a las 10:00», «el jueves a las 17:30»: para leer, no para guardar.
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
export function cuandoLegible(local) {
  if (!local) return ''
  const d = new Date(local)
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0)
  const dia = new Date(d); dia.setHours(0, 0, 0, 0)
  const n = Math.round((dia - hoy) / 86_400_000)
  const hora = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
  if (n === 0) return `hoy a las ${hora}`
  if (n === 1) return `mañana a las ${hora}`
  if (n > 1 && n < 7) return `el ${DIAS[d.getDay()]} a las ${hora}`
  return `el ${d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })} a las ${hora}`
}
