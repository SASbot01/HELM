// HELM — el worker del Agent OS.
//
// Come de la tabla `agent_jobs`, un trabajo cada vez. Aquí solo queda el
// montaje: qué ejecuta cada tipo de trabajo (PASOS), los relojes y el bucle.
// Lo demás vive en api/_lib/agentes/:
//
//   registro.js         los tipos de trabajo: carril, tope y si necesitan a Claude
//   cola.js             coger, cerrar, fallar y encolar
//   modelo.js           quién contesta: Claude y, si no puede, el modelo local
//   corpus.js           el recorrido de un reel: descargar → transcribir → etiquetar
//   estudio-creador.js  el estudio de cada creador de referencia
//
// y la salud (qué fallo se reintenta, el corte de Claude, el tope de cada
// trabajo, los avisos) en api/_lib/salud-agentes.js.
//
// Por qué un proceso aparte y no un endpoint: transcribir un reel de 60 s en
// esta máquina (4 núcleos, sin GPU) tarda entre 20 y 40 segundos. Eso no cabe
// en una petición HTTP, y si se cae a mitad no se puede reintentar solo.
//
// Un solo worker a la vez (ver cola.js).
//
//   node scripts/agents-worker.mjs --comprueba
//     carga todo, mira que el registro y PASOS cuadren y sale sin tocar la cola.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'
import { createClient } from '@supabase/supabase-js'

// El límite de tiempo del modelo, ANTES de cargar llm.js: ese módulo lo lee al
// importarse. Por eso las importaciones de abajo son dinámicas.
//
// El valor por defecto de HELM es 85 s, que es lo correcto para el chat: nadie
// espera minuto y medio mirando una pantalla. Aquí es al revés — esto corre en
// segundo plano, sin nadie delante, y en CPU sin GPU un modelo de 7B tarda
// varios minutos en escribir el JSON de un guion largo. Con 85 s el etiquetado
// no llegaba a terminar nunca.
process.env.HELM_LLM_TIMEOUT_MS ||= '600000'

const SOLO_COMPROBAR = process.argv.includes('--comprueba')

const SUPABASE_URL = process.env.SUPABASE_URL
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY
if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error('[agents] Faltan SUPABASE_URL o SUPABASE_SERVICE_KEY. Se esperaba .env.server.')
  process.exit(1)
}
const db = createClient(SUPABASE_URL, SUPABASE_KEY)

const ahora = () => new Date().toISOString()
const log = (...a) => console.log(`[agents ${new Date().toISOString()}]`, ...a)
const duerme = (ms) => new Promise(r => setTimeout(r, ms))

// Dónde viven el audio y el entorno de Python. Fuera del repo a propósito: son
// datos y binarios, no código, y el audio pesa.
const BASE = process.env.AGENTS_DIR || '/home/s4sf/helm-agents'
const RUTAS = {
  audio: path.join(BASE, 'audio'),
  python: process.env.AGENTS_PYTHON || path.join(BASE, 'venv/bin/python'),
  ytdlp: process.env.AGENTS_YTDLP || path.join(BASE, 'venv/bin/yt-dlp'),
  transcribe: path.resolve(new URL('.', import.meta.url).pathname, 'agents-transcribe.py'),
  whisper: process.env.AGENTS_WHISPER_MODEL || 'small',
}

const ESPERA_VACIO_MS = 5000 // cuánto duerme cuando no hay nada que hacer

// ── Las piezas ──────────────────────────────────────────────────────────────

const { CARRILES, descuadres } = await import('../api/_lib/agentes/registro.js')
const { creaCola } = await import('../api/_lib/agentes/cola.js')
const { creaModelo } = await import('../api/_lib/agentes/modelo.js')
const { creaCorpus } = await import('../api/_lib/agentes/corpus.js')
const { creaEstudioCreador } = await import('../api/_lib/agentes/estudio-creador.js')
// Qué fallo se reintenta, cuál se avisa y cuándo se corta Claude.
const { claudeCortado, estadoClaude, cortaClaude, revisaClaude, sondaClaude, topeMin, conTope, avisaCausa, escribeEstado } = await import('../api/_lib/salud-agentes.js')
// Cada trabajo corre con su perfil en el contexto: lo que gaste en Claude se
// cobra en créditos a la agencia de ese perfil (ver api/_lib/creditos.js).
const { enContexto } = await import('../api/_lib/contexto.js')
const { llmChat } = await import('../api/_lib/llm.js')
const { claudeTurno } = await import('../api/_lib/anthropic.js')

