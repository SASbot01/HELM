// HELM — Estudio de Ads Library: pegas el enlace de un anuncio de la Biblioteca
// de anuncios de Meta, HELM lo carga (actor de Apify facebook-ads-scraper, con
// el APIFY_TOKEN de HELM; solo LEE lo que la Biblioteca enseña en público) y
// Claude lo estudia: gancho, ángulo, oferta, formato, por qué funciona y qué
// copiar para el cliente. Cada estudio es de un cliente (helm_ads_estudios).
import { supabase } from '../lib/supabase.js'
import { llmChat } from './llm.js'

export const TABLA = 'helm_ads_estudios'
const API = 'https://api.apify.com/v2'
const ACTOR = () => (process.env.APIFY_ADS_ACTOR || 'apify/facebook-ads-scraper').replace('/', '~')
const falla = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode })
const recorta = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

/**
 * ¿Es un enlace de la Biblioteca de anuncios? Devuelve la URL limpia y el id
 * del anuncio (si lo trae), o null.
 */
export function enlaceAdsLibrary(texto) {
  let u
  try { u = new URL(String(texto || '').trim()) } catch { return null }
  if (u.protocol !== 'https:' || !/(^|\.)facebook\.com$/i.test(u.hostname) || !u.pathname.startsWith('/ads/library')) return null
  const id = u.searchParams.get('id')
  return { url: u.toString(), adArchiveId: id && /^\d{5,25}$/.test(id) ? id : null }
}

/** Lo que interesa de un anuncio tal y como lo devuelve el actor. */
export function normalizaAnuncio(it = {}) {
  const s = it.snapshot || {}
  const cards = Array.isArray(s.cards) ? s.cards : []
  const textos = [s.body?.text, ...cards.map(c => c.body)].map(t => recorta(t, 2000)).filter(Boolean)
  const imagenes = [...(s.images || []).map(i => i.originalImageUrl || i.resizedImageUrl), ...cards.map(c => c.originalImageUrl || c.resizedImageUrl)].filter(Boolean)
  const videos = [...(s.videos || []), ...cards.filter(c => c.videoHdUrl || c.videoSdUrl)].map(v => ({ url: v.videoHdUrl || v.videoSdUrl, portada: v.videoPreviewImageUrl || null })).filter(v => v.url)
  const inicio = it.startDateFormatted || (it.startDate ? new Date(Number(it.startDate) * 1000).toISOString() : null)
  const fin = it.endDateFormatted || (it.endDate ? new Date(Number(it.endDate) * 1000).toISOString() : null)
  const dias = inicio ? Math.max(1, Math.round(((it.isActive || !fin ? Date.now() : Date.parse(fin)) - Date.parse(inicio)) / 86_400_000)) : null
  return {
    adArchiveId: String(it.adArchiveID || it.adArchiveId || '') || null,
    anunciante: it.pageName || s.pageName || null,
    paginaUrl: s.pageProfileUri || null,
    activo: it.isActive ?? null,
    inicio, fin, diasActivo: dias,
    plataformas: it.publisherPlatform || [],
    titulo: recorta(s.title || cards[0]?.title, 300) || null,
    textos,
    cta: s.ctaText || cards[0]?.ctaText || null,
    enlace: s.linkUrl || cards[0]?.linkUrl || null,
    formato: s.displayFormat || (videos.length ? 'VIDEO' : cards.length > 1 ? 'CARRUSEL' : 'IMAGEN'),
    imagenes: imagenes.slice(0, 10),
    videos: videos.slice(0, 5),
    variantes: Number(it.collationCount) || null,
  }
}

