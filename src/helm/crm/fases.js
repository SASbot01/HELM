// HELM — CRM · qué SIGNIFICA cada etapa de un pipeline.
//
// Las etapas se llaman como quiera cada negocio («CERRADO», «1 Contactado»,
// «Acceso dado skooll»…) y sus claves salen de la primera vez que se crearon
// («nueva_etapa_8»). Adivinar el significado por la clave fallaba en silencio:
// en el pipeline School la etapa «1 Contactado» tiene la clave `descartado` (se
// renombró), así que el CRM la contaba como PERDIDA, y «CERRADO» (clave
// `nueva_etapa_8`) no contaba como ganada. Resultado: 0 € ganados con ventas
// hechas, y Admin. comercial con 0 interesados teniendo una columna llena.
//
// Ahora cada etapa puede llevar su significado guardado (`fase`) y su
// probabilidad de cierre (`prob`, 0-100). Si no lo lleva, se deduce primero de
// la ETIQUETA, que es lo que ve y mantiene la persona, y solo después de la
// clave. La fase dice además el tipo: abierta, ganada o perdida.
//
// Módulo puro (sin imports): lo usan el panel (CRM, editor de etapas) y el
// servidor (api/comercial.js), para que los dos lean lo mismo.

export const FASES_ETAPA = [
  { key: 'entrada', label: 'Lead nuevo', corto: 'Nuevo', prob: 0, tipo: 'abierta' },
  { key: 'primer_contacto', label: 'Primer contacto', corto: '1.er contacto', prob: 5, tipo: 'abierta' },
  { key: 'contactado', label: 'Contactado', corto: 'Contactado', prob: 10, tipo: 'abierta' },
  { key: 'interesado', label: 'Interesado', corto: 'Interesado', prob: 25, tipo: 'abierta' },
  { key: 'demo_agendada', label: 'Cita agendada', corto: 'Cita', prob: 40, tipo: 'abierta' },
  { key: 'demo_hecha', label: 'Cita hecha / propuesta', corto: 'Propuesta', prob: 60, tipo: 'abierta' },
  { key: 'negociacion', label: 'Negociación', corto: 'Negociación', prob: 75, tipo: 'abierta' },
  { key: 'seguimiento', label: 'Seguimiento', corto: 'Seguimiento', prob: 10, tipo: 'abierta' },
  { key: 'venta', label: 'Venta (ganado)', corto: 'Ganado', prob: 100, tipo: 'ganada' },
  { key: 'postventa', label: 'Cliente / postventa (ganado)', corto: 'Cliente', prob: 100, tipo: 'ganada' },
  { key: 'perdido', label: 'Perdido', corto: 'Perdido', prob: 0, tipo: 'perdida' },
]
const POR_KEY = new Map(FASES_ETAPA.map(f => [f.key, f]))

export const TIPOS_ETAPA = {
  abierta: 'Abierta',
  ganada: 'Ganada',
  perdida: 'Perdida',
}