const CLAUDE_KEY = process.env.AGENTS_ANTHROPIC_KEY || process.env.ANTHROPIC_API_KEY || ''
const CLAUDE_MODELO = process.env.AGENTS_CLAUDE_MODEL || 'claude-haiku-4-5'
// Con clave de Claude configurada, sin Claude el etiquetado espera: lo del 7B
// local entraba al corpus como si valiese. HELM_ETIQUETAR_LOCAL=1 vuelve a lo de antes.
const ETIQUETA_EL_LOCAL = !CLAUDE_KEY || process.env.HELM_ETIQUETAR_LOCAL === '1'

const cola = creaCola({ db, log })
const modelo = creaModelo({ db, log, clave: CLAUDE_KEY, modelo: CLAUDE_MODELO, etiquetaElLocal: ETIQUETA_EL_LOCAL, claudeTurno, llmChat })

// Los reels pegados con un enlace de Drive se bajan con la cuenta de servicio.
// La «0 · Entrada» ya no se vigila sola: ordenar lo grabado en Drive se hace
// por el conector de Claude (api/mcp), no aquí.
const { descargar: bajaDeDrive, archivo: archivoDrive } = await import('../api/_lib/drive-helm.js')
// Jev etiqueta cuando Claude no puede, antes que el 7B local: clasificar es
// justo lo que hace bien y justo lo que al local se le da mal.
const { jevDisponible, etiquetaConJev } = await import('../api/_lib/jev.js')
// Apify: el plan B cuando Instagram pide sesión para enseñar un reel.
const { apifyListo, reelPorUrl } = await import('../api/_lib/apify.js')

const corpus = creaCorpus({
  db, log, encola: cola.encola, modelo, ejecuta: promisify(execFile), rutas: RUTAS,
  drive: { descargar: bajaDeDrive, archivo: archivoDrive },
  jev: { disponible: jevDisponible, etiqueta: etiquetaConJev },
  apify: { listo: apifyListo, reel: reelPorUrl },
})
const estudioCreador = creaEstudioCreador({ db, log, encola: cola.encola, clave: CLAUDE_KEY, claudeTurno })

// ── Lo que ejecuta cada tipo de trabajo ─────────────────────────────────────

