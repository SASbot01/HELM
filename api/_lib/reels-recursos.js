// HELM — Reels · Recursos: subes fotos y vídeos con el enlace de un reel de
// referencia, y HELM deja un ENCARGO en el minipc para montar un reel parecido
// (frase en pantalla + música + tus fotos o vídeos). El montaje NO lo hace HELM
// ni gasta tokens de la API: se hace en el minipc con Claude en local, como los
// reels de prueba, leyendo encargo.md.
//
// Cada encargo es una carpeta:
//   ~/auto-publicador/<cliente>/reels-a-montar/<fecha>-<id>/
//     recursos/            lo que se subió (1-foto.jpg, 2-clip.mp4…)
//     referencia.mp4       el reel del enlace (Apify), con su audio
//     referencia-audio.m4a el audio sacado de la referencia (la música)
//     referencia.txt       el texto del reel de referencia
//     encargo.md           qué montar y cómo
//     montado.mp4          lo deja quien lo monta (el panel lo marca «montado»)
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { supabase } from '../lib/supabase.js'
import { reelPorUrl, apifyListo } from './apify.js'
import { descargaFuente, ejecuta, FFMPEG } from './variantes.js'
import { configDe, carpetaValida, DIR_AUTOPUB } from './reels.js'

export const TABLA = 'helm_reels_recursos'
export const MAX_ARCHIVOS = 20
export const MAX_BYTES = 500 * 1024 * 1024
const TIPOS = /^(image\/(jpeg|png|webp|heic|heif)|video\/(mp4|quicktime))$/i
const EXTENSION = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif', 'video/mp4': 'mp4', 'video/quicktime': 'mov' }
const falla = (message, statusCode = 400, extra = {}) => Object.assign(new Error(message), { statusCode, ...extra })

/** ¿Es un enlace público de un reel o publicación de Instagram? Devuelve la URL limpia o null. */
export function enlaceReel(texto) {
  let u
  try { u = new URL(String(texto || '').trim()) } catch { return null }
  if (u.protocol !== 'https:' || !/(^|\.)instagram\.com$/i.test(u.hostname)) return null
  if (!/^\/(reel|reels|p)\/[\w-]+\/?$/.test(u.pathname)) return null
  return `https://www.instagram.com${u.pathname.replace(/\/?$/, '/')}`
}

/** Un nombre de archivo que se puede escribir: sin carpetas, sin control y corto. */
export function nombreArchivo(i, nombre, tipo) {
  const base = String(nombre || '').split(/[\\/]/).pop().replace(/\p{Cc}/gu, '').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[.-]+/, '').slice(0, 60)
  const ext = EXTENSION[String(tipo).toLowerCase()] || 'bin'
  const sinExt = base.replace(/\.[^.]*$/, '') || 'recurso'
  return `${i + 1}-${sinExt}.${ext}`
}

/** Valida la lista de archivos que se van a subir. */
export function normalizaArchivos(lista) {
  if (!Array.isArray(lista) || !lista.length) throw falla('Sube al menos una foto o un vídeo.')
  if (lista.length > MAX_ARCHIVOS) throw falla(`Como mucho ${MAX_ARCHIVOS} archivos por reel.`)
  return lista.map((a, i) => {
    const bytes = Number(a?.bytes)
    if (!TIPOS.test(String(a?.tipo || ''))) throw falla(`«${String(a?.nombre || '').slice(0, 60)}» no es una foto (JPG, PNG, WEBP, HEIC) ni un vídeo (MP4, MOV).`, 415)
    if (!Number.isSafeInteger(bytes) || bytes <= 0) throw falla('Hay un archivo vacío.')
    if (bytes > MAX_BYTES) throw falla(`«${String(a.nombre).slice(0, 60)}» pasa de 500 MB.`, 413)
    return { i, nombre: nombreArchivo(i, a.nombre, a.tipo), tipo: String(a.tipo).toLowerCase(), bytes, completo: false }
  })
}

const fecha = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).replaceAll('-', '')

/** Crea el encargo y su carpeta; los archivos llegan después por trozos. */
export async function creaEncargo(clientId, { enlace, nota, archivos }) {
  const url = enlaceReel(enlace)
  if (!url) throw falla('Pega el enlace de un reel de Instagram (instagram.com/reel/…).')
  const lista = normalizaArchivos(archivos)
  const cfg = await configDe(clientId)
  const c = carpetaValida(cfg.carpeta)
  if (!c) throw falla('Este perfil no tiene carpeta en el auto-publicador. Ponla en Reels → Automático.', 409)
  const { data: fila, error } = await supabase.from(TABLA).insert({
    client_id: clientId, enlace: url, nota: String(nota || '').slice(0, 2000), archivos: lista, estado: 'subiendo',
  }).select('*').single()
  if (error) throw error
  const carpeta = path.join(DIR_AUTOPUB(), c, 'reels-a-montar', `${fecha()}-${String(fila.id).slice(0, 8)}`)
  await fsp.mkdir(path.join(carpeta, 'recursos'), { recursive: true })
  const { data, error: e2 } = await supabase.from(TABLA).update({ carpeta }).eq('id', fila.id).select('*').single()
  if (e2) throw e2
  return data
}