// Minúsculas, sin acentos y con espacios en vez de guiones: «RE Agendar» →
// «re agendar», «nueva_etapa_8» → «nueva etapa 8».
export const limpia = (t) => String(t || '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[_\-./]+/g, ' ').replace(/\s+/g, ' ').trim()

// El orden importa: lo más específico primero. «Postventa» lleva «venta»
// dentro, «RE Agendar» lleva «agendar» y «No interesado» lleva «interesado».
const REGLAS = [
  ['perdido', /descart|perdid|\blost\b|no interes|rechaz|cancelad|^baja\b|\bbaja$|se enfrio|no cualific/],
  ['postventa', /post ?venta|onboarding|entregad|en produccion|\bproducc|renovac|fideliz/],
  ['venta', /ganad|\bwon\b|cerrad|vendid|pagad|cobrad|\bventa\b|^clientes?\b|cliente nuevo|firmad|matricul|\bcompro\b/],
  ['seguimiento', /re ?agend|reagend|seguimiento|follow|nurtur|recontact|volver a llamar|enfriad|no asist|no show/],
  ['negociacion', /negoci/],
  ['demo_hecha', /demo (envi|hech|realiz|done)|propuesta|proposal|presupuesto|oferta|llamada hecha|cita hecha|asistio/],
  ['demo_agendada', /agend|\bcita\b|reunion|booked|meeting|demo|llamada (agend|program)|reservad|sesion gratuita|llamada gratuita/],
  ['interesado', /interes|cualific|qualif|\bhot\b|caliente/],
  ['primer_contacto', /primer contacto|first contact|1 ?er contacto/],
  ['contactado', /contactad|contacted|\bcontacto\b|llamad|whatsapp|escrito/],
  ['entrada', /^(nuevos?|new|leads?|entrada|abierto)\b|lead magn|acceso dado|registr|^alta|inscrit|nuevo lead|sin contactar|pendiente/],
]

/** La fase deducida de un texto (etiqueta o clave). null si no dice nada. */
export function faseDeTexto(texto) {
  const t = limpia(texto)
  if (!t) return null
  for (const [fase, re] of REGLAS) if (re.test(t)) return fase
  return null
}

/**
 * La fase de una etapa {key, label, fase?}. La guardada manda; si no hay, la
 * etiqueta; si tampoco dice nada, la clave. La PRIMERA etapa de un pipeline
 * que no dice nada se toma como entrada (es por donde entran los leads).
 */
export function faseDeEtapa(stage, { indice = -1 } = {}) {
  if (!stage) return null
  if (stage.fase && POR_KEY.has(stage.fase)) return stage.fase
  return faseDeTexto(stage.label) || faseDeTexto(stage.key) || (indice === 0 ? 'entrada' : null)
}

/** ¿Abierta, ganada o perdida? */
export function tipoDeEtapa(stage, opts) {
  const f = faseDeEtapa(stage, opts)
  return (f && POR_KEY.get(f)?.tipo) || 'abierta'
}

/** Probabilidad de cierre (0-100): la guardada o la de su fase. */
export function probDeEtapa(stage, opts) {
  const p = Number(stage?.prob)
  if (stage && stage.prob !== '' && stage.prob != null && Number.isFinite(p)) return Math.max(0, Math.min(100, p))
  const f = faseDeEtapa(stage, opts)
  return f ? POR_KEY.get(f).prob : 10
}

export const faseInfo = (key) => POR_KEY.get(key) || null

/**
 * Mapa clave de etapa → { fase, tipo, prob } de un pipeline. Para no
 * recalcular la deducción en cada contacto de un tablero de cientos.
 */
export function mapaEtapas(stages = []) {
  const m = new Map()
  ;(stages || []).forEach((s, i) => {
    const fase = faseDeEtapa(s, { indice: i })
    m.set(s.key, {
      fase,
      tipo: (fase && POR_KEY.get(fase)?.tipo) || 'abierta',
      prob: probDeEtapa(s, { indice: i }),
      explicita: Boolean(s.fase),
    })
  })
  return m
}

/** La primera etapa ganada de un pipeline (o null si no tiene ninguna). */
export function etapaGanadaDe(stages = []) {
  const m = mapaEtapas(stages)
  return (stages || []).find(s => m.get(s.key)?.fase === 'venta')
    || (stages || []).find(s => m.get(s.key)?.tipo === 'ganada') || null
}

/** La primera etapa perdida de un pipeline (o null). */
export function etapaPerdidaDe(stages = []) {
  const m = mapaEtapas(stages)
  return (stages || []).find(s => m.get(s.key)?.tipo === 'perdida') || null
}

/** La primera etapa de una fase concreta (o null). */
export function etapaDeFase(stages = [], fase) {
  const m = mapaEtapas(stages)
  return (stages || []).find(s => m.get(s.key)?.fase === fase) || null
}