// El equipo de cada perfil (api/_lib/equipo.js): a partir de las 6:00 de
// Madrid se encola el director de cada perfil activo, y él reparte.
const { ejecutaAgente, miraAgenda, miraProgramador, miraVirales, cierraHuerfanas } = await import('../api/_lib/equipo.js')
// Las noticias del día (api/_lib/noticias.js): desde las 5:30, para los
// perfiles con la sección encendida, salvo los que van a demanda.
const { generaNoticias, miraNoticias } = await import('../api/_lib/noticias.js')
// El diario de cada comunidad (api/_lib/redaccion.js), por ediciones.
const { generaArticulo, miraRedaccion } = await import('../api/_lib/redaccion.js')
// El estudio de clientes (api/_lib/avatar.js): a petición, no por horario.
const { generaAvatar } = await import('../api/_lib/avatar.js')
// El radar de tecnología (api/_lib/radar.js): una pasada al día y a petición.
const { generaRadar, miraRadar } = await import('../api/_lib/radar.js')
// Métricas de Instagram (api/_lib/metricas-ig.js): todas las cuentas
// conectadas, tengan equipo de agentes o no.
const { miraMetricas, sincronizaMetricas } = await import('../api/_lib/metricas-ig.js')
// Test de ads (api/_lib/ads.js): a los 5 días de un ad publicado, se cuenta su
// conversión por UTM y se deja el veredicto.
const { estudiaAd } = await import('../api/_lib/ads.js')
// Web Creator (api/_lib/webcreator.js): cuando un contacto pasa a «En
// fabricación», se estudia su sector y se prepara el prompt de su web.
const { miraFabricacion, generaEstudioWeb } = await import('../api/_lib/webcreator.js')
// El estudio de contenido del Informe (api/_lib/estudio-contenido/generar.js):
// a petición y, los lunes desde las 6:30, solo para los perfiles de la casa.
const { generaEstudio: generaEstudioContenido, miraEstudiosContenido } = await import('../api/_lib/estudio-contenido/generar.js')
// Los departamentos (api/_lib/departamentos): reglas sobre el CRM que proponen.
const { trabajoDepartamentos, miraDepartamentos } = await import('../api/_lib/departamentos/index.js')
// El Editor de reels (api/_lib/editor/trabajo.js): la API sube el vídeo y
// encola; aquí se transcribe palabra a palabra, se monta y se cobra.
const { editorRender, reintentaCobros, cierraColgadas, edicionFallida } = await import('../api/_lib/editor/trabajo.js')
const { limpiaEdiciones } = await import('../api/_lib/editor/archivos.js')
const editaReel = (job) => editorRender(job, { db, log, py: RUTAS.python, script: RUTAS.transcribe, modelo: RUTAS.whisper })

const PASOS = {
  'editor-render': editaReel,
  noticias: generaNoticias, articulo: generaArticulo, equipo: ejecutaAgente, avatar: generaAvatar, radar: generaRadar,
  'estudio-contenido': generaEstudioContenido, estudiar: estudioCreador.estudiar,
  metricas: sincronizaMetricas, departamentos: trabajoDepartamentos, 'ad-estudio': estudiaAd, 'web-estudio': generaEstudioWeb,
  descargar: corpus.descargar, transcribir: corpus.transcribir, etiquetar: corpus.etiquetar,
}

const malos = descuadres(PASOS)
if (malos.length) {
  console.error(`[agents] El registro de trabajos no cuadra con el worker:\n  · ${malos.join('\n  · ')}`)
  process.exit(1)
}
if (SOLO_COMPROBAR) {
  console.log(`[agents] todo carga y cuadra: ${Object.keys(PASOS).length} tipos de trabajo en ${CARRILES.length} carriles. Clave de Claude: ${CLAUDE_KEY ? 'sí' : 'no'}. Apify: ${apifyListo() ? 'sí' : 'no'}.`)
  process.exit(0)
}

// ── Los relojes ─────────────────────────────────────────────────────────────

let parando = false

// Con su propio temporizador y su cerrojo, no entre trabajo y trabajo: una
// transcripción larga los retrasaría más de una hora, y dos pasadas a la vez
// se pisarían.
function relojPropio(cadaMs, pasada) {
  let enMarcha = false
  const tic = async () => {
    if (enMarcha || parando) return
    enMarcha = true
    try { await pasada() } finally { enMarcha = false }
  }
  tic()
  const reloj = setInterval(tic, cadaMs)
  return { para: () => clearInterval(reloj), enMarcha: () => enMarcha }
}

// El vigilante del Media buyer: sin IA, cada media hora; solo puede FRENAR
// (pausar si se pasa del tope). Es el freno del gasto.
const { vigilante: vigilanteAds } = await import('../api/_lib/departamentos/media-buyer.js')
async function vigilaAds() {
  const r = await vigilanteAds().catch(e => { log('no pude vigilar el gasto de Meta Ads:', e.message); return [] })
  const frenadas = (r || []).filter(x => x?.accion && x.accion !== 'ok' && x.accion !== 'nada')
  if (frenadas.length) log(`vigilante de Meta Ads: ${frenadas.map(x => `${x.cuenta} ${x.accion}`).join(', ')}`)
}

