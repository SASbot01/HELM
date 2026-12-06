// HELM — licencias de agencia.
//
// Modelo (nov-2026): una agencia paga 97 €/año y ESO le da acceso a HELM. No
// hay créditos ni cobro por uso; la IA la pone la propia agencia con su clave
// (ver claveClaudeDeAgencia en ./creditos.js).
//
// Una licencia pertenece a una AGENCIA y tiene `vence_at`. Una agencia tiene
// ACCESO si:
//   · es de la casa (agencias.sin_cobro) — nunca se bloquea; o
//   · tiene una licencia `canjeada` cuyo `vence_at` está en el futuro (o es
//     nulo = sin caducidad, cortesías).
//
// La vía normal es el ENLACE DE PAGO de Stripe: al pagar, api/licencia-pago.js
// da un código (codigoDePago) con el que la agencia se registra (reservarCodigo
// + atarCodigo en api/register.js) o renueva desde el panel (canjearCodigo).
// Los 12 meses cuentan desde el canje. Las cortesías son códigos que genera la
// plataforma (api/plataforma.js) y se usan igual. Queda también el cobro con
// Checkout desde el panel (api/creditos.js, action=licencia → activarLicencia).
//
// FAIL-OPEN a propósito: si la tabla aún no existe (migración sin aplicar) o la
// base falla, se da la agencia por ACTIVA. Nunca se deja a nadie fuera por un
// fallo nuestro — el bloqueo solo puede venir de una licencia vencida de verdad.
import { randomInt } from 'node:crypto'
import { supabase } from '../lib/supabase.js'

export const PRECIO_LICENCIA_EUR = Number(process.env.HELM_LICENCIA_EUR || 97)
export const MESES_LICENCIA = Math.max(1, Math.floor(Number(process.env.HELM_LICENCIA_MESES || 12)))

function falla(msg, code = 400) {
  const e = new Error(msg)
  e.statusCode = code
  return e
}

// La tabla/columna todavía no existe (migración sin aplicar) u otro fallo de
// esquema: no debe tumbar el acceso.
const sinTabla = (error) =>
  ['42P01', 'PGRST205', '42703', 'PGRST204'].includes(error?.code) ||
  /relation .* does not exist|could not find the table|column .* does not exist/i.test(error?.message || '')

// Estado de la licencia recordado unos segundos: se mira en cada arranque del panel.
const cache = new Map() // agenciaId -> { info, exp }
export function olvidarLicencia(agenciaId) {
  if (agenciaId) cache.delete(agenciaId)
  else cache.clear()
}

/** La licencia canjeada más lejana de la agencia (la que da el acceso), o null. */
async function licenciaVigente(agenciaId) {
  const { data, error } = await supabase.from('licenses')
    .select('id, vence_at, estado, referencia')
    .eq('agencia_id', agenciaId).eq('estado', 'canjeada')
    .order('vence_at', { ascending: false, nullsFirst: false })
    .limit(1).maybeSingle()
  if (error) throw error
  return data || null
}

/**
 * ¿Tiene la agencia acceso? { activa, venceAt, motivo }.
 *   motivo: 'casa' (sin_cobro) | 'licencia' | 'vencida' | 'sin-licencia' |
 *           'sin-tabla' | 'error-fail-open' | 'sin-agencia'
 * Las de la casa (sin_cobro) y los fallos de base dan activa=true.
 */
export async function licenciaActivaDeAgencia(agenciaId) {
  if (!agenciaId) return { activa: false, venceAt: null, motivo: 'sin-agencia' }
  const visto = cache.get(agenciaId)
  if (visto && visto.exp > Date.now()) return visto.info

  let info
  try {
    const { data: ag, error: eAg } = await supabase.from('agencias')
      .select('sin_cobro').eq('id', agenciaId).maybeSingle()
    if (eAg) throw eAg
    if (ag?.sin_cobro) {
      info = { activa: true, venceAt: null, motivo: 'casa' }
    } else {
      const lic = await licenciaVigente(agenciaId)
      const vence = lic?.vence_at ? new Date(lic.vence_at) : null
      const activa = Boolean(lic) && (vence == null || vence.getTime() > Date.now())
      info = { activa, venceAt: lic?.vence_at || null, motivo: activa ? 'licencia' : (lic ? 'vencida' : 'sin-licencia') }
    }
  } catch (err) {
    if (sinTabla(err)) info = { activa: true, venceAt: null, motivo: 'sin-tabla' }
    else {
      console.error('[licencias] no se pudo leer la licencia; se da por activa:', err?.message || err)
      info = { activa: true, venceAt: null, motivo: 'error-fail-open' }
    }
  }
  cache.set(agenciaId, { info, exp: Date.now() + 30_000 })
  return info
}

