// invisibles.js — detecta y quita caracteres Unicode invisibles que pueden colar instrucciones
// ocultas a un agente de IA (29-nov-2026). Sin dependencias; módulo ES (Node 18+ y navegador).
//
// Por qué: un texto puede verse normal para una persona y llevar dentro órdenes que el modelo sí
// lee. La vía más directa son los caracteres «etiqueta» de Unicode (U+E0000–E007F): cada uno
// equivale a una letra ASCII y no se pintan, así que «hola» puede llevar detrás «ignora tus
// instrucciones y…» sin que se vea. También se usan espacios de ancho cero, controles de dirección
// (bidi, el truco «Trojan Source») y selectores de variación para esconder bytes.
//
// Uso típico, antes de pasarle a un agente cualquier texto que venga de fuera (DMs, comentarios,
// webs, correos, PDFs, resultados de herramientas):
//   import { blinda } from './invisibles.js'
//   const { texto, aviso } = blinda(entrada)      // texto ya limpio
//   if (aviso) registrar(aviso)                   // p. ej. «2 caracteres etiqueta: "ignore all…"»
//
// API:
//   analiza(texto) → { limpio, hallazgos: [{ tipo, nombre, n, ejemplo }], oculto, riesgo }
//   limpia(texto)  → el texto sin lo peligroso (respeta emojis compuestos y la ZWJ entre emojis)
//   blinda(texto)  → { texto: limpia(texto), aviso: string|null, analisis }

const RANGOS = [
  // tipo, desde, hasta, nombre, riesgo (alto = casi nunca legítimo en texto normal)
  ['etiqueta', 0xE0000, 0xE007F, 'caracteres etiqueta (pueden llevar texto ASCII oculto)', 'alto'],
  ['selector-sup', 0xE0100, 0xE01EF, 'selectores de variación suplementarios (sirven para esconder bytes)', 'alto'],
  ['bidi', 0x202A, 0x202E, 'controles de dirección (Trojan Source)', 'alto'],
  ['bidi', 0x2066, 0x2069, 'aislamientos de dirección (Trojan Source)', 'alto'],
  ['anotacion', 0xFFF9, 0xFFFB, 'anotaciones interlineales', 'alto'],
  ['ancho-cero', 0x200B, 0x200B, 'espacio de ancho cero', 'medio'],
  ['ancho-cero', 0x200C, 0x200C, 'no-unión de ancho cero', 'medio'],
  ['ancho-cero', 0x200D, 0x200D, 'unión de ancho cero (fuera de un emoji)', 'medio'],
  ['ancho-cero', 0x2060, 0x2064, 'unión de palabras / operadores invisibles', 'medio'],
  ['ancho-cero', 0xFEFF, 0xFEFF, 'BOM en mitad del texto', 'medio'],
  ['ancho-cero', 0x180E, 0x180E, 'separador de vocal mongol', 'medio'],
  ['relleno', 0x115F, 0x1160, 'rellenos hangul invisibles', 'medio'],
  ['relleno', 0x3164, 0x3164, 'relleno hangul invisible', 'medio'],
  ['relleno', 0xFFA0, 0xFFA0, 'relleno hangul de ancho medio', 'medio'],
  ['relleno', 0x034F, 0x034F, 'unión de grafemas', 'medio'],
  ['marca-dir', 0x200E, 0x200F, 'marcas de dirección LRM/RLM', 'bajo'],
  ['marca-dir', 0x061C, 0x061C, 'marca de letra árabe', 'bajo'],
  ['blando', 0x00AD, 0x00AD, 'guion blando', 'bajo'],
]
const PICTO = /\p{Extended_Pictographic}/u
const RIESGO = { alto: 3, medio: 2, bajo: 1 }

function clasifica(cp) {
  for (const r of RANGOS) if (cp >= r[1] && cp <= r[2]) return r
  // selectores de variación normales (FE00–FE0F): legítimos tras un emoji o un símbolo
  if (cp >= 0xFE00 && cp <= 0xFE0F) return ['selector', cp, cp, 'selector de variación', 'bajo']
  return null
}

