// HELM — la vuelta del permiso de X, YouTube, TikTok o LinkedIn, en ruta limpia
// (/api/redes/callback/<red>): esos paneles comparan el redirect carácter a
// carácter y alguno no admite `?`. Como api/instagram/callback.js, aquí no hay
// lógica: se pone la acción y se pasa al handler de siempre (api/redes.js).
import handler from '../../redes.js'

export default async function callback(req, res) {
  req.query = { ...(req.query || {}), action: 'callback' }
  return handler(req, res)
}
