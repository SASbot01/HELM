// HELM — La salud de los agentes.
//
// El worker (scripts/agents-worker.mjs) trataba todos los fallos igual: tres
// intentos, a `error` y una línea en el log. Con la clave de Claude revocada
// eso fueron semanas de director, noticias y redacción fallando cada mañana
// sin que nadie se enterase; con un Instagram desconectado, ocho errores al
// día por perfil. Aquí está lo que faltaba:
//
//   · clasifica(err, job) — qué fallo es pasajero (se reintenta), cuál no
//     tiene arreglo sin una persona (no se reintenta y se avisa UNA vez) y
//     cuál es solo «ahora no» (se aplaza sin gastar intento).
//   · el corte de Claude — con la clave mala o la cuenta sin saldo, lo
//     programado deja de encolarse (se retoma solo al volver) y se sondea
//     cada hora con una petición de un token.
//   · conTope — ningún trabajo corre para siempre: con un solo worker, uno
//     colgado para la cola entera.
//   · el estado del worker en un fichero, para que el panel lo enseñe
//     (api/agentes-ruta.js) sin tabla nueva.
//
// Sin estado en la base: el corte vive en memoria (cambiar la clave ya exige
// reiniciar el worker) y los avisos no se repiten por la `clave` de
// helm_notificaciones.
import { readFile, writeFile, rename } from 'node:fs/promises'
import path from 'node:path'
import { notificar } from './notificar.js'
import { TRABAJOS, TOPE_POR_DEFECTO_MIN } from './agentes/registro.js'

// ── Qué fallo es ────────────────────────────────────────────────────────────

const TXT_CLAVE = /clave de Anthropic no es válida|invalid x-api-key|authentication_error/i
const TXT_SALDO = /credit balance is too low/i
const TXT_IG = /^Meta ha cancelado el permiso de Instagram|Error validating access token/i
const DIAS_MAX_APLAZADO = 7

/**
 * @returns {{ causa: string|null, permanente: boolean, aplazarMin: number }}
 *   `causa` es la que se avisa (null: un fallo corriente). `permanente`: no se
 *   reintenta. `aplazarMin`: vuelve a la cola pasados esos minutos, sin gastar
 *   intento.
 */
export function clasifica(err, job = {}) {
  const msg = String(err?.message || err || '')
  if (err?.tope) return { causa: 'tope', permanente: false, aplazarMin: 0 }
  if (err?.aplazarMin > 0) {
    // Aplazar no es para siempre: pasada una semana es un fallo y se ve.
    const dias = (Date.now() - new Date(job.created_at || Date.now()).getTime()) / 86_400_000
    if (dias < DIAS_MAX_APLAZADO) return { causa: null, permanente: false, aplazarMin: Math.min(24 * 60, Math.round(err.aplazarMin)) }
    return { causa: null, permanente: true, aplazarMin: 0 }
  }
  if (TXT_SALDO.test(msg)) return { causa: 'claude-saldo', permanente: true, aplazarMin: 0 }
  if (TXT_CLAVE.test(msg)) return { causa: 'claude-clave', permanente: true, aplazarMin: 0 }
  if (TXT_IG.test(msg)) return { causa: 'ig-permiso', permanente: true, aplazarMin: 0 }
  if (/^Tipo de trabajo desconocido/.test(msg)) return { causa: null, permanente: true, aplazarMin: 0 }
  // 402: la agencia de ese perfil no tiene créditos de HELM. Reintentar no los pone.
  if (err?.statusCode === 402 || err?.permanente === true) return { causa: err?.causa || null, permanente: true, aplazarMin: 0 }
  return { causa: null, permanente: false, aplazarMin: 0 }
}

/** Un error que dice «ahora no»: el trabajo vuelve a la cola sin gastar intento. */
export function aplazado(mensaje, minutos = 30) {
  const e = new Error(mensaje)
  e.aplazarMin = minutos
  return e
}

// ── El corte de Claude ──────────────────────────────────────────────────────

// Dos cosas distintas. El CORTE es por algo que no se arregla solo (la clave,
// el saldo): dura hasta que una sonda conteste bien. El RESPIRO es por algo
// pasajero (límite de peticiones, Anthropic caído): unos minutos y se vuelve a
// intentar sin preguntar.
const CADA_SONDA_MS = 60 * 60_000
const claude = { cortado: false, causa: null, desde: 0, sondeado: 0, motivo: '', respiroHasta: 0 }

