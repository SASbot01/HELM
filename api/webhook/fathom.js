// POST /api/webhook/fathom?perfil=<clientId>&cuenta=<n> — Fathom avisa de una
// grabación terminada (público: lo llama Fathom).
//
// Fathom manda la reunión entera (con transcript, resumen y tareas) pero no
// dice de qué usuario es: por eso cada cuenta conectada tiene su URL y su
// secreto (se crean juntos en api/fathom.js?action=link).
//
// La firma es la de Svix con otros nombres de cabecera (webhook-id,
// webhook-timestamp, webhook-signature): HMAC-SHA256 de «id.timestamp.cuerpo»
// con el secreto whsec_… decodificado. Se reutiliza firmaSvixValida, la misma
// que verifica a Resend (rechaza también lo que tenga más de 5 minutos).
//
// Respuestas: 200 guardada (o repetida), 400 petición rara, 401 firma mala,
// 404 cuenta que no existe, 5xx solo si falla guardar, para que Fathom lo
// reintente. El análisis va después de responder: Fathom no tiene que esperar
// al modelo.
import { firmaSvixValida } from '../_lib/email/webhook.js'
import { rateLimit, getClientIp } from '../_lib/auth.js'
import { cuentaFathom, guardaReunion } from '../_lib/fathom.js'
import { encolaAnalisis } from '../_lib/llamadas-estudio.js'

// La firma va sobre el cuerpo crudo: nada de parsearlo antes de verificar.
export const config = { api: { bodyParser: false } }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Avisos ya aplicados en este proceso: corta los reintentos seguidos sin ir a
// la base. El de verdad es la columna webhook_id (sobrevive a reinicios).
const vistos = new Map()
const VISTOS_MAX = 500
// Avisos que se están guardando ahora mismo: si Fathom reintenta el mismo
// mientras el primero sigue en la base, el segundo no lo aplica otra vez.
const enCurso = new Set()

async function cuerpoCrudo(req) {
  // scripts/api-server.mjs guarda los bytes tal cual llegaron en req.rawBody.
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody
  if (Buffer.isBuffer(req.body)) return req.body
  if (typeof req.body === 'string') return Buffer.from(req.body)
  if (req.body && typeof req.body === 'object') return null   // ya parseado: la firma no cuadraría
  const trozos = []
  for await (const t of req) trozos.push(t)
  return Buffer.concat(trozos)
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const clientId = String(req.query?.perfil || '')
  const cuenta = String(req.query?.cuenta ?? '')
  if (!UUID.test(clientId) || !/^\d{1,3}$/.test(cuenta)) return res.status(400).json({ error: 'Faltan el perfil o la cuenta' })
  // Antes de tocar la base: es público y cada petición haría una consulta.
  // Por IP y perfil (Fathom manda desde pocas IPs para todos los perfiles; un
  // tope solo por IP frenaría los avisos legítimos de otros). Un 429 hace que
  // Fathom lo reintente más tarde.
  const gate = rateLimit({ key: `fathom-wh:${getClientIp(req)}:${clientId}`, max: 60, windowMs: 60_000 })
  if (!gate.ok) return res.status(429).json({ error: 'Demasiadas peticiones' })

  let fila
  try {
    fila = await cuentaFathom(clientId, cuenta)
  } catch (err) {
    console.error('[fathom-webhook] leer cuenta', err?.message || err)
    return res.status(500).json({ error: 'Error interno' })
  }
  const secreto = fila?.enabled !== false ? fila?.config?.webhookSecret : null
  if (!secreto) return res.status(404).json({ error: 'Cuenta desconocida' })

  const h = req.headers || {}
  const id = String(h['webhook-id'] || '')
  const crudo = await cuerpoCrudo(req)
  if (!crudo || !firmaSvixValida({ secreto, id, timestamp: h['webhook-timestamp'], firma: h['webhook-signature'], cuerpo: crudo })) {
    return res.status(401).json({ error: 'Firma no válida' })
  }
  const claveVisto = `${clientId}:${cuenta}:${id}`
  if (vistos.has(claveVisto)) return res.status(200).json({ ok: true, duplicado: true })

  let reunion
  try { reunion = JSON.parse(crudo.toString('utf8')) } catch { return res.status(400).json({ error: 'JSON no válido' }) }
  if (reunion?.recording_id == null) return res.status(400).json({ error: 'Falta recording_id' })

  if (enCurso.has(claveVisto)) return res.status(200).json({ ok: true, duplicado: true })
  enCurso.add(claveVisto)
  let r
  try {
    r = await guardaReunion(clientId, Number(cuenta), reunion, { webhookId: id })
  } catch (err) {
    // Un 5xx hace que Fathom lo reintente más tarde, que es lo que se quiere.
    console.error('[fathom-webhook] guardar', err?.message || err)
    return res.status(500).json({ error: 'No se pudo guardar' })
  } finally {
    enCurso.delete(claveVisto)
  }
  vistos.set(claveVisto, Date.now())
  if (vistos.size > VISTOS_MAX) vistos.delete(vistos.keys().next().value)

  res.status(200).json({ ok: true, id: r.id, tipo: r.tipo, duplicado: Boolean(r.duplicado) })
  if (r.analizar) encolaAnalisis(r.id, clientId)
}
