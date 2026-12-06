// HELM — Avisos de leads por WhatsApp (agencia Silvestre AI): lo que comparte
// api/whatsapp-avisos.js con el servicio aparte que mantiene la sesión de
// WhatsApp (~/helm-ops/whatsapp-avisos/servicio.mjs).
//
// El servicio escucha SOLO en 127.0.0.1:5191 y exige un secreto en la cabecera
// `x-avisos-secreto`. El secreto vive en ~/helm-ops/whatsapp-avisos/.env
// (WA_AVISOS_SECRETO) y HELM lo lee de ese mismo archivo, así no hay que
// copiarlo a .env.server ni reiniciar nada al cambiarlo. Nunca sale de aquí.
//
// Config: user_integrations del perfil de la casa (slug «silvestre»):
//   { service: 'whatsapp_avisos', enabled: <activo>,
//     config: { grupo: { id, nombre }, excluidos: [slugs] } }
// El cursor de leads ya vistos NO va aquí: es del servicio (su estado.json),
// para que HELM y el servicio nunca escriban la misma fila.
//
// Variables de entorno (todas opcionales):
//   WA_AVISOS_URL      → http://127.0.0.1:5191
//   WA_AVISOS_SECRETO  → si no, se lee de WA_AVISOS_ENV
//   WA_AVISOS_ENV      → ~/helm-ops/whatsapp-avisos/.env
//   WA_PERFIL_SLUG     → silvestre
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const SERVICIO = 'whatsapp_avisos'
export const EXCLUIDOS_DE_SERIE = ['web-seller']
export const PERFIL_CASA = () => (process.env.WA_PERFIL_SLUG || 'silvestre').trim()

const URL_SERVICIO = () => (process.env.WA_AVISOS_URL || 'http://127.0.0.1:5191').replace(/\/$/, '')
const ARCHIVO_ENV = () => process.env.WA_AVISOS_ENV || path.join(os.homedir(), 'helm-ops', 'whatsapp-avisos', '.env')

let secretoVisto = null // { valor, exp }
function secreto() {
  const delEntorno = (process.env.WA_AVISOS_SECRETO || '').trim()
  if (delEntorno) return delEntorno
  if (secretoVisto && secretoVisto.exp > Date.now()) return secretoVisto.valor
  let valor = ''
  try {
    const m = fs.readFileSync(ARCHIVO_ENV(), 'utf8').match(/^\s*WA_AVISOS_SECRETO\s*=\s*["']?([^"'\s]+)/m)
    valor = m ? m[1] : ''
  } catch { /* sin archivo: el servicio no está instalado */ }
  secretoVisto = { valor, exp: Date.now() + 60_000 }
  return valor
}

function fallo(mensaje, statusCode) {
  const e = new Error(mensaje)
  e.statusCode = statusCode
  return e
}

/**
 * Llamada al servicio local. Los errores salen ya en castellano y con un
 * código que no confunde al panel: un 401 del servicio (secreto que no
 * coincide) se devuelve como 502, que un 401 haría creer al navegador que
 * se le ha caducado la sesión de HELM.
 */
export async function llamarServicio(ruta, { method = 'GET', body, timeoutMs = 10_000 } = {}) {
  const s = secreto()
  if (!s) throw fallo('El servicio de avisos de WhatsApp no está instalado en el servidor.', 503)
  let r
  try {
    r = await fetch(`${URL_SERVICIO()}${ruta}`, {
      method,
      headers: { 'x-avisos-secreto': s, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch {
    throw fallo('El servicio de avisos de WhatsApp no está en marcha en el servidor.', 503)
  }
  const data = await r.json().catch(() => ({}))
  if (r.status === 401) throw fallo('HELM y el servicio de WhatsApp no comparten el mismo secreto.', 502)
  if (!r.ok) throw fallo(data?.error || `El servicio de WhatsApp respondió ${r.status}`, r.status >= 500 ? 502 : r.status)
  return data
}

/** El perfil de la casa (silvestre) con su agencia. */
export async function perfilCasa(supabase) {
  const { data, error } = await supabase.from('clients')
    .select('id, slug, name, agencia_id').eq('slug', PERFIL_CASA()).maybeSingle()
  if (error) throw error
  return data || null
}

export async function leerConfig(supabase, clientId) {
  const { data, error } = await supabase.from('user_integrations')
    .select('id, enabled, config, updated_at')
    .eq('client_id', clientId).eq('service', SERVICIO).is('member_id', null)
    .maybeSingle()
  if (error) throw error
  return data || null
}

export async function guardarConfig(supabase, clientId, config, enabled) {
  const previa = await leerConfig(supabase, clientId)
  // Se conservan las claves que la tarjeta no maneja (p. ej. `rutas`: grupo por perfil).
  const fila = { client_id: clientId, service: SERVICIO, config: { ...(previa?.config || {}), ...config }, enabled: Boolean(enabled), updated_at: new Date().toISOString() }
  const { error } = previa
    ? await supabase.from('user_integrations').update(fila).eq('id', previa.id)
    : await supabase.from('user_integrations').insert(fila)
  if (error) throw error
}

/** La config ya interpretada (lo mismo que hace el servicio en avisos.mjs). */
export function interpretarConfig(fila) {
  const cfg = fila?.config || {}
  const grupo = cfg.grupo && typeof cfg.grupo.id === 'string' && cfg.grupo.id.endsWith('@g.us')
    ? { id: cfg.grupo.id, nombre: String(cfg.grupo.nombre || '') } : null
  const excluidos = Array.isArray(cfg.excluidos) ? cfg.excluidos.map(String) : EXCLUIDOS_DE_SERIE
  return { activo: Boolean(fila?.enabled), grupo, excluidos }
}

/** Los perfiles de la agencia y si entran en los avisos (activos y no excluidos). */
export async function perfilesDeAgencia(supabase, agenciaId, excluidos) {
  const { data, error } = await supabase.from('clients')
    .select('id, slug, name, active').eq('agencia_id', agenciaId).order('name')
  if (error) throw error
  const fuera = new Set(excluidos || [])
  return (data || []).map(p => ({
    slug: p.slug, nombre: p.name || p.slug, activo: p.active !== false,
    incluido: p.active !== false && !fuera.has(p.slug),
  }))
}
