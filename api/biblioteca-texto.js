// HELM — Biblioteca: sacar el texto de un PDF subido.
//
// POST /api/biblioteca-texto?clientId=   body: { url }  (o { path })
//   → { texto, caracteres, escaneado }
//
// La IA solo lee el TEXTO de cada documento de la Biblioteca; el archivo es
// para consultarlo a mano. Un PDF subido sin pegar su texto se quedaba en
// nada (la guía para setters ocupaba unos 14 tokens: la IA no la leía). Esto
// lo lee en el servidor con pdftotext (poppler) y devuelve el texto para que
// el panel lo rellene. Un PDF escaneado (solo imágenes) no tiene texto: se
// avisa en vez de guardar un documento vacío.
//
// Solo archivos de TU perfil (la ruta empieza por tu clientId) y solo .pdf.
import { execFile } from 'node:child_process'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { applyCors, rateLimit, getClientIp } from './_lib/auth.js'
import { requireProfileAccess } from './_lib/access.js'

const BASE = () => process.env.SUPABASE_URL || 'http://localhost:54321'
const CLAVE = () => process.env.SUPABASE_SERVICE_KEY || ''
const MAX_BYTES = 25 * 1024 * 1024
const MAX_TEXTO = 400_000

function rutaDe(body) {
  const url = String(body?.url || '')
  const m = /\/object\/public\/helm\/([^?#]+)/.exec(url)
  return m ? decodeURIComponent(m[1]) : String(body?.path || '')
}

const pdftotext = (archivo) => new Promise((ok, ko) => {
  execFile('pdftotext', ['-layout', '-enc', 'UTF-8', '-q', archivo, '-'],
    { timeout: 30_000, maxBuffer: 20 * 1024 * 1024 },
    (err, salida) => (err ? ko(err) : ok(String(salida || ''))))
})

// Sin los espacios de maquetación de -layout que no aportan nada a la IA.
const limpia = (t) => t
  .replace(/\f/g, '\n')
  .split('\n').map(l => l.replace(/[ \t]+$/g, '').replace(/ {3,}/g, '  ')).join('\n')
  .replace(/\n{3,}/g, '\n\n')
  .trim()

export default async function handler(req, res) {
  applyCors(req, res)
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })
  if (!rateLimit({ key: `bib-texto:${getClientIp(req)}`, max: 20, windowMs: 60_000 }).ok) {
    return res.status(429).json({ error: 'Demasiadas peticiones' })
  }
  const clientId = String(req.query?.clientId || '')
  if (!clientId) return res.status(400).json({ error: 'Falta el perfil' })

  let dir = null
  try {
    await requireProfileAccess(req, clientId)
    const ruta = rutaDe(req.body)
    if (!ruta.startsWith(`${clientId}/`) || ruta.includes('..') || !/\.pdf$/i.test(ruta)) {
      return res.status(400).json({ error: 'Solo se puede leer un PDF de este perfil.' })
    }
    const r = await fetch(`${BASE()}/storage/v1/object/helm/${ruta.split('/').map(encodeURIComponent).join('/')}`, {
      headers: { Authorization: `Bearer ${CLAVE()}`, apikey: CLAVE() },
    })
    if (!r.ok) return res.status(404).json({ error: 'No se encuentra el archivo.' })
    const bytes = Buffer.from(await r.arrayBuffer())
    if (bytes.length > MAX_BYTES) return res.status(413).json({ error: 'El PDF pesa demasiado para leerlo.' })

    dir = await mkdtemp(path.join(tmpdir(), 'helm-pdf-'))
    const archivo = path.join(dir, 'documento.pdf')
    await writeFile(archivo, bytes)
    let texto
    try {
      texto = limpia(await pdftotext(archivo)).slice(0, MAX_TEXTO)
    } catch (err) {
      if (err?.code === 'ENOENT') {
        return res.status(501).json({ error: 'Este servidor no puede leer PDF ahora mismo. Pega el texto a mano.' })
      }
      return res.status(422).json({ error: 'No se pudo leer el PDF (¿está protegido o dañado?). Pega el texto a mano.' })
    }
    const escaneado = texto.replace(/\s/g, '').length < 40
    return res.status(200).json({ texto: escaneado ? '' : texto, caracteres: texto.length, escaneado })
  } catch (err) {
    const status = err.statusCode || 500
    if (status >= 500) console.error('[biblioteca-texto]', err)
    return res.status(status).json({ error: status >= 500 ? 'No se pudo leer el PDF' : err.message })
  } finally {
    if (dir) rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}
