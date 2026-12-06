// HELM — la licencia anual se compra con un enlace de pago de Stripe.
//
// El enlace (Payment Link) vive en la cuenta de Stripe SOLO de HELM y, al
// pagar, Stripe devuelve al cliente a:
//   https://helmm.app/licencia?pago={CHECKOUT_SESSION_ID}
// Esa página pregunta aquí por la sesión. No nos fiamos del navegador: con la
// clave de HELM se le pregunta a Stripe si esa sesión está pagada y, si lo
// está, se da un código de licencia (HELM-XXXX-XXXX-XXXX). Con ese código la
// agencia se registra en /registro, o lo canjea desde el panel si ya tenía
// cuenta. Recargar la página da el mismo código: hay uno por sesión de pago.
//
//   GET ?action=enlace           → { enlace, precio }   (lo que pinta la web)
//   GET ?pago=cs_live_…          → { code, email, agencia, estado }
//
// Variables (en .env.server):
//   HELM_CREDITOS_STRIPE_KEY        clave de la cuenta de HELM (basta una
//                                   restringida con «Checkout Sessions: leer»).
//                                   NUNCA la compartida: por ahí cobran otros
//                                   negocios y un pago suyo no puede dar licencia.
//   HELM_LICENCIA_ENLACE_PAGO       https://buy.stripe.com/…  (el enlace)
//   HELM_LICENCIA_PLINK             plink_…  (opcional, recomendado: solo las
//                                   sesiones de ESE enlace dan código)
import { applyCors, rateLimit, getClientIp, writeAudit } from './_lib/auth.js'
import { codigoDePago, PRECIO_LICENCIA_EUR } from './_lib/licencias.js'

const STRIPE = 'https://api.stripe.com/v1'
const SESION = /^cs_(live|test)_[A-Za-z0-9]{10,200}$/

export const enlacePago = () => {
  const u = String(process.env.HELM_LICENCIA_ENLACE_PAGO || '').trim()
  return /^https:\/\/(buy\.stripe\.com|checkout\.stripe\.com)\//.test(u) ? u : ''
}

function falla(msg, code = 400) {
  const e = new Error(msg)
  e.statusCode = code
  return e
}

/** ¿Esta sesión de Stripe paga una licencia? Lanza con el motivo si no. */
export function pagoDeLicencia(s, env = process.env) {
  if (s?.status !== 'complete' || s?.payment_status !== 'paid') {
    throw falla('El pago todavía no está confirmado. Si acabas de pagar, espera unos segundos y recarga.', 409)
  }
  const plink = String(env.HELM_LICENCIA_PLINK || '').trim()
  if (plink) {
    if (s.payment_link !== plink) throw falla('Este pago no es de la licencia de HELM', 403)
  } else {
    // Sin el id del enlace, al menos que sea el precio de la licencia en euros.
    const precio = Number(env.HELM_LICENCIA_EUR || PRECIO_LICENCIA_EUR)
    if (String(s.currency || '').toLowerCase() !== 'eur' || Number(s.amount_total || 0) < Math.round(precio * 100)) {
      throw falla('Este pago no es de la licencia de HELM', 403)
    }
  }
  const email = String(s.customer_details?.email || s.customer_email || '').trim().toLowerCase().slice(0, 200)
  // Si el enlace pide el nombre de la agencia (campo personalizado), se usa
  // para rellenar el registro.
  const campo = (s.custom_fields || []).find(c => /agencia|empresa|negocio|company/i.test(`${c.key} ${c.label?.custom || ''}`))
  const agencia = String(campo?.text?.value || campo?.dropdown?.value || '').trim().slice(0, 80)
  return { email, agencia }
}

async function sesionDeStripe(id) {
  const clave = process.env.HELM_CREDITOS_STRIPE_KEY || ''
  if (!clave) throw falla('Los pagos todavía no están configurados. Escríbenos y te damos tu código a mano.', 503)
  const r = await fetch(`${STRIPE}/checkout/sessions/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${clave}` },
  })
  const j = await r.json().catch(() => ({}))
  if (r.status === 404 || j?.error?.code === 'resource_missing') throw falla('No encontramos ese pago', 404)
  if (!r.ok) {
    console.error('[licencia-pago] Stripe', r.status, j?.error?.message)
    throw falla('No pudimos comprobar el pago con Stripe. Prueba en un minuto.', 502)
  }
  return j
}

export default async function handler(req, res) {
  applyCors(req, res)
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  res.setHeader('Cache-Control', 'no-store')

  if (req.query.action === 'enlace') {
    return res.status(200).json({ enlace: enlacePago() || null, precio: PRECIO_LICENCIA_EUR })
  }

  const id = String(req.query.pago || '')
  if (!SESION.test(id)) return res.status(400).json({ error: 'Falta el pago o no es válido' })

  const gate = rateLimit({ key: `licencia-pago:${getClientIp(req)}`, max: 20, windowMs: 10 * 60_000 })
  if (!gate.ok) {
    res.setHeader('Retry-After', String(gate.retryAfter))
    return res.status(429).json({ error: 'Demasiados intentos. Prueba en unos minutos.' })
  }

  try {
    const s = await sesionDeStripe(id)
    const { email, agencia } = pagoDeLicencia(s)
    const lic = await codigoDePago(s.id, { email, agencia })
    if (lic.nuevo) {
      await writeAudit({
        action: 'licencia.pago', actor: { email, role: 'publico' }, req, statusCode: 200,
        metadata: { sesion: s.id, email, agencia },
      }).catch(() => {})
    }
    return res.status(200).json({ code: lic.code, estado: lic.estado, email, agencia })
  } catch (err) {
    const code = err?.statusCode || 500
    if (code >= 500 && code !== 502 && code !== 503) console.error('[licencia-pago]', err)
    return res.status(code).json({ error: code >= 500 && code !== 502 && code !== 503 ? 'Error del servidor' : err.message })
  }
}
