// HELM — El registro de trabajos: los tipos que pasan por la cola (agent_jobs).
//
// Estaba repartido en tres sitios que había que acordarse de tocar a la vez: el
// reparto de `coge()` en el worker, los topes de salud-agentes.js y el mapa de
// /helm-agentsroute. Ahora cada tipo se apunta aquí una vez, con:
//
//   carril   en qué orden se coge (ver CARRILES)
//   topeMin  cuánto puede tardar antes de darse por colgado
//   claude   true: sin Claude no corre · 'espera': se aplaza hasta que vuelva
//
// Lo que ejecuta cada tipo se enchufa en el worker (PASOS), que al arrancar
// comprueba que no le falte ni le sobre ninguno.

// Con un solo worker, el orden es lo único que separa lo urgente de lo que
// puede esperar. Dentro de cada carril, por orden de llegada.
export const CARRILES = [
  { id: 'ahora', nombre: 'Ahora', que: 'Hay alguien delante mirando una barra de progreso.' },
  { id: 'dia', nombre: 'Del día', que: 'Lo programado y lo pedido a mano: pocos trabajos y cortos. No esperan a que se vacíe el corpus.' },
  { id: 'fondo', nombre: 'De fondo', que: 'El corpus de reels: muchos trabajos y largos. Corren cuando no hay otra cosa.' },
]

export const TRABAJOS = {
  'editor-render':     { carril: 'ahora', topeMin: 120 },

  noticias:            { carril: 'dia', topeMin: 15, claude: true },
  articulo:            { carril: 'dia', topeMin: 25, claude: true },
  equipo:              { carril: 'dia', topeMin: 30, claude: true },
  avatar:              { carril: 'dia', topeMin: 15, claude: true },
  radar:               { carril: 'dia', topeMin: 15, claude: true },
  'estudio-contenido': { carril: 'dia', topeMin: 30, claude: true },
  estudiar:            { carril: 'dia', topeMin: 20, claude: true },
  metricas:            { carril: 'dia', topeMin: 15 },
  departamentos:       { carril: 'dia', topeMin: 90 },
  'ad-estudio':        { carril: 'dia', topeMin: 20 },
  'web-estudio':       { carril: 'dia', topeMin: 30 },

  descargar:           { carril: 'fondo', topeMin: 15 },
  transcribir:         { carril: 'fondo', topeMin: 50 },
  etiquetar:           { carril: 'fondo', topeMin: 40, claude: 'espera' },
}

// Los topes son holgados a propósito (el doble o más de lo peor que se ha visto
// acabar bien): son la red para un trabajo colgado, no un cronómetro.
export const TOPE_POR_DEFECTO_MIN = 60

export const tipos = () => Object.keys(TRABAJOS)
export const tiposDe = (carril) => tipos().filter(t => TRABAJOS[t].carril === carril)
/** El carril de un tipo. Lo que no esté apuntado va al fondo: no se cuela delante de nada. */
export const carrilDe = (tipo) => TRABAJOS[tipo]?.carril || 'fondo'

/**
 * Lo que no cuadra entre el registro y lo que el worker sabe ejecutar.
 * → lista de frases; vacía si todo cuadra.
 */
export function descuadres(pasos) {
  const de = Object.keys(pasos || {})
  const malos = []
  for (const t of tipos()) if (typeof pasos?.[t] !== 'function') malos.push(`«${t}» está en el registro y el worker no sabe ejecutarlo`)
  for (const t of de) if (!TRABAJOS[t]) malos.push(`el worker ejecuta «${t}» y no está en el registro`)
  for (const t of tipos()) {
    const { carril, topeMin } = TRABAJOS[t]
    if (!CARRILES.some(c => c.id === carril)) malos.push(`«${t}» va por un carril que no existe: ${carril}`)
    if (!(topeMin >= 1)) malos.push(`«${t}» no tiene tope`)
  }
  return malos
}
