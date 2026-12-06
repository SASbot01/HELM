// HELM — el estado en vivo del ejército de agentes (las 15 unidades).
//
// GET /api/ejercito → { unidades: [{ unidad, estado, texto, ultima, mirado }], mirado }
//
// Lo escribe el Latido (I2) cada 10 minutos en helm_latido_unidades, una tabla
// sin políticas que solo tocan los servicios internos. Aquí se lee con la
// clave de servicio y solo para la PLATAFORMA (requirePlataforma, como la
// Fábrica): el ejército es la infraestructura de la casa, no de cada agencia.
import { supabase } from './lib/supabase.js'
import { applyCors, requirePlataforma } from './_lib/auth.js'

export default async function handler(req, res) {
  applyCors(req, res)
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método no permitido' })
  try {
    await requirePlataforma(req)
    const { data, error } = await supabase.from('helm_latido_unidades')
      .select('unidad, estado, texto, ultima, mirado, rojo').order('unidad')
    // Sin el Latido montado (tabla que no existe) se enseña el ejército sin estado.
    if (error) return res.status(200).json({ unidades: [], mirado: null, sinLatido: true })
    const mirado = (data || []).reduce((m, u) => (u.mirado && (!m || u.mirado > m) ? u.mirado : m), null)
    return res.status(200).json({ unidades: data || [], mirado })
  } catch (err) {
    const status = err.statusCode || 500
    return res.status(status).json({ error: status >= 500 ? 'No se pudo leer el ejército' : err.message })
  }
}
