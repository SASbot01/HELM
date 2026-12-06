// HELM — CRM · vistas inteligentes: listas que se calculan solas, con contador.
//
// En vez de que cada comercial se fabrique la lista del día a ojo («¿a quién no
// he llamado?», «¿quién tiene cita hoy?»), el tablero las trae hechas encima de
// las columnas. Pulsar una filtra el tablero y la lista. El número de cada una
// se ve siempre: lo que está a cero no hace falta mirarlo.
//
// Funciones puras (sin React ni base): reciben los contactos del pipeline, el
// significado de sus etapas (mapaEtapas de ./fases.js), las citas y las ventas.
import { ultimaActualizacion } from './seguimiento.js'

const digitsOf = (v) => String(v || '').replace(/\D/g, '')

const DIA = 86_400_000
const inicioDia = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }

// Últimos 9 dígitos: así +34 600 11 22 33 y 600112233 son el mismo teléfono.
export const telClave = (v) => {
  const d = digitsOf(v)
  return d.length >= 9 ? d.slice(-9) : ''
}

// Pinta de prueba: «prueba», «test», «ejemplo», teléfonos de mentira
// (666666666, 600000000, 123456789…) o correos de ejemplo.
const RE_PRUEBA = /\b(prueba|pruebas|test|testing|ejemplo|demo|borrar|fake|asdf|qwerty)\b/i
export function pareceDePrueba(c) {
  if (RE_PRUEBA.test(c?.name || '') || RE_PRUEBA.test(c?.company || '')) return 'nombre de prueba'
  const email = String(c?.email || '').toLowerCase()
  if (/@(example|ejemplo|test|prueba)\.|^(test|prueba|ejemplo)[+@]/.test(email)) return 'correo de prueba'
  const tel = digitsOf(c?.phone || c?.whatsapp)
  if (tel) {
    const t = tel.slice(-9)
    if (/^(\d)\1{6,}$/.test(t) || /^(\d)\1{3,}0+$/.test(t) || /123456789|987654321|000000/.test(tel)) return 'teléfono de prueba'
  }
  return null
}

/** Grupos de duplicados por teléfono o correo: id → { motivo, con: [nombres] }. */
export function duplicados(contactos) {
  const porTel = new Map()
  const porMail = new Map()
  for (const c of contactos || []) {
    const t = telClave(c.phone) || telClave(c.whatsapp)
    if (t) porTel.set(t, [...(porTel.get(t) || []), c])
    const m = String(c.email || '').trim().toLowerCase()
    if (m) porMail.set(m, [...(porMail.get(m) || []), c])
  }
  const out = new Map()
  const marca = (grupo, motivo) => {
    if (grupo.length < 2) return
    for (const c of grupo) {
      if (out.has(c.id)) continue
      out.set(c.id, { motivo, con: grupo.filter(x => x.id !== c.id).map(x => x.name) })
    }
  }
  for (const g of porTel.values()) marca(g, 'mismo teléfono')
  for (const g of porMail.values()) marca(g, 'mismo correo')
  return out
}

/** Nombres de las personas que llevan un lead (responsable y sus tres papeles). */
export const papelesDe = (c) => [c?.assigned_to, c?.assigned_cold_caller, c?.assigned_setter, c?.assigned_closer]
  .map(v => String(v || '').trim()).filter(Boolean)

/**
 * Las vistas, en el orden en que se enseñan. `cuenta` decide si un contacto
 * entra; `ctx` trae lo que hace falta: { etapas (Map), citasPorContacto,
 * ventasPorContacto, dupes, ahora, yo }.
 */
