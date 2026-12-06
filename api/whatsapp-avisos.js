// HELM — Avisos de leads por WhatsApp para la agencia Silvestre AI.
//
// Petición de Alex (27-nov-2026): un QR para conectar su WhatsApp y que cada
// lead nuevo del CRM de cualquier perfil de Silvestre AI (menos web-seller)
// salte a un grupo de WhatsApp.
//
// La sesión de WhatsApp y la vigilancia de crm_contacts las lleva un servicio
// aparte (~/helm-ops/whatsapp-avisos/servicio.mjs, en 127.0.0.1:5191). Esto
// es solo la puerta desde el panel: enseña el estado y el QR, lista los
// grupos y guarda la config en user_integrations del perfil de la casa.
//
//   GET  ?action=estado      → { servicio, config, perfiles }
//   GET  ?action=grupos      → { grupos: [{ id, nombre, participantes }] }
//   POST ?action=guardar     { grupo: {id}|null, activo, excluidos: [slugs] }
//   POST ?action=prueba      { grupo? } → mensaje de prueba al grupo (o al guardado)
//   POST ?action=desconectar → cierra la sesión de WhatsApp y apaga los avisos
//
// Quién: solo quien administra la agencia del perfil de la casa (sus
// superadmins) o la plataforma. Un acceso de cliente o de equipo, nunca, ni
// siquiera del propio perfil silvestre: lo que sale por aquí son los datos de
// contacto de los leads de TODOS los perfiles de la agencia.
//
// El secreto del servicio y las credenciales de WhatsApp no salen nunca de
// aquí: al navegador solo llegan el estado, el QR (mientras espera) y la config.
import { supabase } from './lib/supabase.js'
import { applyCors, rateLimit, getClientIp, validateAuth, writeAudit } from './_lib/auth.js'
import { administraAgencia } from './_lib/access.js'
import {
  llamarServicio, perfilCasa, leerConfig, guardarConfig, interpretarConfig, perfilesDeAgencia,
} from './_lib/whatsapp-avisos.js'

const GRUPO_RE = /^[0-9-]{5,40}@g\.us$/
const SLUG_RE = /^[a-z0-9-]{1,60}$/

async function estado(casa) {
  const fila = await leerConfig(supabase, casa.id)
  const config = interpretarConfig(fila)
  const [perfiles, servicio] = await Promise.all([
    perfilesDeAgencia(supabase, casa.agencia_id, config.excluidos),
    llamarServicio('/estado').catch(err => ({ caido: true, error: err.message })),
  ])
  return { servicio, config, perfiles }
}

