// HELM — El corpus de referencia: el recorrido de cada reel que se pega.
//
//   descargar    yt-dlp saca el audio y los números que el sitio deje ver
//   transcribir  Whisper (local, en CPU) pasa el audio a texto con marcas de tiempo
//   etiquetar    el modelo lee el guion y lo clasifica: tema, gancho,
//                estructura, CTA, y cada frase como gancho / planteamiento /
//                remate / venta
//
// Cada paso encola el siguiente con el turno del anterior. Sale del worker
// (scripts/agents-worker.mjs) para poder probarse sin arrancarlo: todo lo que
// toca el disco, la red o un modelo le llega por `creaCorpus`.
import { createWriteStream } from 'node:fs'
import { mkdir, rm, stat, unlink } from 'node:fs/promises'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'
import { aplazado } from '../salud-agentes.js'

const ahora = () => new Date().toISOString()

// ── Qué vale como etiqueta ──────────────────────────────────────────────────

export const ROLES = ['gancho', 'planteamiento', 'remate', 'venta']

// Los valores que puede tomar cada etiqueta. Esto NO es documentación: se
// comprueba, y si el modelo devuelve otra cosa se le pide de nuevo.
//
// Hizo falta porque en el primer reel real el modelo puso "planteamiento" en
// `estructura` —que es un papel de frase, no una estructura— y se guardó tal
// cual. Una etiqueta inventada es peor que una vacía: ensucia la gráfica y
// nadie se da cuenta de que ese valor no significa nada.
export const GANCHOS_VALIDOS = ['pregunta', 'dato', 'error comun', 'contrarian',
  'historia', 'promesa', 'lista', 'demostracion']
export const TIPOS_REEL = ['viralidad', 'conversion', 'autoridad', 'venta']
export const ESTRUCTURAS_VALIDAS = ['problema-solucion', 'lista', 'historia',
  'comparacion', 'tutorial', 'opinion']