// Email marketing (api/_lib/email/motor.js): cada minuto, lo que toque de las
// campañas activas, por la cuenta de Resend de cada perfil. Un correo
// programado a las 9:00 no puede esperar a que acabe una transcripción.
const { enviaCorreos } = await import('../api/_lib/email/motor.js')
async function mandaCorreos() {
  const r = await enviaCorreos({ db, log }).catch(e => { log('no pude mandar los correos de las campañas:', e.message); return [] })
  const n = (r || []).reduce((t, x) => t + (x.enviados || 0), 0)
  if (n) log(`email marketing: ${n} correo(s) enviado(s)`)
}

// Lo que se mira entre trabajo y trabajo. Cada uno decide si le toca (la hora,
// el día) y encola con una clave que lleva la fecha: mirar de más no repite nada.
// `claude`: con Claude cortado no se mira — fallaría igual cada mañana, y al
// volver se encola lo de hoy sin más.
const MINUTO = 60_000
const VISTAZOS = [
  { cadaMs: 30 * MINUTO, claude: true, mira: estudioCreador.miraEstudios, que: 'si toca estudiar a algún creador' },
  { cadaMs: MINUTO, claude: true, mira: miraAgenda, que: 'la agenda del equipo' },
  { cadaMs: MINUTO, claude: true, mira: miraProgramador, que: 'el programador semanal' },
  { cadaMs: MINUTO, claude: true, mira: miraVirales, que: 'el agente de virales' },
  { cadaMs: MINUTO, claude: true, mira: miraNoticias, que: 'las noticias del día' },
  { cadaMs: MINUTO, claude: true, mira: miraRedaccion, que: 'la redacción del diario' },
  { cadaMs: MINUTO, claude: true, mira: miraRadar, que: 'el radar' },
  { cadaMs: MINUTO, claude: true, mira: miraEstudiosContenido, que: 'los estudios de contenido del lunes' },
  { cadaMs: MINUTO, mira: miraMetricas, que: 'las métricas del día' },
  { cadaMs: MINUTO, mira: miraFabricacion, que: 'las webs en fabricación' },
  { cadaMs: MINUTO, mira: miraDepartamentos, que: 'los agentes de departamento' },
  { cadaMs: 60 * MINUTO, mira: limpiaEditor, que: 'la limpieza del editor de reels' },
].map(v => ({ ...v, ultimo: 0 }))

// Cada hora: lo de más de 7 días (originales, recursos y editados) y las
// subidas abandonadas se borran, las ediciones que se quedaron colgadas pasan
// a error y se reintentan los cobros que no se pudieron apuntar.
async function limpiaEditor() {
  const n = await limpiaEdiciones().catch(e => { log('no pude limpiar el editor de reels:', e.message); return 0 })
  if (n) log(`editor de reels: ${n} edición(es) viejas o subidas abandonadas borradas del disco`)
  const k = await cierraColgadas({ db, log }).catch(e => { log('no pude cerrar las ediciones colgadas del editor de reels:', e.message); return 0 })
  if (k) log(`editor de reels: ${k} edición(es) colgadas pasadas a error`)
  const c = await reintentaCobros({ db, log }).catch(e => { log('no pude reintentar los cobros del editor de reels:', e.message); return 0 })
  if (c) log(`editor de reels: ${c} cobro(s) pendiente(s) apuntado(s)`)
}

async function echaVistazos() {
  const conClaude = !claudeCortado()
  for (const v of VISTAZOS) {
    if (Date.now() - v.ultimo < v.cadaMs || (v.claude && !conClaude)) continue
    v.ultimo = Date.now()
    await v.mira().catch(e => log(`no pude mirar ${v.que}:`, e.message))
  }
}

// ── Cuando un trabajo falla ─────────────────────────────────────────────────

async function fallo(job, err) {
  const { msg, causa, agotado } = await cola.fallo(job, err)
  if (agotado) {
    await corpus.recoge(job, msg)
    // Una edición del Editor de reels cuyo trabajo ya no se reintenta no se
    // queda «en cola» para siempre (si editorRender no llegó a apuntarlo).
    if (job.tipo === 'editor-render') await edicionFallida(job, msg, { db }).catch(e => log('no pude cerrar la edición fallida:', e.message))
  }
  if (causa) {
    cortaClaude(causa, msg)
    await avisaCausa(db, causa, job, msg)
  }
}