export const claudeCortado = () => claude.cortado
export const claudeDisponible = () => !claude.cortado && Date.now() >= claude.respiroHasta
export const estadoClaude = () => ({ ...claude })

/** Unos minutos sin llamar a Claude tras un fallo pasajero. */
export function respiroClaude(minutos) {
  claude.respiroHasta = Math.max(claude.respiroHasta, Date.now() + minutos * 60_000)
}

/** Para las pruebas. */
export function olvidaClaude() {
  Object.assign(claude, { cortado: false, causa: null, desde: 0, sondeado: 0, motivo: '', respiroHasta: 0 })
}

/** Corta Claude por una causa permanente. → true si esta llamada lo ha cortado. */
export function cortaClaude(causa, motivo = '') {
  if (causa !== 'claude-clave' && causa !== 'claude-saldo') return false
  const nuevo = !claude.cortado
  Object.assign(claude, { cortado: true, causa, motivo: String(motivo).slice(0, 200), sondeado: Date.now(), ...(nuevo ? { desde: Date.now() } : {}) })
  return nuevo
}

/**
 * Una petición de un token: lo único que distingue «la clave vale» de «la
 * clave vale pero la cuenta no tiene saldo» (consultar el modelo no lo ve).
 * → 'ok' | 'claude-clave' | 'claude-saldo' | 'no-se' (red, 429, 5xx: no dice nada).
 */
export async function sondaClaude({ apiKey, model = 'claude-haiku-4-5', fetchImpl = fetch } = {}) {
  if (!apiKey) return 'claude-clave'
  try {
    const r = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: 1, messages: [{ role: 'user', content: 'ok' }] }),
      signal: AbortSignal.timeout(20_000),
    })
    if (r.ok) return 'ok'
    if (r.status === 401 || r.status === 403) return 'claude-clave'
    const cuerpo = await r.text().catch(() => '')
    if (TXT_SALDO.test(cuerpo)) return 'claude-saldo'
    return 'no-se'
  } catch {
    return 'no-se'
  }
}

/**
 * Con Claude cortado, cada hora se vuelve a probar. → true si acaba de volver.
 * Sin cortar no hace nada (ni gasta): quien lo corta es el fallo de un trabajo.
 */
export async function revisaClaude({ apiKey, model, fetchImpl, cadaMs = CADA_SONDA_MS } = {}) {
  if (!claude.cortado || Date.now() - claude.sondeado < cadaMs) return false
  claude.sondeado = Date.now()
  const r = await sondaClaude({ apiKey, model, fetchImpl })
  if (r === 'ok') { olvidaClaude(); return true }
  if (r !== 'no-se') claude.causa = r
  return false
}

// ── El tope de cada trabajo ─────────────────────────────────────────────────

// En minutos. El de cada tipo está en el registro (agentes/registro.js); lo que
// no esté allí, una hora. Se cambian con HELM_TOPES_MIN="transcribir=90,…".
export function topeMin(tipo, env = process.env.HELM_TOPES_MIN) {
  for (const par of String(env || '').split(',')) {
    const [k, v] = par.split('=').map(s => s.trim())
    if (k === tipo && Number(v) >= 1) return Number(v)
  }
  return TRABAJOS[tipo]?.topeMin || TOPE_POR_DEFECTO_MIN
}

/** La promesa, o un error con `.tope` si pasa de `ms`. La promesa NO se cancela: quien llama decide. */
export function conTope(promesa, ms, etiqueta = 'el trabajo') {
  let reloj
  const tope = new Promise((_, ko) => {
    reloj = setTimeout(() => {
      const e = new Error(`${etiqueta} lleva más de ${Math.round(ms / 60_000)} min: se da por colgado`)
      e.tope = true
      ko(e)
    }, ms)
  })
  return Promise.race([promesa, tope]).finally(() => clearTimeout(reloj))
}

// ── Avisar, una vez ─────────────────────────────────────────────────────────

let perfilCasa // undefined: sin mirar; null: no hay

/**
 * El perfil de la casa de la plataforma: a quien se avisa de lo que es de HELM
 * y no de un perfil (la clave de Claude, un trabajo colgado).
 */