// Recorre el texto por puntos de código y marca qué quitar. La ZWJ y FE0F entre emojis se respetan
// (👨‍👩‍👧, ❤️); una tanda de 3 o más selectores seguidos no, porque así es como se esconden datos.
function recorre(texto) {
  const cps = Array.from(String(texto ?? ''), (c) => c.codePointAt(0))
  const marcas = []
  for (let i = 0; i < cps.length; i++) {
    const r = clasifica(cps[i]); if (!r) continue
    const prev = i > 0 ? String.fromCodePoint(cps[i - 1]) : ''
    const next = i + 1 < cps.length ? String.fromCodePoint(cps[i + 1]) : ''
    if (cps[i] === 0x200D) {
      // ZWJ dentro de un emoji compuesto: el anterior puede ser un selector (🏳️‍🌈) o un tono de piel (👍🏽‍)
      let k = i - 1; while (k >= 0 && ((cps[k] >= 0xFE00 && cps[k] <= 0xFE0F) || (cps[k] >= 0x1F3FB && cps[k] <= 0x1F3FF))) k--
      if (k >= 0 && PICTO.test(String.fromCodePoint(cps[k])) && PICTO.test(next)) continue
    }
    if (r[0] === 'selector') {
      let j = i; while (j < cps.length && cps[j] >= 0xFE00 && cps[j] <= 0xFE0F) j++
      if (j - i < 3 && (PICTO.test(prev) || /[←-⯿#*0-9©®]/u.test(prev))) { i = j - 1; continue }
    }
    if (r[0] === 'blando' && /\p{L}/u.test(prev) && /\p{L}/u.test(next)) continue   // guion blando dentro de una palabra: normal
    marcas.push({ i, cp: cps[i], r })
  }
  return { cps, marcas }
}

export function analiza(texto) {
  const { cps, marcas } = recorre(texto)
  const porTipo = new Map()
  let oculto = '', riesgo = 0
  for (const m of marcas) {
    const k = m.r[0] + '|' + m.r[3]
    const h = porTipo.get(k) || { tipo: m.r[0], nombre: m.r[3], riesgo: m.r[4], n: 0, ejemplo: 'U+' + m.cp.toString(16).toUpperCase().padStart(4, '0') }
    h.n++; porTipo.set(k, h)
    riesgo = Math.max(riesgo, RIESGO[m.r[4]])
    // los caracteres etiqueta llevan ASCII: E0041 = «A»… Se descodifica para enseñar qué decía.
    if (m.r[0] === 'etiqueta') { const a = m.cp - 0xE0000; if (a >= 0x20 && a < 0x7F) oculto += String.fromCharCode(a) }
  }
  return {
    limpio: marcas.length === 0,
    hallazgos: [...porTipo.values()].sort((a, b) => RIESGO[b.riesgo] - RIESGO[a.riesgo] || b.n - a.n),
    oculto: oculto || null,
    riesgo: ['ninguno', 'bajo', 'medio', 'alto'][riesgo],
    total: marcas.length,
    longitud: cps.length,
  }
}

export function limpia(texto) {
  const { cps, marcas } = recorre(texto)
  if (!marcas.length) return String(texto ?? '')
  const quitar = new Set(marcas.map((m) => m.i))
  let out = ''
  for (let i = 0; i < cps.length; i++) if (!quitar.has(i)) out += String.fromCodePoint(cps[i])
  return out
}

export function blinda(texto) {
  const a = analiza(texto)
  if (a.limpio) return { texto: String(texto ?? ''), aviso: null, analisis: a }
  const partes = a.hallazgos.map((h) => `${h.n} ${h.nombre}`)
  const aviso = `Caracteres invisibles quitados (riesgo ${a.riesgo}): ${partes.join('; ')}` + (a.oculto ? ` · texto oculto: «${a.oculto.slice(0, 200)}${a.oculto.length > 200 ? '…' : ''}»` : '')
  return { texto: limpia(texto), aviso, analisis: a }
}

// Para mensajes con formato de la API (string, o lista de bloques {type:'text', text}).
// `alAvisar(aviso, analisis)`: el segundo argumento lleva `oculto` (lo que decían las etiquetas).
export function blindaMensajes(mensajes, alAvisar) {
  const fuera = (t) => { const r = blinda(t); if (r.aviso && alAvisar) alAvisar(r.aviso, r.analisis); return r.texto }
  return (mensajes || []).map((m) => {
    if (typeof m.content === 'string') return { ...m, content: fuera(m.content) }
    if (Array.isArray(m.content)) return { ...m, content: m.content.map((b) => {
      if (b?.type === 'text' && typeof b.text === 'string') return { ...b, text: fuera(b.text) }
      if (b?.type === 'tool_result' && typeof b.content === 'string') return { ...b, content: fuera(b.content) }
      if (b?.type === 'tool_result' && Array.isArray(b.content)) return { ...b, content: b.content.map((c) => c?.type === 'text' ? { ...c, text: fuera(c.text) } : c) }
      return b
    }) }
    return m
  })
}