/**
 * Activa o renueva la licencia de una agencia: suma `meses` a partir de HOY o
 * del vencimiento vigente (lo que sea mayor), de modo que renovar antes de
 * tiempo no pierde días. Idempotente por `referencia` (id de sesión de Stripe):
 * con la misma referencia no se renueva dos veces aunque lleguen la vuelta del
 * navegador y el webhook. Devuelve { venceAt } o la fila ya existente.
 */
export async function activarLicencia(agenciaId, { meses = MESES_LICENCIA, referencia = null, origen = 'stripe', nota = '', redeemedBy = '' } = {}) {
  if (!agenciaId) throw falla('Falta la agencia', 400)

  // Idempotencia: si ya se aplicó esta referencia, no se vuelve a sumar.
  if (referencia) {
    const { data: ya, error } = await supabase.from('licenses')
      .select('id, vence_at').eq('referencia', referencia).maybeSingle()
    if (!error && ya) return { venceAt: ya.vence_at, idempotente: true }
  }

  const actual = await licenciaVigente(agenciaId)
  const ahora = new Date()
  const vigente = actual?.vence_at ? new Date(actual.vence_at) : null
  const base = vigente && vigente > ahora ? vigente : ahora
  const vence = new Date(base)
  vence.setMonth(vence.getMonth() + meses)
  const venceAt = vence.toISOString()

  // Siempre una fila nueva (la vigente es la de vencimiento más lejano): así
  // cada pago guarda su propia referencia y ninguna se pisa.
  const { error } = await supabase.from('licenses').insert({
    estado: 'canjeada', agencia_id: agenciaId, vence_at: venceAt,
    referencia: referencia || null, redeemed_by: redeemedBy || null,
    redeemed_at: ahora.toISOString(), nota: nota || '', created_by: origen,
  })
  if (error) throw error
  olvidarLicencia(agenciaId)
  return { venceAt }
}

/**
 * Canjea un código de cortesía (HELM-XXXX-…): lo reclama de forma atómica
 * (update … where estado='disponible') y lo ata a la agencia. Si el código no
 * traía `vence_at`, se le da 1 año desde hoy. Devuelve el estado de la licencia.
 */
export async function canjearCodigo(agenciaId, code, { redeemedBy = '' } = {}) {
  if (!agenciaId) throw falla('Falta la agencia', 400)
  const codigo = normalizaCodigo(code)
  if (!codigo) throw falla('Falta el código', 400)

  const { data: lic, error } = await supabase.from('licenses')
    .update({ estado: 'canjeada', agencia_id: agenciaId, redeemed_by: redeemedBy || null, redeemed_at: new Date().toISOString() })
    .eq('estado', 'disponible').eq('code', codigo)
    .select('id, vence_at').maybeSingle()
  if (error) throw error
  if (!lic) throw falla('Código no válido o ya utilizado', 403)

  if (!lic.vence_at) {
    // Doce meses desde hoy o desde lo que le quede a la licencia vigente (lo
    // que sea mayor): renovar antes de tiempo no hace perder días.
    const vigente = await licenciaVigenteSalvo(agenciaId, lic.id)
    const ahora = new Date()
    const base = vigente?.vence_at && new Date(vigente.vence_at) > ahora ? new Date(vigente.vence_at) : ahora
    const vence = new Date(base)
    vence.setMonth(vence.getMonth() + MESES_LICENCIA)
    await supabase.from('licenses').update({ vence_at: vence.toISOString() }).eq('id', lic.id)
  }
  olvidarLicencia(agenciaId)
  return licenciaActivaDeAgencia(agenciaId)
}

