// HELM — CRM · la hoja de Google de un perfil, copiada en su CRM.
//
// Hay clientes que llevan sus leads en una hoja de Google y no la van a dejar
// (Hugo, 3-dic-2026). La hoja sigue siendo donde trabajan y HELM la copia sola
// en el CRM del perfil. Va en UN sentido, de la hoja a HELM:
//
//   · fila nueva                     → contacto nuevo
//   · fila que cambia                → se actualizan en HELM los campos que vienen de la hoja
//   · fila igual que la última vez   → no se toca (misma huella)
//   · celda vacía                    → no borra lo que HELM ya tenga
//   · fila que desaparece            → el contacto se queda en HELM; solo se marca `fuera`
//
// Idempotente: cada contacto guarda en `custom_fields.hoja` la clave de su fila
// y la huella de lo que trajo la última vez. Una pasada sin cambios no escribe
// nada, y repetirla tampoco.
//
// Este módulo es puro: ni red ni base. Recibe la tabla y los contactos y
// devuelve el plan. Lo aplica scripts/crm-hoja-sync.mjs. Cómo se configura,
// cómo se enciende y cómo se apaga: docs/crm-hoja.md.
import { createHash } from 'node:crypto'

// Campos de crm_contacts que puede rellenar una columna de la hoja. Lista
// cerrada a propósito: una errata en la config no puede escribir en client_id,
// pipeline_id ni en ninguna columna que el CRM no espere de una hoja.
export const CAMPOS = new Set([
  'name', 'email', 'phone', 'whatsapp', 'company', 'position',
  'instagram', 'linkedin', 'website', 'country', 'address',
  'source', 'status', 'deal_value', 'tags', 'notes', 'assigned_to',
  'product', 'producto_interes', 'situacion_actual', 'capital_disponible',
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_content',
  'payment_type', 'payment_method',
  'created_at', // la fecha de entrada: solo al crear, nunca se reescribe
])

export const ORIGEN_POR_DEFECTO = 'Hoja de Google'

// ── Limpieza ────────────────────────────────────────────────────────────────

const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i

/** Texto para comparar títulos y etapas: sin acentos, mayúsculas ni espacios de más. */
export const norm = (v) => String(v ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim()

const limpio = (v) => String(v ?? '').replace(/\s+/g, ' ').trim()

/** Correo válido en minúsculas, o null. */
export function emailDe(v) {
  const e = String(v ?? '').trim().toLowerCase()
  return RE_EMAIL.test(e) ? e : null
}

/** Los 9 últimos dígitos de un teléfono (así +34 612… y 612… son el mismo), o null. */
export function telDe(v) {
  const d = String(v ?? '').replace(/\D/g, '')
  return d.length >= 9 ? d.slice(-9) : null
}

/** «1.200,50 €» → 1200.5 · «1200.50» → 1200.5 · «1.200» → 1200. null si no es un número. */
export function importeDe(v) {
  let t = String(v ?? '').replace(/[€$\s]/g, '').replace(/eur$/i, '')
  if (!t) return null
  const coma = t.lastIndexOf(','), punto = t.lastIndexOf('.')
  if (coma >= 0 && punto >= 0) {
    t = coma > punto ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '')
  } else if (coma >= 0) {
    t = t.replace(/\./g, '').replace(',', '.')
  } else if (punto >= 0 && /^\d{1,3}(\.\d{3})+$/.test(t)) {
    t = t.replace(/\./g, '') // «1.200» es mil doscientos, no uno coma dos
  }
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

// ── Fechas (la hoja habla en hora de Madrid) ────────────────────────────────

/** Minutos que Madrid va por delante de UTC en ese instante (60 o 120). */
function desfaseMadrid(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms)).map(x => [x.type, x.value]))
  return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms) / 60_000
}

/** Fecha y hora de Madrid → instante ISO (UTC). */
function deMadrid(a, m, d, h = 0, mi = 0, s = 0) {
  const comoUTC = Date.UTC(a, m - 1, d, h, mi, s)
  const ms = comoUTC - desfaseMadrid(comoUTC) * 60_000
  return new Date(ms - (desfaseMadrid(ms) - desfaseMadrid(comoUTC)) * 60_000).toISOString()
}