/** Carga un anuncio de la Biblioteca con el actor de Apify. */
export async function cargaAnuncio(url, { timeoutMs = 180_000 } = {}) {
  const token = process.env.APIFY_TOKEN
  if (!token) throw falla('HELM no tiene APIFY_TOKEN para cargar anuncios. Pega el texto del anuncio a mano.', 503)
  const r = await fetch(`${API}/acts/${ACTOR()}/run-sync-get-dataset-items?token=${token}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ startUrls: [{ url }], resultsLimit: 1, isDetailsPerAd: true }),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!r.ok) throw falla(`No se pudo cargar el anuncio (Apify ${r.status}).`, 502)
  const items = await r.json()
  const it = Array.isArray(items) ? items.find(x => x && (x.snapshot || x.adArchiveID)) : null
  if (!it) throw falla('La Biblioteca no ha devuelto ese anuncio (¿enlace caducado o anuncio retirado?). Pega su texto a mano.', 404)
  return normalizaAnuncio(it)
}

const SISTEMA = `Eres media buyer y copywriter de respuesta directa en una agencia española. Estudias anuncios de la Biblioteca de anuncios de Meta para sacar qué hace que funcionen y cómo aplicarlo a un cliente. Español de España, concreto, sin relleno.

Señales que pesan: cuántos días lleva activo (un anuncio que sigue vivo semanas suele estar rentando), cuántas versiones tiene, en qué plataformas sale, el formato y la llamada a la acción.

Responde SOLO con JSON, sin nada alrededor:
{"resumen":"2 frases","gancho":"qué para el scroll y por qué","angulo":"el ángulo o la promesa","oferta":"qué ofrece y cómo","formato":"cómo está hecho (duración, estructura, estilo visual)","publico":"a quién habla","cta":"la llamada a la acción","por_que_funciona":["…"],"senales":["lo que dicen los días activo, las versiones y las plataformas"],"que_copiar":["…"],"que_evitar":["…"],"ideas_para_el_cliente":[{"titulo":"…","gancho":"…","guion_breve":"…"}],"puntuacion":7}
"puntuacion" va de 1 a 10. "ideas_para_el_cliente": 3 ideas adaptadas al cliente, sin copiar textos ni marcas del anunciante.`

function extraeJson(t) {
  const s = String(t || '')
  const i = s.indexOf('{'), j = s.lastIndexOf('}')
  if (i < 0 || j <= i) return null
  try { return JSON.parse(s.slice(i, j + 1)) } catch { return null }
}

/** El estudio de un anuncio para un cliente, con Claude (o el modelo del perfil). */
export async function estudiaAnuncio(clientId, anuncio) {
  const { data: cli } = await supabase.from('clients').select('name, brand_name').eq('id', clientId).maybeSingle()
  const usuario = `Cliente para el que se estudia: ${cli?.brand_name || cli?.name || 'el perfil'}.

Anuncio:
${JSON.stringify({ ...anuncio, imagenes: anuncio.imagenes?.length || 0, videos: anuncio.videos?.length || 0 }, null, 2)}`
  const respuesta = await llmChat({ clientId, system: SISTEMA, messages: [{ role: 'user', content: usuario }], maxTokens: 2000, temperature: 0.5 })
  const j = extraeJson(respuesta)
  if (!j) throw falla('El estudio no ha salido en el formato esperado. Vuelve a intentarlo.', 502)
  return j
}

/** Carga (si hay enlace) y estudia; va apuntando el estado en la fila. */
export async function procesaEstudio(id, { url, texto }) {
  const pon = (c) => supabase.from(TABLA).update({ ...c, updated_at: new Date().toISOString() }).eq('id', id)
  const { data: fila } = await supabase.from(TABLA).select('client_id').eq('id', id).single()
  try {
    let anuncio
    if (texto && String(texto).trim()) {
      anuncio = { textos: [recorta(texto, 4000)], manual: true }
    } else {
      anuncio = await cargaAnuncio(url)
    }
    await pon({ anuncio, ad_archive_id: anuncio.adArchiveId || null, estado: 'estudiando' })
    const estudio = await estudiaAnuncio(fila.client_id, anuncio)
    await pon({ estudio, estado: 'listo', error: null })
  } catch (e) {
    await pon({ estado: 'error', error: String(e?.message || e).slice(0, 500) })
  }
}