export async function perfilDeAvisos(db) {
  if (process.env.HELM_PERFIL_AVISOS) return process.env.HELM_PERFIL_AVISOS
  if (perfilCasa !== undefined) return perfilCasa
  const { data: sa, error } = await db.from('superadmins').select('agencia_id').eq('plataforma', true).eq('active', true).not('agencia_id', 'is', null).limit(1)
  if (error) return null // sin apuntar: se vuelve a mirar
  const agenciaId = sa?.[0]?.agencia_id
  if (!agenciaId) { perfilCasa = null; return null }
  const { data: ag } = await db.from('agencias').select('perfil_casa_id').eq('id', agenciaId).maybeSingle()
  perfilCasa = ag?.perfil_casa_id || null
  return perfilCasa
}

const AVISOS = {
  'claude-clave': () => ({
    titulo: 'Agentes parados: la clave de Claude no vale',
    cuerpo: 'Anthropic rechaza la clave de HELM (AGENTS_ANTHROPIC_KEY). Hasta cambiarla no corren el director, las noticias, la redacción, el radar ni los estudios. Lo programado no se encola y se retoma solo cuando vuelva; se prueba cada hora.',
    cadaHoras: 24,
  }),
  'claude-saldo': () => ({
    titulo: 'Agentes parados: la cuenta de Anthropic no tiene saldo',
    cuerpo: 'Anthropic rechaza las peticiones por falta de saldo. Hasta recargar no corren el director, las noticias, la redacción, el radar ni los estudios. Lo programado no se encola y se retoma solo cuando vuelva; se prueba cada hora.',
    cadaHoras: 24,
  }),
  'ig-permiso': () => ({
    deperfil: true, nivel: 'aviso', destino: 'ajustes',
    titulo: 'Instagram desconectado: las métricas no se actualizan',
    cuerpo: 'Meta ha cancelado el permiso de Instagram de este perfil. Vuelve a conectarlo en Ajustes → Integraciones → Instagram. Hasta entonces se prueba una vez al día en vez de cada pocas horas.',
    cadaHoras: 7 * 24,
  }),
  tope: (job, msg) => ({
    titulo: `Un trabajo de «${job.tipo}» se colgó`,
    cuerpo: `${msg} El worker se reinicia solo para soltar la cola${job.intentos < job.max_intentos ? ' y el trabajo se reintenta' : ''}.`,
    clave: `agentes:tope:${job.tipo}`, cadaHoras: 6,
  }),
}

/**
 * Avisa de una causa (campana + Telegram del perfil y de su agencia), como
 * mucho una vez por ventana. Nunca lanza. → el id de la notificación o null.
 */
export async function avisaCausa(db, causa, job = {}, msg = '') {
  try {
    const a = AVISOS[causa]?.(job, msg)
    if (!a) return null
    const clientId = a.deperfil ? job.payload?.clientId : await perfilDeAvisos(db)
    if (!clientId) return null
    return await notificar(db, clientId, {
      tipo: 'agentes', nivel: a.nivel || 'error', titulo: a.titulo, cuerpo: a.cuerpo, destino: a.destino || null,
      clave: a.clave || `agentes:${causa}`, cadaHoras: a.cadaHoras, meta: { causa, tipo: job.tipo || null },
    })
  } catch (e) {
    console.warn('[salud-agentes] no pude avisar:', e?.message || e)
    return null
  }
}

// ── El estado del worker, a la vista ────────────────────────────────────────

export const FICHERO_ESTADO = path.join(process.env.AGENTS_DIR || '/home/s4sf/helm-agents', 'estado-worker.json')

/** Lo escribe el worker (entero y de golpe: rename). Nunca lanza. */
export async function escribeEstado(estado, fichero = FICHERO_ESTADO) {
  try {
    const tmp = `${fichero}.tmp`
    await writeFile(tmp, JSON.stringify({ ...estado, en: new Date().toISOString() }))
    await rename(tmp, fichero)
  } catch { /* sin disco no hay estado; el worker sigue */ }
}

/** Lo lee el panel. → el estado con `vivo` (escrito hace menos de `frescoMs`), o null. */
export async function leeEstado(fichero = FICHERO_ESTADO, frescoMs = 3 * 60_000) {
  try {
    const e = JSON.parse(await readFile(fichero, 'utf8'))
    return { ...e, vivo: Date.now() - new Date(e.en).getTime() < frescoMs }
  } catch {
    return null
  }
}
