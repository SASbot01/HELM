// HELM — Estudio de Ads Library (lógica en api/_lib/ads-library.js).
//
//   GET  ?action=lista    &clientId=            → { estudios } del cliente (los 50 últimos)
//   POST ?action=estudiar { clientId, url, texto } → 202 { id }; se carga y estudia por detrás
//        `texto`: el texto del anuncio pegado a mano, si la Biblioteca no deja cargarlo.
//   POST ?action=borrar   { clientId, id }
//
// Estudiar gasta IA (créditos de la agencia, salvo la de la casa) y Apify:
// solo quien manda en el perfil. Ver los estudios: cualquiera con acceso.
import { supabase } from './lib/supabase.js'
import { applyCors, rateLimit, getClientIp } from './_lib/auth.js'
import { requireProfileAccess, mandaEnPerfil } from './_lib/access.js'
import { TABLA, enlaceAdsLibrary, procesaEstudio } from './_lib/ads-library.js'

export default async function handler(req, res) {
  applyCors(req, res)
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (!rateLimit({ key: `ads-library:${getClientIp(req)}`, max: 30, windowMs: 60_000 }).ok) {
    return res.status(429).json({ error: 'Demasiadas peticiones' })
  }
  const action = req.query.action
  const body = req.body && typeof req.body === 'object' ? req.body : {}
  const clientId = req.query.clientId || body.clientId
  if (!clientId) return res.status(400).json({ error: 'Falta clientId' })

  try {
    const auth = await requireProfileAccess(req, clientId)

    if (req.method === 'GET' && action === 'lista') {
      const { data, error } = await supabase.from(TABLA)
        .select('id, url, ad_archive_id, anuncio, estudio, estado, error, created_at')
        .eq('client_id', clientId).order('created_at', { ascending: false }).limit(50)
      if (error) throw error
      return res.status(200).json({ estudios: data || [], manda: await mandaEnPerfil(auth, clientId) })
    }

    if (!(await mandaEnPerfil(auth, clientId))) {
      return res.status(403).json({ error: 'Los estudios de anuncios los lanza quien manda en el perfil.' })
    }

    if (req.method === 'POST' && action === 'estudiar') {
      const texto = String(body.texto || '').trim().slice(0, 4000)
      const enlace = enlaceAdsLibrary(body.url)
      if (!enlace && !texto) return res.status(400).json({ error: 'Pega un enlace de la Biblioteca de anuncios (facebook.com/ads/library/?id=…) o el texto del anuncio.' })
      if (enlace && !enlace.adArchiveId && !texto) return res.status(400).json({ error: 'Ese enlace no es de un anuncio concreto: ábrelo en la Biblioteca y copia el enlace con ?id=…' })
      const { data: fila, error } = await supabase.from(TABLA).insert({
        client_id: clientId, url: enlace?.url || 'manual', ad_archive_id: enlace?.adArchiveId || null,
        estado: texto ? 'estudiando' : 'cargando',
      }).select('id').single()
      if (error) throw error
      procesaEstudio(fila.id, { url: enlace?.url, texto }).catch(e => console.error('[ads-library]', fila.id, e?.message || e))
      return res.status(202).json({ id: fila.id })
    }

    if (req.method === 'POST' && action === 'borrar') {
      const { error } = await supabase.from(TABLA).delete().eq('id', String(body.id || '')).eq('client_id', clientId)
      if (error) throw error
      return res.status(200).json({ ok: true })
    }

    return res.status(400).json({ error: 'Acción no válida' })
  } catch (e) {
    return res.status(e?.statusCode || 500).json({ error: e?.message || 'Error' })
  }
}
