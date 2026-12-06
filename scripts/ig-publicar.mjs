#!/usr/bin/env node
// HELM — publicar un reel en Instagram desde la terminal (prueba del motor).
//
//   set -a && . ./.env.server && set +a && \
//   node scripts/ig-publicar.mjs <clientId|slug> --video <ruta-o-url> [--caption "texto"] [--cover-file portada.jpg] [--no-feed] [--deja-archivo]
//
// --video acepta una URL pública (se usa tal cual) o una ruta local (se sube al
// bucket público `helm` y se usa esa URL; se borra tras publicar salvo --deja-archivo).
// Requiere que la cuenta esté conectada CON permiso de publicación (reconectar
// con el scope instagram_business_content_publish) y, en modo desarrollo, ser
// tester/rol de la app de Meta.
import { supabase } from '../api/lib/supabase.js'
import { publicaReel } from '../api/_lib/instagram.js'
import { TIPOS } from '../api/_lib/almacen.js'
import fs from 'node:fs'
import crypto from 'node:crypto'

const [ref, ...resto] = process.argv.slice(2)
const opt = (n) => { const i = resto.indexOf(`--${n}`); return i >= 0 ? resto[i + 1] : undefined }
const flag = (n) => resto.includes(`--${n}`)
const fallo = (m) => { console.error('✗ ' + m); process.exit(1) }

if (!ref || (!opt('video'))) fallo('uso: ig-publicar.mjs <clientId|slug> --video <ruta-o-url> [--caption "texto"] [--no-feed] [--deja-archivo]')

// 1) Resolver el perfil (uuid o slug)
const RE_UUID = /^[0-9a-f-]{36}$/i
let clientId = ref
if (!RE_UUID.test(ref)) {
  const { data } = await supabase.from('clients').select('id').eq('slug', ref).maybeSingle()
  if (!data) fallo(`No hay ningún perfil con slug "${ref}"`)
  clientId = data.id
}

// 2) Conseguir una URL PÚBLICA del vídeo
const video = opt('video')
const caption = (opt('caption-file') && fs.existsSync(opt('caption-file')))
  ? fs.readFileSync(opt('caption-file'), 'utf8').trim()
  : (opt('caption') || '')
let videoUrl = video
let subido = null
if (/^https?:\/\//i.test(video)) {
  console.log('• Vídeo por URL:', video)
} else {
  if (!fs.existsSync(video)) fallo(`No existe el archivo ${video}`)
  const ext = (video.split('.').pop() || 'mp4').toLowerCase()
  const tipo = TIPOS[ext] || 'video/mp4'
  const path = `ig-publicar/${crypto.randomUUID()}.${ext}`
  console.log('• Subiendo al bucket público helm:', path)
  const { error } = await supabase.storage.from('helm').upload(path, fs.readFileSync(video), { contentType: tipo, upsert: false })
  if (error) fallo('No se pudo subir al bucket: ' + error.message)
  subido = path
  const base = (process.env.HELM_PUBLIC_URL || '').replace(/\/$/, '')
  videoUrl = base
    ? `${base}/api/db/storage/v1/object/public/helm/${path}`
    : supabase.storage.from('helm').getPublicUrl(path).data.publicUrl
  console.log('• URL pública:', videoUrl)
  // Verificar que Meta podrá bajarlo (tiene que responder 200 sin sesión)
  const r = await fetch(videoUrl, { method: 'GET', headers: { Range: 'bytes=0-0' } }).catch(() => null)
  if (!r || !(r.ok || r.status === 206)) {
    const alt = supabase.storage.from('helm').getPublicUrl(path).data.publicUrl
    const r2 = await fetch(alt, { method: 'GET', headers: { Range: 'bytes=0-0' } }).catch(() => null)
    if (r2 && (r2.ok || r2.status === 206)) { videoUrl = alt; console.log('• (uso la URL de storage:', alt, ')') }
    else { if (subido) await supabase.storage.from('helm').remove([subido]); fallo(`La URL pública no responde (${r?.status || 'sin respuesta'}). Meta no podría descargar el vídeo. Revisa HELM_PUBLIC_URL / el bucket.`) }
  }
}