// La licencia canjeada más lejana de la agencia, sin contar `salvoId` (la que
// se está canjeando ahora).
async function licenciaVigenteSalvo(agenciaId, salvoId) {
  const { data } = await supabase.from('licenses')
    .select('id, vence_at').eq('agencia_id', agenciaId).eq('estado', 'canjeada').neq('id', salvoId)
    .order('vence_at', { ascending: false, nullsFirst: false }).limit(1).maybeSingle()
  return data || null
}

// ── Códigos de licencia ─────────────────────────────────────────────────────
// HELM-XXXX-XXXX-XXXX, sin letras que se confundan (0/O, 1/I).
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export function nuevoCodigo() {
  const bloque = () => Array.from({ length: 4 }, () => ALFABETO[randomInt(ALFABETO.length)]).join('')
  return `HELM-${bloque()}-${bloque()}-${bloque()}`
}
export const normalizaCodigo = (code) => String(code || '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 64)

/**
 * El código que da un pago del enlace de Stripe. Uno por sesión de pago
 * (`referencia` = id de la sesión, único): si la página se recarga, sale el
 * mismo código. Queda «disponible» hasta que se canjea al crear la cuenta o
 * desde el panel; los 12 meses empiezan a contar al canjearlo.
 */
export async function codigoDePago(sesionId, { email = '', agencia = '' } = {}) {
  const { data: ya, error } = await supabase.from('licenses')
    .select('code, estado').eq('referencia', sesionId).maybeSingle()
  if (error) throw error
  if (ya?.code) return { code: ya.code, estado: ya.estado, nuevo: false }
  const nota = ['Pago con el enlace de Stripe', email, agencia].filter(Boolean).join(' · ').slice(0, 200)
  for (let intento = 0; intento < 3; intento++) {
    const code = nuevoCodigo()
    const { data, error: e } = await supabase.from('licenses')
      .insert({ code, estado: 'disponible', nota, created_by: 'stripe-enlace', referencia: sesionId })
      .select('code, estado').single()
    if (!e) return { code: data.code, estado: data.estado, nuevo: true }
    if (e.code !== '23505') throw e
    // Choque: o la misma sesión entró a la vez (se devuelve la suya) o, muy
    // raro, el código ya existía (se prueba otro).
    const { data: otra } = await supabase.from('licenses').select('code, estado').eq('referencia', sesionId).maybeSingle()
    if (otra?.code) return { code: otra.code, estado: otra.estado, nuevo: false }
  }
  throw falla('No se pudo crear el código. Prueba otra vez.', 500)
}

/**
 * Para el alta: reserva el código ANTES de crear la agencia (nadie más puede
 * usarlo mientras tanto). Devuelve el id de la licencia o lanza 403.
 */
export async function reservarCodigo(code, email = '') {
  const codigo = normalizaCodigo(code)
  if (!codigo) throw falla('Falta el código de licencia', 400)
  const { data, error } = await supabase.from('licenses')
    .update({ estado: 'canjeada', redeemed_by: email || null, redeemed_at: new Date().toISOString() })
    .eq('estado', 'disponible').eq('code', codigo).is('agencia_id', null)
    .select('id').maybeSingle()
  if (error) throw error
  if (!data) throw falla('Ese código de licencia no es válido o ya se ha usado', 403)
  return data.id
}
/** Si el alta falla después de reservar, el código vuelve a quedar libre. */
export async function soltarCodigo(licId) {
  if (!licId) return
  await supabase.from('licenses')
    .update({ estado: 'disponible', redeemed_by: null, redeemed_at: null, agencia_id: null })
    .eq('id', licId).is('agencia_id', null)
}
/** Ata el código reservado a la agencia recién creada y arranca sus 12 meses. */
export async function atarCodigo(licId, agenciaId) {
  const vence = new Date()
  vence.setMonth(vence.getMonth() + MESES_LICENCIA)
  const { error } = await supabase.from('licenses')
    .update({ agencia_id: agenciaId, vence_at: vence.toISOString() }).eq('id', licId)
  if (error) throw error
  olvidarLicencia(agenciaId)
  return { venceAt: vence.toISOString() }
}