export default async function handler(req, res) {
  applyCors(req, res)
  if (req.method === 'OPTIONS') return res.status(200).end()

  const gate = rateLimit({ key: `wa-avisos:${getClientIp(req)}`, max: 60, windowMs: 60_000 })
  if (!gate.ok) {
    res.setHeader('Retry-After', String(gate.retryAfter))
    return res.status(429).json({ error: 'Demasiadas peticiones', retryAfter: gate.retryAfter })
  }

  let auth
  try {
    auth = await validateAuth(req, { required: true })
  } catch (err) {
    return res.status(err.statusCode || 401).json({ error: err.message })
  }

  try {
    const casa = await perfilCasa(supabase)
    if (!casa?.agencia_id) return res.status(404).json({ error: 'No está el perfil de Silvestre AI' })
    if (!administraAgencia(auth, casa.agencia_id)) {
      return res.status(403).json({ error: 'Los avisos de WhatsApp solo los ven los administradores de Silvestre AI.' })
    }
    const clientId = req.query.clientId || req.body?.clientId
    if (clientId && String(clientId) !== casa.id) {
      return res.status(403).json({ error: 'Los avisos de WhatsApp solo están en el perfil de Silvestre AI.' })
    }

    const action = req.query.action

    // ── GET ?action=estado ─────────────────────────────────────────────────
    if (req.method === 'GET' && action === 'estado') {
      return res.status(200).json(await estado(casa))
    }

    // ── GET ?action=grupos ─────────────────────────────────────────────────
    if (req.method === 'GET' && action === 'grupos') {
      const grupos = await llamarServicio('/grupos', { timeoutMs: 20_000 })
      return res.status(200).json({ grupos: Array.isArray(grupos) ? grupos : [] })
    }

    // ── POST ?action=guardar ───────────────────────────────────────────────
    if (req.method === 'POST' && action === 'guardar') {
      const b = req.body || {}
      const fila = await leerConfig(supabase, casa.id)
      const previa = interpretarConfig(fila)

      // Grupo: si cambia, se comprueba contra WhatsApp (y de allí sale su nombre).
      let grupo = previa.grupo
      if (b.grupo === null) grupo = null
      else if (b.grupo !== undefined) {
        const id = typeof b.grupo === 'string' ? b.grupo : b.grupo?.id
        if (!GRUPO_RE.test(String(id || ''))) return res.status(400).json({ error: 'Ese grupo no es válido' })
        if (id !== previa.grupo?.id) {
          const grupos = await llamarServicio('/grupos', { timeoutMs: 20_000 })
          const g = (Array.isArray(grupos) ? grupos : []).find(x => x.id === id)
          if (!g) return res.status(400).json({ error: 'Ese grupo no está en el WhatsApp conectado' })
          grupo = { id: g.id, nombre: g.nombre }
        }
      }

      // Excluidos: solo slugs de perfiles de la agencia.
      let excluidos = previa.excluidos
      if (b.excluidos !== undefined) {
        if (!Array.isArray(b.excluidos) || b.excluidos.some(s => !SLUG_RE.test(String(s)))) {
          return res.status(400).json({ error: 'La lista de perfiles excluidos no es válida' })
        }
        const deLaAgencia = new Set((await perfilesDeAgencia(supabase, casa.agencia_id, [])).map(p => p.slug))
        excluidos = [...new Set(b.excluidos.map(String))].filter(s => deLaAgencia.has(s))
      }

      const activo = b.activo === undefined ? previa.activo : Boolean(b.activo)
      if (activo && !grupo) return res.status(400).json({ error: 'Elige un grupo antes de activar los avisos.' })

      await guardarConfig(supabase, casa.id, { ...(fila?.config || {}), grupo, excluidos }, activo)
      await writeAudit({
        clientId: casa.id, actor: auth, action: 'whatsapp_avisos.guardar', req,
        oldValues: previa, newValues: { activo, grupo, excluidos },
      })
      return res.status(200).json(await estado(casa))
    }

    // ── POST ?action=prueba ────────────────────────────────────────────────
    if (req.method === 'POST' && action === 'prueba') {
      const b = req.body || {}
      const elegido = typeof b.grupo === 'string' ? b.grupo : b.grupo?.id
      const id = elegido || interpretarConfig(await leerConfig(supabase, casa.id)).grupo?.id
      if (!id) return res.status(400).json({ error: 'Elige primero un grupo' })
      if (!GRUPO_RE.test(String(id))) return res.status(400).json({ error: 'Ese grupo no es válido' })
      const r = await llamarServicio('/prueba', { method: 'POST', body: { grupo: id }, timeoutMs: 25_000 })
      await writeAudit({ clientId: casa.id, actor: auth, action: 'whatsapp_avisos.prueba', req, metadata: { grupo: r?.grupo?.nombre || id } })
      return res.status(200).json({ ok: true, grupo: r?.grupo || null })
    }

    // ── POST ?action=desconectar ───────────────────────────────────────────
    // Además de cerrar la sesión, apaga el aviso: si no, los leads de mientras
    // tanto se quedarían esperando y saldrían todos al volver a conectar.
    if (req.method === 'POST' && action === 'desconectar') {
      await llamarServicio('/desconectar', { method: 'POST', body: {}, timeoutMs: 20_000 })
      const fila = await leerConfig(supabase, casa.id)
      if (fila?.enabled) await guardarConfig(supabase, casa.id, fila.config || {}, false)
      await writeAudit({ clientId: casa.id, actor: auth, action: 'whatsapp_avisos.desconectar', req })
      return res.status(200).json(await estado(casa))
    }

    return res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    const code = err.statusCode || 500
    if (code >= 500 && !err.statusCode) console.error('[whatsapp-avisos]', err)
    return res.status(code).json({ error: code >= 500 && !err.statusCode ? 'Error interno' : err.message })
  }
}
