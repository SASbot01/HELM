// HELM — seguimiento de leads en el pipeline (lo pidió Nico, cold caller de
// WebSeller): cuándo se tocó cada lead por última vez, ordenar las columnas por
// esa fecha y el semáforo de cualificación que se marca después de llamar.
//
// Funciones puras: sin React ni base, para poder probarlas (tests/crm-seguimiento).

// ── Última actualización ────────────────────────────────────────────────────
// El panel escribe updated_at al mover de etapa o subetapa, al guardar la ficha
// y al marcar el semáforo; last_activity_at, al registrar una actividad (que no
// toca updated_at). La más reciente de las dos es «la última vez que alguien
// hizo algo con este lead». created_at solo si no hay ninguna.
const ms = (v) => {
  if (!v) return null
  const t = new Date(v).getTime()
  return Number.isFinite(t) ? t : null
}

export function ultimaActualizacion(c) {
  const a = ms(c?.updated_at)
  const b = ms(c?.last_activity_at)
  if (a != null || b != null) return Math.max(a ?? -Infinity, b ?? -Infinity)
  return ms(c?.created_at)
}

// «hoy 12:40», «ayer», «hace 5 días»… Por días de calendario (hora de este
// navegador), no por bloques de 24 h: algo de anoche a las 23:00 es «ayer»
// aunque sean las 8 de la mañana.
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic']
const dosCifras = (n) => String(n).padStart(2, '0')
const inicioDia = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

export function haceCuanto(t, ahora = Date.now()) {
  if (t == null || !Number.isFinite(t)) return ''
  const d = new Date(t)
  const hoy = new Date(ahora)
  const dias = Math.round((inicioDia(hoy) - inicioDia(d)) / 86400000)
  // Futuro (reloj adelantado en otro equipo): se trata como hoy.
  if (dias <= 0) return `hoy ${dosCifras(d.getHours())}:${dosCifras(d.getMinutes())}`
  if (dias === 1) return 'ayer'
  if (dias < 30) return `hace ${dias} días`
  const fecha = `${d.getDate()} ${MESES[d.getMonth()]}`
  return d.getFullYear() === hoy.getFullYear() ? fecha : `${fecha} ${d.getFullYear()}`
}

// Para el title de la tarjeta: la fecha completa.
export function fechaCompleta(t) {
  if (t == null || !Number.isFinite(t)) return ''
  const d = new Date(t)
  return `${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}, ${dosCifras(d.getHours())}:${dosCifras(d.getMinutes())}`
}

// ── Orden de las columnas ───────────────────────────────────────────────────
// 'llegada' es el orden de siempre (created_at descendente, tal como vienen):
// en WebSeller los leads nuevos se reparten mezclando sectores sobre esas
// fechas, así que no se toca salvo que se pida otro.
export const ORDENES = [
  { key: 'llegada', label: 'Orden de llegada', corto: 'Orden de llegada' },
  { key: 'antiguos', label: 'Sin tocar hace más tiempo primero', corto: 'Más antiguos primero' },
  { key: 'recientes', label: 'Tocados hace menos primero', corto: 'Más recientes primero' },
]
export const ordenValido = (k) => (ORDENES.some(o => o.key === k) ? k : 'llegada')
export const siguienteOrden = (k) => {
  const i = ORDENES.findIndex(o => o.key === ordenValido(k))
  return ORDENES[(i + 1) % ORDENES.length].key
}

// Devuelve una copia ordenada (estable: a igual fecha, el orden de llegada).
export function ordenarPorActualizacion(lista, orden) {
  if (!Array.isArray(lista)) return lista
  if (orden !== 'antiguos' && orden !== 'recientes') return lista
  const signo = orden === 'antiguos' ? 1 : -1
  return lista
    .map((r, i) => ({ r, i, t: ultimaActualizacion(r) }))
    .sort((a, b) => {
      // Sin fecha, al final en los dos sentidos.
      if (a.t == null || b.t == null) return (a.t == null) - (b.t == null) || a.i - b.i
      return (a.t - b.t) * signo || a.i - b.i
    })
    .map(x => x.r)
}

// ── Semáforo de cualificación ───────────────────────────────────────────────
// crm_contacts.cualificacion (migración 142): 'rojo' | 'amarillo' | 'verde' |
// null (sin marcar).
export const SEMAFORO = [
  { key: 'rojo', label: 'No cualificado' },
  { key: 'amarillo', label: 'Dudoso' },
  { key: 'verde', label: 'Cualificado' },
]
export const semaforoDe = (c) => SEMAFORO.find(s => s.key === c?.cualificacion) || null