// 2b) Portada (opcional): --cover-file <imagen.jpg> → URL pública para cover_url.
// Si algo falla, se publica igual sin portada (Instagram pone la suya): nunca bloquea la publicación.
let coverUrl = null
let coverSubida = null
const coverFile = opt('cover-file')
if (coverFile) {
  try {
    if (!fs.existsSync(coverFile)) throw new Error('no existe ' + coverFile)
    const ext = (coverFile.split('.').pop() || '').toLowerCase()
    if (!['jpg', 'jpeg'].includes(ext)) throw new Error('la portada tiene que ser JPG')
    const pathC = `ig-publicar/${crypto.randomUUID()}.jpg`
    const { error } = await supabase.storage.from('helm').upload(pathC, fs.readFileSync(coverFile), { contentType: 'image/jpeg', upsert: false })
    if (error) throw new Error(error.message)
    coverSubida = pathC
    const base = (process.env.HELM_PUBLIC_URL || '').replace(/\/$/, '')
    coverUrl = base ? `${base}/api/db/storage/v1/object/public/helm/${pathC}` : supabase.storage.from('helm').getPublicUrl(pathC).data.publicUrl
    const rc = await fetch(coverUrl, { method: 'GET', headers: { Range: 'bytes=0-0' } }).catch(() => null)
    if (!rc || !(rc.ok || rc.status === 206)) {
      const alt = supabase.storage.from('helm').getPublicUrl(pathC).data.publicUrl
      const rc2 = await fetch(alt, { method: 'GET', headers: { Range: 'bytes=0-0' } }).catch(() => null)
      if (rc2 && (rc2.ok || rc2.status === 206)) coverUrl = alt
      else throw new Error('la URL pública de la portada no responde')
    }
    console.log('• Portada:', coverUrl)
  } catch (e) {
    console.log('• Portada no usada (' + (e?.message || e) + '): Instagram pondrá la suya')
    if (coverSubida) await supabase.storage.from('helm').remove([coverSubida]).catch(() => {})
    coverUrl = null; coverSubida = null
  }
}

// 3) Publicar
try {
  console.log(flag('trial') ? '• Publicando como REEL DE PRUEBA (solo no-seguidores)…' : '• Publicando en Instagram…')
  const { mediaId, permalink, confirmadoDespues } = await publicaReel(supabase, clientId, {
    videoUrl, caption, coverUrl: coverUrl || undefined, shareToFeed: !flag('no-feed'),
    trial: flag('trial'), graduationStrategy: opt('graduacion') || 'MANUAL',
    onEstado: (code, i) => console.log(`  estado del vídeo: ${code} (intento ${i + 1})`),
    onDuda: (e) => console.log(`  la llamada de publicar no contestó (${e?.message || e}): compruebo en la cuenta si ha salido…`),
  })
  console.log(confirmadoDespues ? '✓ PUBLICADO (confirmado mirando la cuenta: la llamada de publicar no contestó). media id:' : '✓ PUBLICADO. media id:', mediaId || '(sin id)', permalink ? `· ${permalink}` : '')
} catch (e) {
  if (subido && !flag('deja-archivo')) await supabase.storage.from('helm').remove([subido]).catch(() => {})
  if (coverSubida) await supabase.storage.from('helm').remove([coverSubida]).catch(() => {})
  // Código 3 = no se sabe si salió. Quien llama NO debe reintentar a ciegas
  // (publica-reel.sh lo aparta a por-revisar/).
  if (e?.dudoso) { console.error('✗ DUDOSO: ' + (e?.message || e)); process.exit(3) }
  fallo('No se pudo publicar: ' + (e?.message || e))
}

// 4) Limpiar el archivo temporal del bucket (Meta ya lo descargó al publicar)
if (coverSubida) await supabase.storage.from('helm').remove([coverSubida]).catch(() => {})
if (subido && !flag('deja-archivo')) {
  await supabase.storage.from('helm').remove([subido]).catch(() => {})
  console.log('• Archivo temporal del bucket borrado.')
}
