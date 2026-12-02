// HELM — la pestaña «Info» de la ficha de un contacto.
//
// Lo que llega de fuera (el alta de la School, el acceso a AI para todo, los
// lotes de prospección de Google Maps…) se guarda en custom_fields. Las notas
// lo repiten en una línea («dedica: Estudiante · de A Coruña · 24 años»), que
// se lee mal. Esto lo convierte en bloques de campos con su nombre, como las
// respuestas de un formulario.
//
// Es puro (sin red ni React) para poder probarlo: devuelve
//   [{ key, titulo, campos: [{ key, label, valor, tipo }] }]
// con tipo 'texto' | 'fecha' | 'enlace'. Lo vacío no sale.

// Bloques conocidos de custom_fields: su título y el orden y nombre de sus
// campos. Lo que no esté aquí sale igual, con el nombre de la clave.
const BLOQUES = {
  school: {
    titulo: 'Alta en la School',
    campos: {
      apuntado: 'Se apuntó', dedico: 'A qué se dedica', edad: 'Edad', residencia: 'Dónde vive',
      telefono: 'Teléfono', quiero: 'Qué quiere', ingreso: 'Meta de ingresos', usa_ia: 'Usa la IA',
    },
  },
  aiparatodo: {
    titulo: 'Acceso a AI para todo',
    campos: {
      acceso: 'Acceso', via: 'Llegó por', profesion: 'Profesión', solicitado: 'Lo pidió',
      aprobado_at: 'Aprobado', entrada: 'Entrada', enviado: 'Enviado',
    },
  },
}

// Claves sueltas (no en un bloque) agrupadas por tema.
const SUELTOS = [
  {
    key: 'negocio', titulo: 'Datos del negocio',
    campos: {
      categoria: 'Categoría', tipo: 'Tipo', direccion: 'Dirección', ciudad: 'Ciudad', provincia: 'Provincia',
      web: 'Web', tiene_web: 'Tiene web', sin_web: 'Sin web', web_estado: 'Estado de la web',
      web_motivos: 'Motivos', pagina_gratuita: 'Página gratuita', rating: 'Valoración en Google',
      resenas: 'Reseñas en Google', maps_url: 'Google Maps', verificado_ficha: 'Ficha verificada',
      cerrado_google: 'Cerrado en Google', cif: 'CIF', titular: 'Titular', facebook: 'Facebook',
      linkedin: 'LinkedIn', place_id: 'ID de Google', maps_id: 'ID de Maps',
    },
  },
  {
    key: 'procedencia', titulo: 'Procedencia',
    campos: {
      fuente: 'Fuente', origen: 'Origen', lote: 'Lote', movido_de: 'Movido de',
      movido_el: 'Movido el', movido_motivo: 'Motivo del cambio',
    },
  },
]

// Tienen su propio editor en la ficha: no se repiten aquí.
const FUERA = new Set(['cambios_web'])

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/
const URL_RE = /^https?:\/\/\S+$/i

export function etiqueta(key) {
  const s = String(key).replace(/_/g, ' ').trim()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const esObjeto = (v) => v != null && typeof v === 'object' && !Array.isArray(v)

// Un valor a algo que se pueda pintar en una línea, o null si no hay nada.
function campo(key, label, v) {
  if (v == null || v === '') return null
  if (typeof v === 'boolean') return { key, label, valor: v ? 'Sí' : 'No', tipo: 'texto' }
  if (typeof v === 'number') return Number.isFinite(v) ? { key, label, valor: String(v), tipo: 'texto' } : null
  if (Array.isArray(v)) {
    const partes = v.filter(x => x != null && x !== '' && typeof x !== 'object').map(String)
    return partes.length ? { key, label, valor: partes.join(' · '), tipo: 'texto' } : null
  }
  if (esObjeto(v)) {
    // Un objeto pequeño (cif, titular…): sus valores simples en una línea.
    const partes = Object.values(v).filter(x => x != null && x !== '' && typeof x !== 'object').map(String)
    return partes.length ? { key, label, valor: partes.join(' · '), tipo: 'texto' } : null
  }
  const s = String(v).trim()
  if (!s) return null
  if (ISO.test(s) && !Number.isNaN(Date.parse(s))) return { key, label, valor: s, tipo: 'fecha' }
  if (URL_RE.test(s)) return { key, label, valor: s, tipo: 'enlace' }
  return { key, label, valor: s, tipo: 'texto' }
}

// Los campos de un objeto: primero los conocidos, en su orden; luego el resto.
function camposDe(obj, nombres = {}) {
  const claves = [...Object.keys(nombres).filter(k => k in obj), ...Object.keys(obj).filter(k => !(k in nombres))]
  return claves.map(k => campo(k, nombres[k] || etiqueta(k), obj[k])).filter(Boolean)
}

export function infoContacto(contact) {
  const cf = esObjeto(contact?.custom_fields) ? contact.custom_fields : {}
  const bloques = []

  // 1. Bloques con nombre (school, aiparatodo) y cualquier otro objeto con
  //    varios campos que llegue mañana de otra integración.
  const conocidosSueltos = new Set(SUELTOS.flatMap(s => Object.keys(s.campos)))
  const objetos = Object.keys(cf).filter(k => esObjeto(cf[k]) && !FUERA.has(k) && !conocidosSueltos.has(k))
  const orden = (k) => { const i = Object.keys(BLOQUES).indexOf(k); return i < 0 ? 99 : i }
  objetos.sort((a, b) => orden(a) - orden(b))
  for (const k of objetos) {
    const def = BLOQUES[k]
    const campos = camposDe(cf[k], def?.campos)
    if (campos.length) bloques.push({ key: k, titulo: def?.titulo || etiqueta(k), campos })
  }

  // 2. Claves sueltas, agrupadas por tema; las desconocidas van a «Otros datos».
  const usados = new Set(objetos)
  for (const s of SUELTOS) {
    const sub = {}
    for (const k of Object.keys(s.campos)) if (k in cf && !FUERA.has(k)) { sub[k] = cf[k]; usados.add(k) }
    const campos = camposDe(sub, s.campos)
    if (campos.length) bloques.push({ key: s.key, titulo: s.titulo, campos })
  }
  const resto = {}
  for (const k of Object.keys(cf)) if (!usados.has(k) && !FUERA.has(k)) resto[k] = cf[k]
  const otros = camposDe(resto)
  if (otros.length) bloques.push({ key: 'otros', titulo: 'Otros datos', campos: otros })

  // 3. De dónde vino, con las columnas del propio contacto.
  const origen = camposDe({
    source: contact?.source, utm_source: contact?.utm_source, utm_medium: contact?.utm_medium,
    utm_campaign: contact?.utm_campaign, utm_content: contact?.utm_content,
  }, { source: 'Fuente', utm_source: 'utm_source', utm_medium: 'utm_medium', utm_campaign: 'Campaña', utm_content: 'Anuncio' })
  if (origen.length) bloques.push({ key: 'utm', titulo: 'De dónde vino', campos: origen })

  return bloques
}

// ¿Hay algo más que el «De dónde vino»? Sin datos propios no merece pestaña.
export function tieneInfo(contact) {
  return infoContacto(contact).some(b => b.key !== 'utm')
}
