// HELM — el texto de un reel de Instagram, adaptado a cada red.
//
// Lógica pura (sin red ni base): la usan las funciones de publicar y la vista
// previa del panel, y la prueban tests/redes-texto.test.js.
//
// Qué cambia de una red a otra:
//   · X         280 caracteres «ponderados» (un enlace cuenta 23, un emoji o un
//               carácter CJK, 2). Dos hashtags como mucho: más resta alcance.
//   · YouTube   título de 100 caracteres (sin < ni >) y descripción de 5.000.
//               #Shorts ayuda a que lo clasifique; más de 60 hashtags y YouTube
//               los ignora todos, así que se dejan 15.
//   · TikTok    pie de 2.200 caracteres (UTF-16). Cinco hashtags.
//   · LinkedIn  3.000 caracteres en el formato «little text», donde ciertos
//               signos se escapan y un hashtag va como {hashtag|\#|palabra}.
//               Tres hashtags.
//
// Las menciones de Instagram (@cuenta) se quedan sin la arroba en las demás
// redes: allí la misma cuenta suele ser de otra persona.

export const LIMITES = {
  x: { texto: 280, hashtags: 2 },
  youtube: { titulo: 100, descripcion: 5000, hashtags: 15 },
  tiktok: { texto: 2200, hashtags: 5 },
  linkedin: { texto: 3000, hashtags: 3 },
}

const RE_HASHTAG = /(^|[^\p{L}\p{N}_&])#([\p{L}\p{N}_]{1,100})/gu
const RE_MENCION = /(^|[^\p{L}\p{N}_.])@([A-Za-z0-9_.]{2,30})/gu
const RE_URL = /https?:\/\/[^\s]+/gi