// Sin acentos y en minúsculas, para comparar: el modelo escribe "Error Común"
// tan a menudo como "error comun".
export const normaliza = (v) => String(v || '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().trim()

const SISTEMA = `Eres un analista de guiones de vídeo corto. Lees la transcripción de un reel y la clasificas.

Devuelves SOLO un objeto JSON, sin texto alrededor y sin vallas de código, con esta forma exacta:
{
  "tema": "de qué va, en tres o cuatro palabras",
  "tipo_gancho": "uno de: pregunta | dato | error comun | contrarian | historia | promesa | lista | demostracion",
  "estructura": "uno de: problema-solucion | lista | historia | comparacion | tutorial | opinion",
  "cta": "qué pide al final, literal; cadena vacía si no pide nada",
  "tipo": "uno de: viralidad | conversion | autoridad | venta",
  "frases": [{"i": 0, "rol": "gancho"}]
}

Sobre "frases": te llega la transcripción numerada. Devuelves el papel de CADA
línea, con su mismo número en "i". Los papeles son:
  gancho        — abre y frena el scroll. Casi siempre las primeras líneas.
  planteamiento — desarrolla, explica, da contexto o ejemplos.
  remate        — la conclusión o el giro.
  venta         — pide algo: comentar una palabra, seguir, entrar en un enlace.

Sobre "tipo", para qué sirve el reel:
  viralidad  — alcance: gancho fuerte, tema amplio, no pide nada.
  autoridad  — demostrar que sabe: enseña, desmonta mitos, cuenta casos.
  conversion — llevar a la conversación: "comenta X", "escríbeme".
  venta      — la oferta: testimonios, resultados, llamada a comprar.

Reglas: no te inventes líneas que no estén. No dejes ninguna sin papel. Si dudas
entre dos, elige planteamiento.`

// El modelo devuelve texto. Esto saca el JSON aunque venga envuelto en prosa o
// en vallas de código, que es lo que hacen los modelos pequeños.
export function sacaJson(txt) {
  const limpio = String(txt).replace(/```(?:json)?/gi, '').trim()
  const i = limpio.indexOf('{')
  const j = limpio.lastIndexOf('}')
  if (i === -1 || j <= i) throw new Error('El modelo no ha devuelto JSON')
  return JSON.parse(limpio.slice(i, j + 1))
}

/**
 * Comprueba lo que devolvió el modelo y lo deja normalizado. Lanza con el
 * motivo exacto (es lo que se le repite al modelo) si no vale.
 * `ultimo`: es el último intento, y un gancho fuera de lista se queda vacío en
 * vez de tirar el reel entero: el tema, el tipo y las frases sí valen.
 */
export function validaEtiquetas(j, { ultimo = false } = {}) {
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('no es un objeto')
  if (!Array.isArray(j.frases)) throw new Error('falta la lista "frases"')
  let g = normaliza(j.tipo_gancho)
  if (!GANCHOS_VALIDOS.includes(g)) {
    if (!ultimo) throw new Error(`tipo_gancho "${j.tipo_gancho}" no está en la lista (${GANCHOS_VALIDOS.join(', ')})`)
    g = ''
  }
  // La estructura inventada se queda vacía en vez de repetir: el 7B la
  // confunde una y otra vez con los papeles de frase ("planteamiento"), y
  // tirar por ella el gancho, el tema y las frases salía mucho más caro.
  const e = ESTRUCTURAS_VALIDAS.includes(normaliza(j.estructura)) ? normaliza(j.estructura) : ''
  // El tipo de reel: si viene fuera de lista se queda vacío, como la estructura.
  const tipo = TIPOS_REEL.includes(normaliza(j.tipo)) ? normaliza(j.tipo) : ''
  // Se guardan ya normalizados: así la gráfica agrupa bien aunque el modelo
  // haya escrito "Error Común" con mayúsculas y tilde.
  return { ...j, tipo_gancho: g, estructura: e, tipo }
}

// ── Instagram sin sesión ────────────────────────────────────────────────────
// Instagram deja de enseñar reels a quien no ha entrado en cuanto ve muchas
// peticiones seguidas desde la misma IP, y yt-dlp se queda fuera: manda a la
// página de entrada o devuelve el reel vacío. Reintentar al minuto no arregla
// nada. Con Apify configurado se le pide a él el vídeo (y trae las cifras de
// verdad); sin él, el reel espera unas horas a que pase el límite.

export const esInstagram = (url) => {
  try { return /(^|\.)instagram\.com$/i.test(new URL(String(url)).hostname) } catch { return false }
}
export const pideSesion = (err) =>
  /login page|rate-limit|empty media response|--cookies|login required|isn't available to everyone/i.test(String(err?.message || err || ''))

const CDN_INSTAGRAM = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/i
const TOPE_VIDEO_BYTES = 400 * 1024 * 1024
const ESPERA_SIN_SESION_MIN = 6 * 60

/** Solo https y solo el CDN de Instagram: la dirección viene de fuera y acaba en el disco. */
export function esDelCdn(url) {
  try {
    const u = new URL(String(url))
    return u.protocol === 'https:' && CDN_INSTAGRAM.test(u.hostname)
  } catch { return false }
}

async function bajaDelCdn(url, destino, fetchImpl = fetch) {
  if (!esDelCdn(url)) throw new Error('La dirección del vídeo no es del CDN de Instagram')
  const r = await fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(300_000) })
  if (!r.ok || !r.body) throw new Error(`El CDN de Instagram contestó ${r.status}`)
  let bytes = 0
  const tope = new Transform({
    transform(trozo, _, sigue) {
      bytes += trozo.length
      sigue(bytes > TOPE_VIDEO_BYTES ? new Error('El vídeo pesa demasiado') : null, trozo)
    },
  })
  await pipeline(Readable.fromWeb(r.body), tope, createWriteStream(destino))
}

// ── Los tres pasos ──────────────────────────────────────────────────────────

/**
 * @param {object} o
 * @param {Function} o.encola    cola.encola
 * @param {object} o.modelo      creaModelo(): { claudeListo, pide }
 * @param {Function} o.ejecuta   execFile con promesa
 * @param {object} o.rutas       { audio, python, ytdlp, transcribe, whisper }
 * @param {object} o.drive       { descargar, archivo } (api/_lib/drive-helm.js)
 * @param {object} [o.jev]       { disponible, etiqueta } (api/_lib/jev.js)
 * @param {object} [o.apify]     { listo, reel } (api/_lib/apify.js)
 */
export function creaCorpus({ db, log = () => {}, encola, modelo, ejecuta, rutas, drive, jev, apify, fetchImpl = fetch }) {
  const enDisco = (id, ext) => path.join(rutas.audio, `${id}.${ext}`)

  const estadoReel = (id, estado, extra = {}) =>
    db.from('agent_reels').update({ estado, updated_at: ahora(), ...extra }).eq('id', id)

  async function reelDe(id) {
    const { data, error } = await db.from('agent_reels').select('*').eq('id', id).maybeSingle()
    if (error) throw error
    if (!data) throw new Error(`El reel ${id} ya no existe`)
    return data
  }

  const aMp3 = (video, mp3) =>
    ejecuta('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', mp3])

  // Un reel sin voz (música y una frase en pantalla) no es un fallo: es un
  // formato, y casi siempre de alcance. Se etiqueta como Viralidad con su texto
  // de pantalla, que suele venir en el caption, en vez de darlo por perdido.
  async function sinVoz(reel, caption = reel.caption, extra = {}) {
    const texto = String(caption || '').trim()
    await db.from('agent_reels').update({
      ...extra,
      caption: texto,
      transcripcion: texto,
      frases: [],
      etiquetas: {
        tema: texto.split('\n')[0].slice(0, 80),
        tipo_gancho: '', estructura: '', cta: '',
        tipo: 'viralidad', formato: 'b-roll + frase en pantalla', por: 'auto',
      },
      audio_path: '',
      estado: 'etiquetado',
      error: '',
      updated_at: ahora(),
    }).eq('id', reel.id)
    if (reel.audio_path) await unlink(reel.audio_path).catch(() => {})
    log(`✓ sin voz ${reel.id}: frase en pantalla → Viralidad`)
  }

  // ── Paso 1: descargar ─────────────────────────────────────────────────────
  // yt-dlp saca el audio y, de paso, los metadatos que el sitio exponga. En
  // Instagram suele venir la descripción y a veces las vistas; si no vienen, se
  // rellenan a mano desde el panel. No se inventa nada.

  // Los vídeos propios de cada perfil vienen de su Drive, no de Instagram: se
  // bajan de ahí con la cuenta de servicio y se les saca el audio.
  async function descargaDeDrive(job, reel, mp3) {
    const driveId = reel.url.match(/\/file\/d\/([^/?]+)/)?.[1]
    if (!driveId) throw new Error('Enlace de Drive sin id de archivo')
    const meta = await drive.archivo(driveId)
    const video = enDisco(reel.id, 'video')
    try {
      await drive.descargar(driveId, video)
      await aMp3(video, mp3)
    } finally {
      await unlink(video).catch(() => {})
    }
    const ms = Number(meta.videoMediaMetadata?.durationMillis)
    await db.from('agent_reels').update({
      audio_path: mp3,
      duracion_s: Number.isFinite(ms) ? Math.round(ms / 1000) : null,
      caption: reel.caption || meta.name,
      publicado_en: reel.publicado_en || meta.createdTime || null,
      estado: 'transcribiendo',
      updated_at: ahora(),
    }).eq('id', reel.id)
    await encola('transcribir', { reelId: reel.id }, `transcribir:${reel.url_hash}`, job.created_at)
    log(`✓ bajado de Drive ${reel.id} (${meta.name})`)
  }

  // El plan B de Instagram: Apify da la dirección del vídeo y sus cifras.
  async function descargaConApify(job, reel, mp3) {
    if (!apify?.listo()) {
      await estadoReel(reel.id, 'pendiente', { error: 'Instagram pide sesión para ver este reel. Se vuelve a probar en unas horas.' })
      throw aplazado('Instagram pide sesión para ver este reel y no hay Apify para pedírselo a él', ESPERA_SIN_SESION_MIN)
    }
    const it = await apify.reel(reel.url)
    if (!it) throw Object.assign(new Error('Instagram no deja ver este reel sin sesión, y Apify tampoco lo encuentra (¿privado o borrado?)'), { permanente: true })
    const datos = {
      duracion_s: Number.isFinite(it.duracion) ? it.duracion : null,
      caption: reel.caption || it.caption || '',
      cuenta: reel.cuenta || it.cuenta || '',
      publicado_en: it.ts ? new Date(it.ts).toISOString() : reel.publicado_en,
      // Solo los números que vengan de verdad: un 0 inventado parece un dato.
      metricas: {
        ...(reel.metricas || {}),
        ...(it.vistas ? { vistas: it.vistas } : {}),
        ...(it.likes ? { likes: it.likes } : {}),
        ...(it.comentarios ? { comentarios: it.comentarios } : {}),
      },
    }
    const video = enDisco(reel.id, 'video')
    try {
      await bajaDelCdn(it.videoUrl, video, fetchImpl)
      await aMp3(video, mp3)
    } catch (err) {
      // El vídeo no trae pista de audio: es de los de frase en pantalla.
      if (/does not contain any stream|no audio|matches no streams/i.test(String(err.message))) return sinVoz(reel, datos.caption, datos)
      throw err
    } finally {
      await unlink(video).catch(() => {})
    }
    const info = await stat(mp3).catch(() => null)
    if (!info || info.size < 1024) throw new Error('El vídeo de Instagram no ha dejado audio utilizable')
    await db.from('agent_reels').update({ ...datos, audio_path: mp3, estado: 'transcribiendo', updated_at: ahora() }).eq('id', reel.id)
    await encola('transcribir', { reelId: reel.id }, `transcribir:${reel.url_hash}`, job.created_at)
    log(`✓ descargado ${reel.id} por Apify (${(info.size / 1024 / 1024).toFixed(1)} MB)`)
  }

  async function descargar(job) {
    const reel = await reelDe(job.payload.reelId)
    await estadoReel(reel.id, 'descargando', { error: '' })
    await mkdir(rutas.audio, { recursive: true })

    const mp3 = enDisco(reel.id, 'mp3')
    if (reel.fuente === 'drive') return descargaDeDrive(job, reel, mp3)

    // Lo que no sea una URL http(s) no llega a yt-dlp, y la URL va siempre
    // detrás de `--`: así nunca se puede leer como una opción del programa.
    let esUrl = false
    try { esUrl = ['http:', 'https:'].includes(new URL(reel.url).protocol) } catch { /* no es una URL */ }
    if (!esUrl) throw new Error('El enlace del reel no es una URL http(s)')
    const instagram = esInstagram(reel.url)

    let meta = {}
    try {
      const { stdout } = await ejecuta(rutas.ytdlp, [
        '--no-playlist', '--no-warnings', '--print-json', '--skip-download', '--', reel.url,
      ], { timeout: 120_000, maxBuffer: 20 * 1024 * 1024 })
      meta = JSON.parse(stdout.trim().split('\n').pop() || '{}')
    } catch (e) {
      // Instagram ya ha dicho que no: pedirle el audio sería oír lo mismo.
      if (instagram && pideSesion(e)) return descargaConApify(job, reel, mp3)
      // Que no haya metadatos no es fatal: lo que hace falta es el audio.
      log('sin metadatos para', reel.url, '—', String(e.message).slice(0, 120))
    }

    try {
      await ejecuta(rutas.ytdlp, [
        '--no-playlist', '--no-warnings',
        '-x', '--audio-format', 'mp3', '--audio-quality', '5',
        '-o', enDisco(reel.id, '%(ext)s'), '--', reel.url,
      ], { timeout: 600_000, maxBuffer: 20 * 1024 * 1024 })
    } catch (err) {
      // El vídeo no trae pista de audio: es de los de frase en pantalla.
      if (/audio codec|no audio/i.test(String(err.message))) {
        return sinVoz(reel, reel.caption || meta.description || meta.title)
      }
      if (instagram && pideSesion(err)) return descargaConApify(job, reel, mp3)
      throw err
    }

    const info = await stat(mp3).catch(() => null)
    if (!info || info.size < 1024) throw new Error('yt-dlp no ha dejado audio utilizable')

    // Solo se guardan los números que vengan de verdad. Un 0 inventado
    // contamina la gráfica y parece un dato real.
    const metricas = { ...(reel.metricas || {}) }
    if (Number.isFinite(meta.view_count))    metricas.vistas      = meta.view_count
    if (Number.isFinite(meta.like_count))    metricas.likes       = meta.like_count
    if (Number.isFinite(meta.comment_count)) metricas.comentarios = meta.comment_count

    await db.from('agent_reels').update({
      audio_path: mp3,
      duracion_s: Number.isFinite(meta.duration) ? meta.duration : null,
      caption: reel.caption || String(meta.description || meta.title || ''),
      cuenta: reel.cuenta || String(meta.uploader_id || meta.uploader || meta.channel || ''),
      publicado_en: meta.timestamp ? new Date(meta.timestamp * 1000).toISOString() : reel.publicado_en,
      metricas,
      estado: 'transcribiendo',
      updated_at: ahora(),
    }).eq('id', reel.id)

    await encola('transcribir', { reelId: reel.id }, `transcribir:${reel.url_hash}`, job.created_at)
    log(`✓ descargado ${reel.id} (${(info.size / 1024 / 1024).toFixed(1)} MB)`)
  }

  // ── Paso 2: transcribir ───────────────────────────────────────────────────

  async function transcribir(job) {
    const reel = await reelDe(job.payload.reelId)
    if (!reel.audio_path) throw new Error('Ese reel no tiene audio descargado')
    await estadoReel(reel.id, 'transcribiendo', { error: '' })

    const { stdout } = await ejecuta(rutas.python, [rutas.transcribe, reel.audio_path, rutas.whisper], {
      timeout: 1_800_000,              // media hora: en CPU, un vídeo largo tarda
      maxBuffer: 40 * 1024 * 1024,
    })
    const out = JSON.parse(stdout)
    if (out.error) throw new Error(`Whisper: ${out.error}`)

    const texto = String(out.texto || '').trim()
    if (!texto) return sinVoz(reel)

    await db.from('agent_reels').update({
      transcripcion: texto,
      idioma: String(out.idioma || ''),
      // Los segmentos de Whisper entran ya como frases, con su marca de tiempo y
      // sin papel asignado. El etiquetado de después solo pone el rol.
      frases: (out.segmentos || []).map(s => ({
        texto: String(s.texto || '').trim(),
        rol: null,
        inicio_s: Number(s.inicio) || 0,
      })).filter(f => f.texto),
      estado: 'transcrito',
      updated_at: ahora(),
    }).eq('id', reel.id)

    // El audio ya no hace falta: lo que se estudia es el texto, y guardar los
    // mp3 de cientos de reels llena el disco sin aportar nada.
    await unlink(reel.audio_path).catch(() => {})
    await db.from('agent_reels').update({ audio_path: '' }).eq('id', reel.id)

    await encola('etiquetar', { reelId: reel.id }, `etiquetar:${reel.url_hash}`, job.created_at)
    log(`✓ transcrito ${reel.id} (${texto.length} caracteres, ${out.idioma})`)
  }

  // ── Paso 3: etiquetar ─────────────────────────────────────────────────────

  async function etiquetar(job) {
    const reel = await reelDe(job.payload.reelId)
    if (!reel.transcripcion) throw new Error('Ese reel no tiene transcripción')

    // Claude ya lo etiquetó por el conector (api/mcp): su etiquetado es mejor
    // que el del modelo local y no se pisa. Solo falta darlo por terminado.
    if (reel.etiquetas?.por === 'claude') {
      await db.from('agent_reels').update({ estado: 'etiquetado', error: '', updated_at: ahora() }).eq('id', reel.id)
      log(`= etiquetado ${reel.id} — ya lo había hecho Claude`)
      return
    }

    // El contexto de la identidad, si el reel pertenece a una. Es lo que hace
    // que el análisis se lea con los ojos de ese creador y no en abstracto.
    let contexto = ''
    if (reel.identity_id) {
      const { data: ident } = await db.from('agent_identities')
        .select('nombre, contexto, reglas').eq('id', reel.identity_id).maybeSingle()
      if (ident?.contexto) {
        contexto = `\n\nEste reel es de ${ident.nombre}. Lo que se sabe de cómo trabaja:\n${ident.contexto.slice(0, 4000)}`
      }
    }

    const frases = (reel.frases || []).filter(f => f.texto)
    const lineas = frases.length ? frases.map(f => f.texto) : reel.transcripcion.split(/(?<=[.!?])\s+/)
    const numeradas = lineas.map((t, i) => `${i}. ${t}`).join('\n')

    // Tres intentos: si el JSON no vale —por forma o porque una etiqueta no está
    // en su lista— se le dice EXACTAMENTE qué falló y se repite. Decirle el
    // motivo es lo que hace que el segundo intento acierte; repetir la misma
    // petición a secas suele devolver el mismo error.
    let out = null
    let quien = 'local'
    let ultimoFallo = ''
    // Con Claude en pausa (sin crédito, caído), Jev antes que el local.
    if (!modelo.claudeListo() && jev?.disponible()) {
      try {
        out = await jev.etiqueta(lineas)
        quien = 'jev'
      } catch (err) {
        log(`Jev no pudo etiquetar (${String(err.message).slice(0, 120)}); sigo con el modelo local`)
      }
    }
    for (let intento = 1; !out && intento <= 3; intento++) {
      const aviso = ultimoFallo ? `\n\nEl intento anterior falló: ${ultimoFallo}. Devuelve SOLO el JSON.` : ''
      const { texto: txt, por } = await modelo.pide({
        system: SISTEMA + contexto,
        user: `Transcripción numerada:\n\n${numeradas}${aviso}`,
        maxTokens: 1200,
      })
      quien = por
      try {
        out = validaEtiquetas(sacaJson(txt), { ultimo: intento === 3 })
      } catch (e) {
        ultimoFallo = String(e.message).slice(0, 160)
        if (intento === 3) throw new Error(`El modelo no devolvió un JSON válido: ${ultimoFallo}`)
      }
    }

    // Los papeles vuelven por número de línea. Lo que el modelo no clasifique o
    // clasifique con un valor que no existe se queda en planteamiento.
    const porIndice = new Map()
    for (const f of out.frases) {
      const i = Number(f?.i)
      if (Number.isInteger(i) && ROLES.includes(f?.rol)) porIndice.set(i, f.rol)
    }
    const base = frases.length
      ? frases
      : reel.transcripcion.split(/(?<=[.!?])\s+/).map(t => ({ texto: t.trim(), inicio_s: null }))

    await db.from('agent_reels').update({
      etiquetas: {
        tema: String(out.tema || '').slice(0, 120),
        tipo_gancho: String(out.tipo_gancho || '').slice(0, 40),
        estructura: String(out.estructura || '').slice(0, 40),
        cta: String(out.cta || '').slice(0, 200),
        tipo: out.tipo || '',
        // Quién lo etiquetó: lo del modelo local y lo de Jev es un borrador a revisar.
        por: quien,
        ...(out.confianza != null ? { confianza: Math.round(out.confianza * 100) / 100 } : {}),
      },
      frases: base.map((f, i) => ({
        texto: f.texto,
        rol: porIndice.get(i) || 'planteamiento',
        inicio_s: f.inicio_s ?? null,
      })),
      estado: 'etiquetado',
      error: '',
      updated_at: ahora(),
    }).eq('id', reel.id)

    log(`✓ etiquetado ${reel.id} (${quien}) — ${out.tema} / ${out.tipo_gancho}`)
  }

  // Lo que queda en el disco y en el reel cuando un trabajo ya no se reintenta.
  async function recoge(job, msg) {
    const id = job.payload?.reelId
    if (!id) return
    // El audio de un reel que ya no se va a reintentar no se queda en el disco.
    for (const ext of ['mp3', 'video']) await rm(enDisco(id, ext), { force: true }).catch(() => {})
    await estadoReel(id, 'error', { error: msg })
  }

  return { descargar, transcribir, etiquetar, recoge }
}