export const VISTAS = [
  { key: 'todos', label: 'Todos', desc: 'Todos los contactos del pipeline' },
  {
    key: 'mios', label: 'Míos', soloConPersona: true,
    desc: 'Los que llevas tú: responsable, caller, setter o closer',
    cuenta: (c, x) => Boolean(x.yo) && papelesDe(c).some(n => mismaPersona(n, x.yo)),
  },
  {
    key: 'hoy', label: 'Para hoy', tono: 'azul',
    desc: 'Con la próxima acción para hoy o ya vencida',
    cuenta: (c, x) => abierto(c, x) && c.proxima_accion_at && new Date(c.proxima_accion_at).getTime() < inicioDia(x.ahora) + DIA,
  },
  {
    key: 'nuevos', label: 'Nuevos hoy', tono: 'verde',
    desc: 'Entraron hoy',
    cuenta: (c, x) => c.created_at && new Date(c.created_at).getTime() >= inicioDia(x.ahora),
  },
  {
    key: 'sin_tocar', label: 'Sin tocar +24 h', tono: 'naranja',
    desc: 'Abiertos sin ningún movimiento en más de un día',
    cuenta: (c, x) => abierto(c, x) && (x.ahora - (ultimaActualizacion(c) || 0)) > DIA,
  },
  {
    key: 'citas', label: 'Citas hoy y mañana', tono: 'indigo',
    desc: 'Con una cita agendada para hoy o mañana',
    cuenta: (c, x) => (x.citasPorContacto.get(c.id) || []).some(k => k.status === 'agendada'
      && new Date(k.starts_at).getTime() >= inicioDia(x.ahora)
      && new Date(k.starts_at).getTime() < inicioDia(x.ahora) + 2 * DIA),
  },
  {
    key: 'sin_resultado', label: 'Cita sin resultado', tono: 'naranja',
    desc: 'La cita ya pasó y nadie apuntó qué pasó',
    cuenta: (c, x) => (x.citasPorContacto.get(c.id) || []).some(k => citaSinResultado(k, x.ahora)),
  },
  {
    key: 'no_show', label: 'No shows', tono: 'rojo',
    desc: 'Su última cita fue un no-show',
    cuenta: (c, x) => {
      const ks = (x.citasPorContacto.get(c.id) || []).filter(k => k.status !== 'cancelada')
      return ks.length > 0 && ks[0].status === 'no_show'
    },
  },
  {
    key: 'hot', label: 'HOT +7 días', tono: 'rojo',
    desc: 'Interesados o con cita, sin tocar en más de una semana',
    cuenta: (c, x) => ['interesado', 'demo_agendada', 'demo_hecha', 'negociacion'].includes(faseDe(c, x))
      && (x.ahora - (ultimaActualizacion(c) || 0)) > 7 * DIA,
  },
  {
    key: 'nurture', label: 'Nurture +30 días', tono: 'gris',
    desc: 'En seguimiento y sin tocar en más de un mes',
    cuenta: (c, x) => abierto(c, x) && faseDe(c, x) !== 'entrada'
      && (x.ahora - (ultimaActualizacion(c) || 0)) > 30 * DIA,
  },
  {
    key: 'ganados_mes', label: 'Ganados del mes', tono: 'verde',
    desc: 'Con una venta este mes o movidos a ganado este mes',
    cuenta: (c, x) => {
      const mes = new Date(x.ahora); mes.setDate(1); mes.setHours(0, 0, 0, 0)
      const ventas = x.ventasPorContacto.get(c.id) || []
      if (ventas.some(v => v.date && new Date(`${v.date}T12:00:00`).getTime() >= mes.getTime())) return true
      return tipoDe(c, x) === 'ganada' && c.updated_at && new Date(c.updated_at).getTime() >= mes.getTime()
    },
  },
  {
    key: 'sin_venta', label: 'Ganados sin venta', tono: 'naranja',
    desc: 'En una etapa ganada pero sin venta registrada',
    cuenta: (c, x) => tipoDe(c, x) === 'ganada' && !(x.ventasPorContacto.get(c.id) || []).length,
  },
  {
    key: 'revisar', label: 'Pruebas y duplicados', tono: 'gris',
    desc: 'Fichas de prueba o repetidas por teléfono o correo, para limpiar',
    cuenta: (c, x) => Boolean(pareceDePrueba(c) || x.dupes.has(c.id)),
  },
]

const quita = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
export const mismaPersona = (a, b) => quita(a) && quita(a) === quita(b)

function faseDe(c, x) { return x.etapas.get(x.etapaDe(c))?.fase || null }
function tipoDe(c, x) { return x.etapas.get(x.etapaDe(c))?.tipo || 'abierta' }
function abierto(c, x) { return tipoDe(c, x) === 'abierta' }

export const citaSinResultado = (k, ahora = Date.now()) => k?.status === 'agendada'
  && k.starts_at && new Date(k.ends_at || k.starts_at).getTime() + 30 * 60_000 < ahora

/**
 * Cuenta cada vista y devuelve también qué contactos entran en la elegida.
 * Las vistas a cero no se esconden (salvo «Míos» sin persona): saber que hay
 * 0 sin tocar también es información.
 */
export function calculaVistas(contactos, ctx) {
  const x = { ahora: Date.now(), ...ctx }
  const cuentas = {}
  for (const v of VISTAS) {
    if (!v.cuenta) { cuentas[v.key] = contactos.length; continue }
    if (v.soloConPersona && !x.yo) continue
    let n = 0
    for (const c of contactos) if (v.cuenta(c, x)) n++
    cuentas[v.key] = n
  }
  return cuentas
}

export function filtraVista(contactos, key, ctx) {
  const v = VISTAS.find(z => z.key === key)
  if (!v || !v.cuenta) return contactos
  const x = { ahora: Date.now(), ...ctx }
  return contactos.filter(c => v.cuenta(c, x))
}

/** Índices por contacto: sus citas (la más reciente primero) y sus ventas. */
export function indexaPorContacto(citas = [], ventas = [], contactos = []) {
  const citasPorContacto = new Map()
  for (const k of [...citas].sort((a, b) => String(b.starts_at).localeCompare(String(a.starts_at)))) {
    if (!k.contact_id) continue
    citasPorContacto.set(k.contact_id, [...(citasPorContacto.get(k.contact_id) || []), k])
  }
  // Las ventas viejas no traen contact_id: se cruzan por el nombre, igual que
  // la facturación de la ficha.
  const porNombre = new Map()
  for (const c of contactos) {
    const n = String(c.name || '').trim().toLowerCase()
    if (n && !porNombre.has(n)) porNombre.set(n, c.id)
  }
  const ventasPorContacto = new Map()
  for (const v of ventas) {
    const id = v.contact_id || porNombre.get(String(v.client_name || '').trim().toLowerCase())
    if (!id) continue
    ventasPorContacto.set(id, [...(ventasPorContacto.get(id) || []), v])
  }
  return { citasPorContacto, ventasPorContacto }
}
