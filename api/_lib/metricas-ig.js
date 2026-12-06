// HELM — Resincronización de las métricas de Instagram, sola y a menudo.
//
// Desde las 6:00 de Madrid y cada HELM_METRICAS_CADA_H horas (3 por defecto:
// 6, 9, 12, 15, 18 y 21 h), se bajan de Meta las métricas
// de TODAS las cuentas de Instagram conectadas (cada fila de user_integrations
// del servicio 'instagram' con token), para que el «Informe de contenido» y las
// estrategias del roadmap trabajen siempre con datos frescos. La primera del
// día repasa todas las piezas guardadas de cada cuenta; las demás, las últimas
// 90 (ver sincronizaMetricas).
//
// Corre dentro del worker (scripts/agents-worker.mjs) como trabajo de tipo
// 'metricas'. Es idempotente por tramo (la clave lleva la fecha y el tramo) y no depende de
// que el perfil tenga el equipo de agentes encendido: sincroniza toda cuenta
// conectada, la use un agente o no. De paso, `sincronizar` deja la foto de los
// seguidores del día (helm_ig_seguidores), que es el histórico del Estudio de
// contenido: la guarda api/instagram.js, igual que al pulsar «Sincronizar» y al
// conectar la cuenta.
import { supabase } from '../lib/supabase.js'
import { sincronizar as sincronizarIg } from '../instagram.js'
import { getIgConfig } from './instagram.js'
import { diaMadrid, horaMadrid } from './equipo.js'

// Las cuentas con Instagram conectado hoy. Se enumeran por la tabla de
// integraciones y NO por el slug del perfil: hay un lío conocido entre
// 'silvestre' y 'alexsilvestre', y así no se queda ninguna fuera.
async function cuentasConectadas() {
  const { data, error } = await supabase
    .from('user_integrations')
    .select('client_id, config, enabled')
    .eq('service', 'instagram')
    .is('member_id', null)
  if (error) throw error
  return (data || [])
    .filter(r => r.enabled !== false && r.config?.token)
    .map(r => r.client_id)
}

const CADA_H = Math.min(24, Math.max(1, Number(process.env.HELM_METRICAS_CADA_H) || 3))

// Un perfil al que Meta le ha cancelado el permiso fallaba igual en cada tramo
// (seis errores al día hasta que alguien lo reconectase). Si su última sync
// falló por eso hace menos de 20 h, no se encola: se prueba una vez al día, y
// en cuanto lo reconectan vuelve solo al ritmo normal. Del aviso al perfil se
// encarga el worker (api/_lib/salud-agentes.js).
const HORAS_SIN_PERMISO = 20
export async function sinPermisoDeInstagram() {
  const desde = new Date(Date.now() - HORAS_SIN_PERMISO * 3600_000).toISOString()
  const { data, error } = await supabase.from('agent_jobs').select('payload')
    .eq('tipo', 'metricas').eq('estado', 'error').gte('acabado_en', desde)
    .like('error', 'Meta ha cancelado el permiso de Instagram%')
  if (error) return new Set() // sin saberlo, se encola como siempre
  return new Set((data || []).map(j => j.payload?.clientId).filter(Boolean))
}

/**
 * Lo que mira el worker cada minuto: a partir de las 6:00 de Madrid encola, una
 * vez por tramo de CADA_H horas, la resincronización de métricas de cada cuenta
 * conectada. La clave lleva la fecha y el tramo, así que revisarlo cada minuto
 * solo encola la primera vez de cada tramo. Nadie tiene que sincronizar a mano.
 */
export async function miraMetricas() {
  const hora = horaMadrid()
  if (hora < 6) return
  const tramo = Math.floor((hora - 6) / CADA_H)
  const sinPermiso = await sinPermisoDeInstagram()
  const clientes = (await cuentasConectadas()).filter(id => !sinPermiso.has(id))
  if (!clientes.length) return
  const hoy = diaMadrid()
  const filas = clientes.map((clientId) => ({
    tipo: 'metricas',
    payload: { clientId },
    clave: `metricas:${clientId}:${hoy}:${tramo}`,
    estado: 'pendiente',
    max_intentos: 2, // un reintento: Meta da 429/5xx pasajeros de vez en cuando
    correr_tras: new Date().toISOString(),
  }))
  const { error } = await supabase
    .from('agent_jobs')
    .upsert(filas, { onConflict: 'clave', ignoreDuplicates: true })
  if (error) throw new Error(`No se pudo encolar la sync de métricas: ${error.message}`)
}

/** ¿Ya se han repasado hoy (día de Madrid) todas las piezas de este perfil? */
async function completaDeHoy(clientId) {
  const t = Date.parse((await getIgConfig(supabase, clientId))?.config?.lastFullSyncAt || '')
  return Number.isFinite(t) && diaMadrid(new Date(t)) === diaMadrid()
}

/**
 * El trabajo en sí: baja de Instagram las últimas piezas de un perfil y las
 * guarda en helm_ig_media (lo hace `sincronizar`, que arma su propio token,
 * usa el cliente service-role y apunta los seguidores del día). Devuelve el
 * parte para que quede en el log.
 *
 * La primera sincronización de cada día (y la que se pide con `completa`, que
 * es el botón «Poner al día todas» del Informe) repasa TODAS las piezas
 * guardadas, no solo las últimas 90: las antiguas siguen sumando visitas, y un
 * perfil que publica mucho las saca de las 90 en pocos días. El resto del día,
 * las últimas 90, que es donde se mueven las cifras.
 */
export async function sincronizaMetricas(job) {
  const clientId = job?.payload?.clientId
  if (!clientId) throw new Error('metricas: falta clientId en el trabajo')
  const completa = Boolean(job.payload.completa) || !(await completaDeHoy(clientId))
  return sincronizarIg(clientId, 90, { completa })
}