// ── Bucle ───────────────────────────────────────────────────────────────────

// Con un trabajo colgado se sale con error para que systemd arranque otro
// worker: es la única forma de soltarlo (y a los procesos que haya lanzado).
let salida = 0
let enCurso = null
const ARRANCADO = ahora()
const late = () => escribeEstado({
  pid: process.pid, arrancado: ARRANCADO, claude: estadoClaude(), claveClaude: Boolean(CLAUDE_KEY),
  etiquetaElLocal: ETIQUETA_EL_LOCAL, apify: apifyListo(), trabajo: enCurso, parando,
})
for (const s of ['SIGINT', 'SIGTERM']) {
  process.on(s, () => { log('parando al acabar el trabajo en curso…'); parando = true })
}

async function bucle() {
  log(`arrancado. audio en ${RUTAS.audio}, whisper "${RUTAS.whisper}"`)
  const huerfanos = await cola.sueltaHuerfanos()
  if (huerfanos) log(`${huerfanos} trabajo(s) a medias devueltos a la cola`)
  await cierraHuerfanas().catch(e => log('no pude cerrar las ejecuciones a medias:', e.message))
  const relojAds = relojPropio(30 * MINUTO, vigilaAds)
  const relojCorreos = relojPropio(MINUTO, mandaCorreos)
  // El corte de Claude vive en memoria y un reinicio lo olvida: se pregunta
  // una vez al arrancar (un token) para no descubrirlo con los trabajos de la mañana.
  if (CLAUDE_KEY) {
    const causa = await sondaClaude({ apiKey: CLAUDE_KEY, model: CLAUDE_MODELO })
    if (cortaClaude(causa, 'al arrancar')) {
      log(`Claude no contesta (${causa}): lo que depende de él queda en pausa hasta que vuelva.`)
      await avisaCausa(db, causa)
    }
  }
  late()
  const relojLatido = setInterval(late, 30_000)
  while (!parando) {
    let job = null
    try {
      if (await revisaClaude({ apiKey: CLAUDE_KEY, model: CLAUDE_MODELO })) log('Claude vuelve a contestar: se retoma lo programado')
      await echaVistazos()
      job = await cola.coge()
      if (!job) { await duerme(ESPERA_VACIO_MS); continue }

      const paso = PASOS[job.tipo]
      if (!paso) throw new Error(`Tipo de trabajo desconocido: ${job.tipo}`)
      // El estudio de contenido pedido a mano se cobra como del panel; el de
      // los lunes y todo lo demás, como automático.
      const origen = job.tipo === 'estudio-contenido' && job.payload?.origen === 'panel' ? 'panel' : 'auto'
      enCurso = { id: job.id, tipo: job.tipo, desde: ahora(), clientId: job.payload?.clientId || null }
      await conTope(
        enContexto({ clientId: job.payload?.clientId || null, origen }, () => paso(job)),
        topeMin(job.tipo) * 60_000, `El trabajo de «${job.tipo}»`,
      )
      await cola.hecho(job)
    } catch (err) {
      if (job) { try { await fallo(job, err) } catch (e) { log('error registrando el fallo:', e.message) } }
      else { log('error en el bucle:', err.message); await duerme(ESPERA_VACIO_MS) }
      // El trabajo colgado sigue corriendo por detrás: no se coge otro encima.
      if (err?.tope) { log('trabajo colgado: salgo para que systemd arranque un worker limpio'); salida = 1; parando = true }
    } finally {
      enCurso = null
    }
  }
  relojAds.para()
  relojCorreos.para()
  clearInterval(relojLatido)
  await late()
  // Si había una pasada de correos a medias, se la deja acabar: cortarla entre
  // «Resend lo aceptó» y «apuntado» obligaría a rematarla en la siguiente.
  for (let i = 0; relojCorreos.enMarcha() && i < 120; i++) await duerme(500)
  log('parado.')
  process.exit(salida)
}

bucle()