/** Separa el cuerpo y los hashtags (sin repetir, en su orden). */
export function separa(caption) {
  const s = String(caption || '').replace(/\r\n?/g, '\n')
  const tags = []
  const vistos = new Set()
  for (const m of s.matchAll(RE_HASHTAG)) {
    const k = m[2].toLowerCase()
    if (!vistos.has(k)) { vistos.add(k); tags.push(m[2]) }
  }
  // El bloque de hashtags del final (lo normal en Instagram) se quita entero;
  // los que van dentro de una frase se quedan como palabra, sin la almohadilla.
  let cuerpo = s.replace(/(\s*(#[\p{L}\p{N}_]+|\.)\s*)+$/u, (m) => (/#/.test(m) ? '' : m))
  cuerpo = cuerpo.replace(RE_HASHTAG, (_, a, w) => `${a}${w}`)
  cuerpo = cuerpo.replace(RE_MENCION, (_, a, u) => `${a}${u}`)
  cuerpo = cuerpo.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  return { cuerpo, tags }
}

// ── X: longitud ponderada ────────────────────────────────────────────────────
// Aproximación de twitter-text: enlaces 23; emoji y CJK, 2; lo demás, 1.
const RE_DOBLE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]|\p{Extended_Pictographic}/u
export function longitudX(texto) {
  const s = String(texto || '')
  let n = 0
  const sinUrl = s.replace(RE_URL, () => { n += 23; return '' })
  for (const ch of sinUrl) n += RE_DOBLE.test(ch) ? 2 : 1
  return n
}

// Corta en el último espacio antes del límite y pone «…».
function recorta(texto, cabe, medir = (t) => [...t].length) {
  if (medir(texto) <= cabe) return texto
  const chars = [...texto]
  let lo = 0, hi = chars.length
  while (lo < hi) { // el prefijo más largo que cabe con «…»
    const mid = Math.ceil((lo + hi) / 2)
    if (medir(chars.slice(0, mid).join('') + '…') <= cabe) lo = mid; else hi = mid - 1
  }
  let corte = chars.slice(0, lo).join('')
  const esp = corte.search(/\s\S*$/)
  if (esp > corte.length * 0.6) corte = corte.slice(0, esp)
  return corte.replace(/[\s,;:.\-–—]+$/u, '') + '…'
}

const conHashtags = (tags, n) => tags.slice(0, n).map(t => `#${t}`).join(' ')

export function textoX(caption) {
  const { cuerpo, tags } = separa(caption)
  // En X sobra el párrafo largo: el primer bloque es el gancho.
  const base = cuerpo.split(/\n{2,}/)[0] || cuerpo
  const ht = conHashtags(tags, LIMITES.x.hashtags)
  const pie = ht ? `\n\n${ht}` : ''
  const cabe = LIMITES.x.texto - longitudX(pie)
  const texto = recorta(base.replace(/\n+/g, ' ').trim(), cabe, longitudX) + pie
  return { texto: texto.trim(), longitud: longitudX(texto.trim()), limite: LIMITES.x.texto }
}

export function textoYoutube(caption, { titulo } = {}) {
  const { cuerpo, tags } = separa(caption)
  const limpio = (t) => String(t || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim()
  // Título: el que se dé, o la primera frase del texto.
  let t = limpio(titulo) || limpio((cuerpo.split(/\n/)[0] || '').split(/(?<=[.!?¿¡])\s/)[0]) || 'Short'
  // #Shorts siempre en el título: si no cabe, se recorta el texto, no la etiqueta.
  if (!/#shorts/i.test(t)) t = `${recorta(t, LIMITES.youtube.titulo - 8)} #Shorts`
  else t = recorta(t, LIMITES.youtube.titulo)
  const lista = tags.filter(x => x.toLowerCase() !== 'shorts')
  const ht = ['#Shorts', ...lista.slice(0, LIMITES.youtube.hashtags - 1).map(x => `#${x}`)].join(' ')
  const descripcion = recorta(`${cuerpo.replace(/[<>]/g, '')}\n\n${ht}`.trim(), LIMITES.youtube.descripcion)
  return { titulo: t, descripcion, tags: lista.slice(0, 15), limite: LIMITES.youtube.titulo }
}

// TikTok cuenta en unidades UTF-16 (lo que mide .length en JS).
export function textoTiktok(caption) {
  const { cuerpo, tags } = separa(caption)
  const ht = conHashtags(tags, LIMITES.tiktok.hashtags)
  const pie = ht ? `\n\n${ht}` : ''
  const texto = recorta(cuerpo, LIMITES.tiktok.texto - pie.length, (s) => s.length) + pie
  return { texto: texto.trim(), longitud: texto.trim().length, limite: LIMITES.tiktok.texto }
}

// «Little text» de LinkedIn: estos signos se escapan con barra invertida.
const RE_RESERVADOS = /[\\|{}@[\]()<>#*_~]/g
export const escapaLinkedin = (s) => String(s || '').replace(RE_RESERVADOS, (c) => `\\${c}`)

export function textoLinkedin(caption) {
  const { cuerpo, tags } = separa(caption)
  const lista = tags.slice(0, LIMITES.linkedin.hashtags)
  const pie = lista.length ? `\n\n${lista.map(t => `#${t}`).join(' ')}` : ''
  const texto = (recorta(cuerpo, LIMITES.linkedin.texto - pie.length) + pie).trim()
  return { texto, longitud: texto.length, limite: LIMITES.linkedin.texto }
}

/**
 * El texto que se ve → el `commentary` de la API (little text): todo escapado y
 * cada #palabra como plantilla de hashtag. Se aplica al texto final, también
 * cuando alguien lo ha retocado a mano en el panel.
 */
export function aCommentary(texto) {
  return escapaLinkedin(texto).replace(/(^|[^\p{L}\p{N}_])\\#([\p{L}\p{N}_]{1,100})/gu, (_, a, w) => `${a}{hashtag|\\#|${w}}`)
}

/** El texto de una red a partir del caption de Instagram. */
export function adaptaTexto(red, caption, opciones = {}) {
  if (red === 'x') return textoX(caption)
  if (red === 'youtube') return textoYoutube(caption, opciones)
  if (red === 'tiktok') return textoTiktok(caption)
  if (red === 'linkedin') return textoLinkedin(caption)
  throw new Error(`Red desconocida: ${red}`)
}
