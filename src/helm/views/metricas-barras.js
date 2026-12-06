// HELM — Las barras de «Visitas por publicación» del Informe de contenido.
//
// Una barra por pieza se lee bien hasta un centenar largo. Una cuenta que
// publica quince reels al día junta más de trescientas en seis meses, y a un
// píxel por barra ya no se ve nada. A partir de TOPE_PIEZAS las piezas se
// juntan por el día en que se publicaron; si aun así salen demasiadas barras,
// por semana, y luego por mes. Cada barra junta suma las visitas de sus piezas,
// así que entre todas siguen dando el total de arriba.
//
// Sin React ni recharts: solo cuentas, para poder probarlas (tests/metricas-ig.test.js).

export const TOPE_PIEZAS = 120
const TOPE_BARRAS = 120
const DIA_MS = 86_400_000

const aFecha = (dia) => new Date(`${dia}T12:00:00Z`)
const aDia = (fecha) => fecha.toISOString().slice(0, 10)
const masDias = (dia, n) => aDia(new Date(aFecha(dia).getTime() + n * DIA_MS))
// El lunes de la semana de un día.
const lunesDe = (dia) => masDias(dia, -((aFecha(dia).getUTCDay() + 6) % 7))
const mesDe = (dia) => `${dia.slice(0, 7)}-01`
const mesSiguiente = (dia) => {
  const f = aFecha(dia)
  return aDia(new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 1, 12)))
}

const TRAMOS = {
  dia: { inicio: (d) => d, siguiente: (d) => masDias(d, 1) },
  semana: { inicio: lunesDe, siguiente: (d) => masDias(d, 7) },
  mes: { inicio: mesDe, siguiente: mesSiguiente },
}

export const mediana = (xs) => {
  const o = xs.filter(x => x != null).sort((a, b) => a - b)
  if (!o.length) return null
  const m = Math.floor(o.length / 2)
  return o.length % 2 ? o[m] : Math.round(((o[m - 1] + o[m]) / 2) * 10) / 10
}

/** Por qué se juntan estas piezas: 'pieza' (no se juntan), 'dia', 'semana' o 'mes'. */
export function tramoDe(piezas) {
  if (piezas.length <= TOPE_PIEZAS) return 'pieza'
  const dias = piezas.map(p => p.fecha).filter(Boolean).sort()
  if (!dias.length) return 'pieza'
  const total = Math.round((aFecha(dias.at(-1)) - aFecha(dias[0])) / DIA_MS) + 1
  if (total <= TOPE_BARRAS) return 'dia'
  if (Math.ceil(total / 7) <= TOPE_BARRAS) return 'semana'
  return 'mes'
}

/**
 * Las barras de la gráfica, de la más antigua a la más reciente.
 *
 * @param {object[]} piezas     las publicaciones del informe (de la más reciente atrás)
 * @param {number} medianaPieza la mediana de visitas por pieza (resumen.mediana_visitas)
 * @returns {{por:string, barras:object[], referencia:number|null}}
 *   por 'pieza': cada barra es una pieza y la referencia es la mediana por pieza.
 *   por 'dia' | 'semana' | 'mes': cada barra es { desde, hasta, piezas, visitas, mejor }
 *   (los tramos sin publicaciones salen vacíos, para que el eje sea el calendario)
 *   y la referencia es la mediana de los tramos que tienen alguna.
 */
export function barrasDe(piezas, medianaPieza = null) {
  const por = tramoDe(piezas)
  if (por === 'pieza') {
    return { por, barras: [...piezas].reverse().map((p, i) => ({ ...p, i })), referencia: medianaPieza }
  }
  const { inicio, siguiente } = TRAMOS[por]
  const conFecha = piezas.filter(p => p.fecha)
  const grupos = new Map()
  for (const p of conFecha) {
    const k = inicio(p.fecha)
    const g = grupos.get(k) || { piezas: 0, visitas: 0, mejor: null }
    g.piezas += 1
    g.visitas += Number(p.visitas) || 0
    if (!g.mejor || (Number(p.visitas) || 0) > g.mejor.visitas) g.mejor = { titulo: p.titulo, visitas: Number(p.visitas) || 0, url: p.url }
    grupos.set(k, g)
  }
  const claves = [...grupos.keys()].sort()
  const barras = []
  for (let k = claves[0]; k <= claves.at(-1); k = siguiente(k)) {
    const g = grupos.get(k) || { piezas: 0, visitas: 0, mejor: null }
    barras.push({ i: barras.length, desde: k, hasta: masDias(siguiente(k), -1), ...g })
  }
  return { por, barras, referencia: mediana(barras.filter(b => b.piezas > 0).map(b => b.visitas)) }
}