/** Día de hoy en Madrid, «AAAA-MM-DD». */
export const hoyMadrid = (ahora = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(ahora)

/**
 * Una fecha tal como sale de la hoja → { iso, dia, conHora } o null.
 * Acepta «15/11/2026», «15/11/2026 18:30», «15-11-26», «2026-11-15» y
 * «2026-11-15 18:30:00». Día antes que mes: es una hoja en español.
 */
export function fechaDe(v) {
  const t = limpio(v)
  if (!t) return null
  let a, m, d, h, mi, s
  let r = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/)
  if (r) [, a, m, d, h, mi, s] = r
  else {
    r = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/)
    if (!r) return null;
    [, d, m, a, h, mi, s] = r
    if (a.length === 2) a = '20' + a
  }
  a = +a; m = +m; d = +d
  if (m < 1 || m > 12 || d < 1 || d > 31 || a < 2000 || a > 2100) return null
  const conHora = h != null
  // Sin hora, a mediodía: así ningún cambio de hora la pasa al día de al lado.
  const iso = deMadrid(a, m, d, conHora ? +h : 12, conHora ? +mi : 0, conHora ? +(s || 0) : 0)
  return { iso, dia: `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, conHora }
}

// ── La tabla ────────────────────────────────────────────────────────────────

/**
 * CSV → filas de celdas, SIN quitar las vacías: el índice + 1 es el número de
 * fila de la hoja, que es lo único que se enseña en los avisos.
 */
export function leerCSV(texto) {
  const filas = []; let fila = []; let celda = ''; let comillas = false
  const s = String(texto ?? '').replace(/\r\n?/g, '\n')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (comillas) {
      if (c === '"') { if (s[i + 1] === '"') { celda += '"'; i++ } else comillas = false }
      else celda += c
    } else if (c === '"') comillas = true
    else if (c === ',') { fila.push(celda); celda = '' }
    else if (c === '\n') { fila.push(celda); filas.push(fila); fila = []; celda = '' }
    else celda += c
  }
  if (celda || fila.length) { fila.push(celda); filas.push(fila) }
  return filas
}

/**
 * Filas → { titulos, registros: [{ fila, valores: { título: texto } }] }.
 * `cabecera` es el número de fila de los títulos (1 = la primera). Dos
 * columnas con el mismo título se distinguen como «Notas» y «Notas (2)».
 */
export function tablaDe(filas, { cabecera = 1 } = {}) {
  const vistos = new Map()
  const titulos = (filas[cabecera - 1] || []).map((t, j) => {
    const base = limpio(t) || `Columna ${j + 1}`
    const n = (vistos.get(norm(base)) || 0) + 1
    vistos.set(norm(base), n)
    return n > 1 ? `${base} (${n})` : base
  })
  const registros = []
  for (let i = cabecera; i < filas.length; i++) {
    const celdas = filas[i] || []
    if (!celdas.some(c => limpio(c))) continue
    const valores = {}
    titulos.forEach((t, j) => { valores[t] = limpio(celdas[j]) })
    registros.push({ fila: i + 1, valores })
  }
  return { titulos, registros }
}

/** Huella de una fila: cambia en cuanto cambia cualquier celda. */
export const huellaDe = (valores, titulos) =>
  createHash('sha1').update(JSON.stringify(titulos.map(t => valores[t] ?? ''))).digest('hex').slice(0, 16)

/** Título de la config → título real de la hoja (sin mirar acentos ni mayúsculas). */
function emparejarTitulos(columnas, titulos) {
  const porNorma = new Map(titulos.map(t => [norm(t), t]))
  const pares = [], faltan = []
  for (const [titulo, campo] of Object.entries(columnas || {})) {
    if (!CAMPOS.has(campo)) throw new Error(`La columna «${titulo}» apunta a «${campo}», que no es un campo del CRM que se pueda rellenar desde una hoja.`)
    const real = porNorma.get(norm(titulo))
    if (real) pares.push([real, campo]); else faltan.push(titulo)
  }
  return { pares, faltan }
}

/** Texto de la etapa en la hoja → clave de etapa del pipeline, o null. */
export function etapaDe(texto, etapasConfig, stages) {
  const n = norm(texto)
  if (!n) return null
  for (const [k, v] of Object.entries(etapasConfig || {})) {
    if (norm(k) === n) return stages.some(s => s.key === v) ? v : null
  }
  const s = stages.find(x => norm(x.key) === n || norm(x.label) === n)
  return s ? s.key : null
}

/**
 * Una fila → { campos, extra, etapaSinEquivalente }.
 * `campos` trae solo lo que tiene valor: una celda vacía no borra nada.
 * Si varias columnas van a `notes`, cada una entra como «Título: valor».
 */
export function camposDe(valores, pares, { etapas, stages }) {
  const campos = {}, extra = {}
  const mapeados = new Set(pares.map(([t]) => t))
  for (const [t, v] of Object.entries(valores)) if (!mapeados.has(t) && v) extra[t] = v

  const aNotas = pares.filter(([, c]) => c === 'notes')
  let etapaSinEquivalente = null
  for (const [titulo, campo] of pares) {
    const v = valores[titulo]
    if (!v) continue
    switch (campo) {
      case 'email': {
        const e = emailDe(v)
        if (e) campos.email = e; else extra[titulo] = v
        break
      }
      case 'status': {
        const k = etapaDe(v, etapas, stages)
        if (k) campos.status = k; else etapaSinEquivalente = v
        break
      }
      case 'deal_value': {
        const n = importeDe(v)
        if (n != null && n >= 0) campos.deal_value = n; else extra[titulo] = v
        break
      }
      case 'tags':
        campos.tags = [...new Set([...(campos.tags || []), ...v.split(',').map(x => x.trim()).filter(Boolean)])]
        break
      case 'created_at': {
        const f = fechaDe(v)
        if (f) campos.created_at = f; else extra[titulo] = v
        break
      }
      case 'notes':
        campos.notes = [campos.notes, aNotas.length > 1 ? `${titulo}: ${v}` : v].filter(Boolean).join('\n')
        break
      case 'instagram':
        campos.instagram = v.replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, '').replace(/^@+/, '').replace(/[/?#].*$/, '')
        break
      default:
        campos[campo] = campos[campo] ? `${campos[campo]} · ${v}` : v
    }
  }
  return { campos, extra, etapaSinEquivalente }
}

/** La clave de una fila: el correo y, si no hay, el teléfono. */
export function claveDe(campos) {
  if (campos.email) return `email:${campos.email}`
  const t = telDe(campos.phone) || telDe(campos.whatsapp)
  return t ? `tel:${t}` : null
}

const iguales = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/**
 * El plan de una pasada. No escribe nada.
 *
 * @param {object} p
 * @param {{titulos, registros}} p.tabla      la hoja ya leída (tablaDe)
 * @param {object[]} p.contactos              TODOS los contactos del perfil
 * @param {object} p.conf                     clients.config.crm_hoja
 * @param {{key,label}[]} p.stages            etapas del pipeline por defecto
 * @param {string} p.clientId
 * @param {Date} [p.ahora]
 * @returns {{ crear, actualizar, marcarFuera, iguales, avisos, resumen }}
 */
export function planificar({ tabla, contactos, conf, stages, clientId, ahora = new Date() }) {
  const hoja = String(conf.hoja)
  const vista = ahora.toISOString()
  const hoy = hoyMadrid(ahora)
  const { pares, faltan } = emparejarTitulos(conf.columnas, tabla.titulos)
  const avisos = []
  if (faltan.length) avisos.push(`Columnas de la config que ya no están en la hoja: ${faltan.map(t => `«${t}»`).join(', ')}.`)
  if (!pares.some(([, c]) => c === 'email' || c === 'phone' || c === 'whatsapp')) {
    throw new Error('Ninguna columna de la hoja da correo ni teléfono: sin eso no se puede saber qué fila es qué contacto. No se toca nada.')
  }

  // ── Las filas, cada una con su clave. Si una clave se repite, manda la
  //    última fila (la más reciente en una hoja que crece hacia abajo).
  const porClave = new Map()
  const sinClave = [], repetidas = []
  const etapasRaras = new Map()
  for (const r of tabla.registros) {
    const { campos, extra, etapaSinEquivalente } = camposDe(r.valores, pares, { etapas: conf.etapas, stages })
    if (etapaSinEquivalente) etapasRaras.set(etapaSinEquivalente, (etapasRaras.get(etapaSinEquivalente) || 0) + 1)
    const clave = claveDe(campos)
    if (!clave) { sinClave.push(r.fila); continue }
    if (porClave.has(clave)) repetidas.push(porClave.get(clave).fila)
    porClave.set(clave, { fila: r.fila, clave, campos, extra, huella: huellaDe(r.valores, tabla.titulos) })
  }
  if (sinClave.length) avisos.push(`${sinClave.length} fila(s) sin correo ni teléfono válidos, no se pasan: ${resumenFilas(sinClave)}.`)
  if (repetidas.length) avisos.push(`${repetidas.length} fila(s) repiten correo o teléfono de una fila de más abajo; manda la de abajo. Filas ignoradas: ${resumenFilas(repetidas)}.`)
  for (const [t, n] of etapasRaras) avisos.push(`Etapa «${t}» sin equivalente en el pipeline (${n} fila/s): se deja la etapa que tenga en HELM.`)

  // ── Índices de lo que ya hay en HELM.
  const enlazados = new Map() // clave → contacto ya ligado a esa fila de ESTA hoja
  const porEmail = new Map(), porTel = new Map()
  const meter = (m, k, c) => { if (!m.has(k)) m.set(k, []); m.get(k).push(c) }
  for (const c of contactos) {
    const h = c.custom_fields?.hoja
    if (h && String(h.hoja) === hoja && h.clave && !enlazados.has(h.clave)) enlazados.set(h.clave, c)
    const e = emailDe(c.email); if (e) meter(porEmail, e, c)
    for (const t of new Set([telDe(c.phone), telDe(c.whatsapp)])) if (t) meter(porTel, t, c)
  }

  // Un contacto solo puede ser de UNA fila. Primero se reparten los que ya
  // estaban ligados; después, por correo o teléfono, entre los que quedan.
  const ocupados = new Set()
  const destino = new Map() // clave de fila → contacto
  for (const k of porClave.keys()) {
    const c = enlazados.get(k)
    if (c) { destino.set(k, c); ocupados.add(c.id) }
  }
  const libre = (lista) => (lista || [])
    .filter(c => !ocupados.has(c.id) && !(c.custom_fields?.hoja && String(c.custom_fields.hoja.hoja) === hoja && porClave.has(c.custom_fields.hoja.clave)))
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))[0]
  for (const [k, f] of porClave) {
    if (destino.has(k)) continue
    const c = (f.campos.email && libre(porEmail.get(f.campos.email)))
      || libre(porTel.get(telDe(f.campos.phone)))
      || libre(porTel.get(telDe(f.campos.whatsapp)))
    if (c) { destino.set(k, c); ocupados.add(c.id) }
  }

  const primeraEtapa = stages[0]?.key || 'lead'
  const crear = [], actualizar = []
  let sinCambios = 0
  for (const [k, f] of porClave) {
    const meta = { hoja, pestana: String(conf.pestana ?? ''), clave: k, fila: f.fila, huella: f.huella, vista, columnas: f.extra }
    const c = destino.get(k)

    if (!c) {
      const { created_at: alta, ...campos } = f.campos
      const fila = {
        client_id: clientId,
        ...campos,
        name: campos.name || campos.email || campos.phone || campos.whatsapp,
        status: campos.status || primeraEtapa,
        source: campos.source || conf.origen || ORIGEN_POR_DEFECTO,
        tags: campos.tags || [],
        custom_fields: { hoja: meta },
        updated_at: vista,
      }
      // La fecha de la hoja solo si es de otro día: un lead de hoy entra con la
      // hora real, como cualquier lead nuevo (y avisa como cualquier lead nuevo).
      const historico = Boolean(alta && alta.dia !== hoy && alta.iso < vista)
      if (historico) fila.created_at = alta.iso
      crear.push({ fila: f.fila, clave: k, historico, datos: fila })
      continue
    }

    const h = c.custom_fields?.hoja
    const mismaFila = h && String(h.hoja) === hoja && h.clave === k
    if (mismaFila && h.huella === f.huella && !h.fuera) { sinCambios++; continue }

    const cambios = {}
    for (const [campo, v] of Object.entries(f.campos)) {
      if (campo === 'created_at') continue
      if (campo === 'tags') {
        const union = [...new Set([...(Array.isArray(c.tags) ? c.tags : []), ...v])]
        if (!iguales(union, c.tags)) cambios.tags = union
        continue
      }
      if (campo === 'deal_value' ? Number(c.deal_value) !== v : !iguales(c[campo], v)) cambios[campo] = v
    }
    const { fuera: _vuelveALaHoja, ...resto } = h || {}
    const patch = { ...cambios, custom_fields: { ...(c.custom_fields || {}), hoja: { ...resto, ...meta } } }
    if (Object.keys(cambios).length) patch.updated_at = vista
    actualizar.push({
      id: c.id, fila: f.fila, clave: k,
      enlazaAhora: !mismaFila,
      campos: Object.keys(cambios),
      etapa: cambios.status ? { de: c.status, a: cambios.status } : null,
      historico: Boolean(f.campos.created_at && f.campos.created_at.dia !== hoy),
      patch,
    })
  }

  // Contactos que vinieron de esta hoja y ya no están en ella: se quedan en
  // HELM (no se borra nada que no se pida); solo se apunta desde cuándo faltan.
  const marcarFuera = []
  for (const [k, c] of enlazados) {
    if (porClave.has(k) || ocupados.has(c.id) || c.custom_fields.hoja.fuera) continue
    marcarFuera.push({ id: c.id, patch: { custom_fields: { ...c.custom_fields, hoja: { ...c.custom_fields.hoja, fuera: vista } } } })
  }

  return {
    crear, actualizar, marcarFuera, iguales: sinCambios, avisos,
    resumen: {
      filas: tabla.registros.length,
      conClave: porClave.size,
      nuevos: crear.length,
      actualizados: actualizar.length,
      enlazadosAhora: actualizar.filter(a => a.enlazaAhora).length,
      iguales: sinCambios,
      fuera: marcarFuera.length,
      sinClave: sinClave.length,
      repetidas: repetidas.length,
    },
  }
}

/** «3, 7, 12… (+40)»: números de fila, nunca datos. */
function resumenFilas(filas) {
  const v = filas.slice(0, 12).join(', ')
  return filas.length > 12 ? `${v}… (+${filas.length - 12})` : v
}