export const dirParte = (fila, i) => path.join(fila.carpeta, '.subidas', String(i))
export const rutaRecurso = (fila, a) => path.join(fila.carpeta, 'recursos', a.nombre)

/** Marca un archivo como llegado; si ya están todos, prepara la referencia. */
export async function archivoCompleto(id, i) {
  const { data: fila } = await supabase.from(TABLA).select('*').eq('id', id).single()
  const archivos = (fila.archivos || []).map(a => (a.i === i ? { ...a, completo: true } : a))
  const todos = archivos.every(a => a.completo)
  await supabase.from(TABLA).update({ archivos, estado: todos ? 'referencia' : 'subiendo', updated_at: new Date().toISOString() }).eq('id', id)
  if (todos) {
    await fsp.rm(path.join(fila.carpeta, '.subidas'), { recursive: true, force: true }).catch(() => {})
    preparaReferencia(id).catch(e => console.error('[reels-recursos] referencia', id, e?.message || e))
  }
  return { todos }
}

/** El encargo para quien monta, en Markdown. */
export function textoEncargo({ fila, archivos, referencia }) {
  const lista = archivos.map(a => `- recursos/${a.nombre} (${a.tipo.startsWith('video') ? 'vídeo' : 'foto'})`).join('\n')
  return `# Encargo de reel · ${new Date().toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' })}

Reel de referencia: ${fila.enlace}
${fila.nota ? `\nNota de quien lo pide: ${fila.nota}\n` : ''}
## Qué montar
Un reel vertical **1080×1920, 30 fps, MP4 (H.264 + AAC)** parecido al de referencia, con:
1. **La frase**: el mismo texto en pantalla que lleva el reel de referencia. Míralo en \`referencia.mp4\` (fotogramas de los primeros segundos) y en \`referencia.txt\`. Cópialo igual, con sus tildes y signos.
2. **La música**: el audio del reel de referencia (\`referencia-audio.m4a\`), con la misma duración que la referencia (${referencia?.duracion ? `${referencia.duracion} s` : 'mírala con ffprobe'}).
3. **Lo visual**: los recursos de abajo, en el orden en que están, repartidos a lo largo del audio. Fotos con un zoom suave; vídeos recortados a 9:16 sin deformar.
4. Texto legible en la zona segura de Reels: arriba, entre y = 290 y y = 760, lejos de los botones de la derecha y del pie.

## Recursos
${lista}

## Al terminar
- Guarda el resultado aquí mismo como \`montado.mp4\` y el texto para publicar como \`montado.txt\`. HELM lo marcará como «montado».
- Si va a publicarse como reel de prueba, cópialo luego a \`../../reels-prueba/\` con su .txt al lado.
${referencia?.error ? `\n> Aviso: no se pudo bajar el reel de referencia (${referencia.error}). Ábrelo en el enlace y copia la frase y el audio a mano.\n` : ''}`
}

/**
 * Baja el reel de referencia (Apify), saca su audio y escribe encargo.md. Si la
 * referencia no se puede bajar, el encargo se escribe igual, con el aviso.
 */
export async function preparaReferencia(id) {
  const { data: fila } = await supabase.from(TABLA).select('*').eq('id', id).single()
  const pon = (c) => supabase.from(TABLA).update({ ...c, updated_at: new Date().toISOString() }).eq('id', id)
  const referencia = {}
  try {
    if (!apifyListo()) throw new Error('falta APIFY_TOKEN en HELM')
    const r = await reelPorUrl(fila.enlace)
    if (!r?.videoUrl) throw new Error('Instagram no ha dado el vídeo de ese reel')
    const video = path.join(fila.carpeta, 'referencia.mp4')
    await descargaFuente(r.videoUrl, video)
    await fsp.writeFile(path.join(fila.carpeta, 'referencia.txt'), [r.cuenta ? `@${r.cuenta}` : '', r.caption || ''].filter(Boolean).join('\n\n'))
    referencia.duracion = r.duracion || null
    referencia.cuenta = r.cuenta || null
    await ejecuta(FFMPEG(), ['-y', '-i', video, '-vn', '-c:a', 'aac', '-b:a', '192k', path.join(fila.carpeta, 'referencia-audio.m4a')], { tope: 120_000 })
      .catch(e => { referencia.errorAudio = e.message })
  } catch (e) {
    referencia.error = String(e?.message || e).slice(0, 300)
  }
  await fsp.writeFile(path.join(fila.carpeta, 'encargo.md'), textoEncargo({ fila, archivos: fila.archivos || [], referencia }))
  await pon({ estado: referencia.error ? 'sin_referencia' : 'listo', referencia, error: referencia.error || null })
}

/** Los encargos del perfil, con «montado» si ya está el montado.mp4. */
export async function listaEncargos(clientId) {
  const { data, error } = await supabase.from(TABLA).select('id, enlace, nota, archivos, estado, carpeta, referencia, error, created_at')
    .eq('client_id', clientId).order('created_at', { ascending: false }).limit(50)
  if (error) throw error
  return (data || []).map(f => ({
    ...f,
    estado: f.carpeta && fs.existsSync(path.join(f.carpeta, 'montado.mp4')) ? 'montado' : f.estado,
  }))
}
