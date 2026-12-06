// HELM — La cola de los agentes (agent_jobs): coger, cerrar, fallar y encolar.
//
// Sale del worker para poder probarse sin arrancarlo. No sabe qué hace cada
// trabajo: solo en qué orden se cogen y qué pasa con uno que falla.
//
// Un solo worker a la vez. El reparto no usa bloqueo de fila porque no hace
// falta: si algún día corren dos, hay que cambiar `coge()` por un
// SELECT ... FOR UPDATE SKIP LOCKED en una función de Postgres.
import { CARRILES, tiposDe } from './registro.js'
import { clasifica } from '../salud-agentes.js'

export const ESPERA_REINTENTO_MS = 60_000 // lo que espera un trabajo que ha fallado, por intento

const ahora = () => new Date().toISOString()

export function creaCola({ db, log = () => {} }) {
  const pendientes = () => db.from('agent_jobs')
    .select('*')
    .eq('estado', 'pendiente')
    .lte('correr_tras', ahora())
    .order('created_at', { ascending: true })
    .limit(1)

  /** El siguiente trabajo, ya marcado «corriendo», o null. Por carriles; al final, lo que quede. */
  async function coge() {
    let data = null
    let error = null
    for (const carril of CARRILES.slice(0, -1)) {
      ({ data, error } = await pendientes().in('tipo', tiposDe(carril.id)))
      if (error || data?.length) break
    }
    // El último carril no filtra: ahí cae también un tipo que nadie conozca,
    // que tiene que cogerse para fallar a la vista y no quedarse pendiente.
    if (!error && !data?.length) ({ data, error } = await pendientes())
    if (error) { log('error leyendo la cola:', error.message); return null }
    const job = data?.[0]
    if (!job) return null

    const { data: cogido, error: e2 } = await db.from('agent_jobs')
      .update({ estado: 'corriendo', intentos: job.intentos + 1, empezado_en: ahora() })
      .eq('id', job.id).eq('estado', 'pendiente')   // no lo cojas si otro se adelantó
      .select().maybeSingle()
    if (e2) { log('error cogiendo el trabajo:', e2.message); return null }
    return cogido || null
  }

  async function hecho(job) {
    await db.from('agent_jobs')
      .update({ estado: 'hecho', acabado_en: ahora(), error: '' })
      .eq('id', job.id)
  }

  /**
   * Apunta el fallo y decide qué pasa con el trabajo.
   * → { msg, causa, permanente, aplazadoMin, agotado }. `agotado`: ya no se
   *   reintenta; lo que haya que recoger detrás (el audio, el reel) es de quien llama.
   */
  async function fallo(job, err) {
    const msg = String(err?.message || err).slice(0, 600)
    const { causa, permanente, aplazarMin } = clasifica(err, job)
    // «Ahora no» no es un fallo: vuelve a la cola más tarde y no gasta intento.
    if (aplazarMin) {
      await db.from('agent_jobs').update({
        estado: 'pendiente', error: msg, intentos: Math.max(0, job.intentos - 1),
        correr_tras: new Date(Date.now() + aplazarMin * 60_000).toISOString(),
      }).eq('id', job.id)
      log(`… ${job.tipo} aplazado ${aplazarMin} min:`, msg)
      return { msg, causa: null, permanente: false, aplazadoMin: aplazarMin, agotado: false }
    }
    // Lo que no se arregla solo (clave revocada, permiso cancelado) no se
    // reintenta: repetirlo solo llena la cola de errores iguales.
    const agotado = permanente || job.intentos >= job.max_intentos
    await db.from('agent_jobs').update({
      estado: agotado ? 'error' : 'pendiente',
      error: msg,
      acabado_en: agotado ? ahora() : null,
      // Espera creciente entre intentos: si falla por algo pasajero (la red, el
      // sitio que va lento), reintentar de inmediato solo gasta.
      correr_tras: agotado ? ahora()
        : new Date(Date.now() + ESPERA_REINTENTO_MS * job.intentos).toISOString(),
    }).eq('id', job.id)
    log(`✗ ${job.tipo} (intento ${job.intentos}/${job.max_intentos}${permanente ? ', sin reintento' : ''}):`, msg)
    return { msg, causa, permanente, aplazadoMin: 0, agotado }
  }

  // `turno`: el created_at del trabajo que lo encola. El siguiente paso de un
  // reel hereda su sitio en la cola: si no, un reel que se pidió primero
  // esperaría a transcribirse detrás de todo lo que entró después.
  async function encola(tipo, payload, clave, turno = null) {
    await db.from('agent_jobs').upsert(
      { tipo, payload, clave, estado: 'pendiente', correr_tras: ahora(), ...(turno ? { created_at: turno } : {}) },
      { onConflict: 'clave', ignoreDuplicates: true },
    )
  }

  // Solo hay un worker: lo que figure «corriendo» al arrancar se quedó a medias
  // porque el anterior murió (systemd lo mata si tarda en parar). Si no se
  // devuelve a la cola, ese trabajo no lo vuelve a coger nadie. → cuántos.
  async function sueltaHuerfanos() {
    const { data } = await db.from('agent_jobs')
      .update({ estado: 'pendiente', correr_tras: ahora() }).eq('estado', 'corriendo').select('id')
    return data?.length || 0
  }

  return { coge, hecho, fallo, encola, sueltaHuerfanos }
}
