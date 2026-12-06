// HELM — notas de voz del bot de Telegram de la agencia → texto.
//
// La nota se baja de Telegram (getFile + /file/bot…), se pasa a WAV 16 kHz
// mono con ffmpeg y se transcribe con whisper.cpp. En la VPS, whisper-cli es
// un envoltorio que la manda al Glorlin y, si no responde, la hace allí mismo.
// El texto resultante entra al bot como si se hubiera escrito.
//
// Sin shell: todo con spawn y argumentos sueltos. Los ficheros van a una
// carpeta temporal propia que se borra siempre.
//
// Variables de entorno (opcionales):
//   HELM_WHISPER_CLI     ruta de whisper-cli   (por defecto ~/opt/bin/whisper-cli)
//   HELM_WHISPER_MODELO  modelo ggml          (por defecto ~/.cache/whisper-cpp/ggml-large-v3-turbo-q5_0.bin)
//   HELM_FFMPEG          ruta de ffmpeg        (por defecto ffmpeg del PATH, o /usr/bin/ffmpeg)
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { tg } from './telegram.js'

export const MAX_SEGUNDOS_VOZ = 300
const MAX_BYTES = 20 * 1024 * 1024 // lo máximo que deja bajar la Bot API
const TIEMPO_TRANSCRIBIR_MS = 180_000

const casa = os.homedir()
const whisperCli = () => process.env.HELM_WHISPER_CLI || path.join(casa, 'opt/bin/whisper-cli')
const modeloWhisper = () => process.env.HELM_WHISPER_MODELO || path.join(casa, '.cache/whisper-cpp/ggml-large-v3-turbo-q5_0.bin')
const ffmpeg = () => process.env.HELM_FFMPEG || 'ffmpeg'

/** ¿El mensaje trae algo que escuchar? Devuelve el objeto voice/audio de Telegram o null. */
export function audioDe(msg) {
  return msg?.voice || msg?.audio || msg?.video_note || null
}

/** Error con un texto que se le puede enseñar a la persona tal cual. */
function fallo(texto, causa) {
  const e = new Error(texto)
  e.paraPersona = true
  if (causa) e.cause = causa
  return e
}

function ejecutar(cmd, args, { timeout }) {
  return new Promise((resolve, reject) => {
    let out = ''
    let err = ''
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const reloj = setTimeout(() => { p.kill('SIGKILL'); reject(new Error(`${path.basename(cmd)}: tardó demasiado`)) }, timeout)
    p.stdout.on('data', d => { out += d })
    p.stderr.on('data', d => { err += d })
    p.on('error', e => { clearTimeout(reloj); reject(e) })
    p.on('close', code => {
      clearTimeout(reloj)
      if (code === 0) resolve(out)
      else reject(new Error(`${path.basename(cmd)} salió con ${code}: ${err.slice(-300)}`))
    })
  })
}

/** Quita lo que whisper se inventa cuando no hay voz y deja una sola línea limpia. */
export function limpiarTranscripcion(texto) {
  const t = String(texto || '')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ') // [Música], (risas)…
    .replace(/\s+/g, ' ')
    .trim()
  if (!t) return ''
  const sinRelleno = t.replace(/[¡!¿?.,…\s]/g, '').toLowerCase()
  if (!sinRelleno || /^(música|musica|graciasporverelv[ií]deo|suscríbetealcanal|subtítulosrealizadosporlacomunidaddeamaraorg)+$/.test(sinRelleno)) return ''
  return t
}

/**
 * Baja y transcribe una nota de voz de Telegram. Devuelve el texto ('' si no
 * se entiende nada). Lanza con `paraPersona` si es demasiado larga o grande.
 */
export async function transcribirVoz(token, audio) {
  if (!audio?.file_id) throw fallo('No encuentro el audio de ese mensaje.')
  if ((audio.duration || 0) > MAX_SEGUNDOS_VOZ) {
    throw fallo(`La nota dura más de ${MAX_SEGUNDOS_VOZ / 60} minutos. Mándamela más corta o en varias.`)
  }
  if ((audio.file_size || 0) > MAX_BYTES) throw fallo('Ese audio pesa demasiado para Telegram (más de 20 MB).')

  const info = await tg(token, 'getFile', { file_id: audio.file_id })
  if (!info?.file_path) throw fallo('Telegram no me deja bajar ese audio.')
  const r = await fetch(`https://api.telegram.org/file/bot${token}/${info.file_path}`, { signal: AbortSignal.timeout(60_000) })
  if (!r.ok) throw new Error(`Telegram respondió ${r.status} al bajar el audio`)
  const datos = Buffer.from(await r.arrayBuffer())
  if (datos.length > MAX_BYTES) throw fallo('Ese audio pesa demasiado para Telegram (más de 20 MB).')

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'helm-voz-'))
  try {
    const original = path.join(dir, 'nota')
    const wav = path.join(dir, 'nota.wav')
    await fs.writeFile(original, datos)
    await ejecutar(ffmpeg(), ['-nostdin', '-v', 'error', '-y', '-i', original, '-t', String(MAX_SEGUNDOS_VOZ), '-ac', '1', '-ar', '16000', wav], { timeout: 60_000 })
    const salida = await ejecutar(whisperCli(), ['-m', modeloWhisper(), '-l', 'es', '-nt', '-np', '-f', wav], { timeout: TIEMPO_TRANSCRIBIR_MS })
    return limpiarTranscripcion(salida)
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => null)
  }
}
