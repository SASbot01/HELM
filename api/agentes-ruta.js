// HELM — La ruta de los agentes: el mapa de todo lo que corre solo, con su pulso.
//
// Detrás de /helm-agentsroute. Es de la casa: solo lo ve quien administra la
// agencia de la plataforma (HELM_RUTA_AGENCIA, por defecto «silvestreai») o la
// plataforma. A cualquier otra sesión se le contesta 404, como si no existiese.
//
// El mapa (qué agentes hay, quién los dispara, con qué modelo y qué dejan) va
// AQUÍ y no en el front a propósito: el bundle lo descarga cualquiera, y esto
// es cómo está montada la casa por dentro. La página solo sabe pintar lo que
// le llega.
//
// Además del mapa dice qué hay que hacer (`quehacer`): lo roto primero, con a
// quién le toca. Sale de las mismas cifras, no de una lista a mano.
//
// No guarda nada: el pulso sale de agent_jobs, agent_ejecuciones,
// helm_propuestas, agent_reels y del estado que el worker deja en un fichero
// (api/_lib/salud-agentes.js). Solo lee.
import { supabase } from './lib/supabase.js'
import { wrap } from './_lib/auth.js'
import { todasLasFilas } from './_lib/filas.js'
import { clasifica, leeEstado, topeMin } from './_lib/salud-agentes.js'
import { CARRILES, carrilDe, tiposDe } from './_lib/agentes/registro.js'
import { pideSesion } from './_lib/agentes/corpus.js'
import { CLAVES as DEPARTAMENTOS, TOPE_PENDIENTES, TOPE_SIN_CASO, MUESTRA_SIN_CASO } from './_lib/departamentos/index.js'
import { sinPermisoDeInstagram } from './_lib/metricas-ig.js'

const AGENCIA = () => process.env.HELM_RUTA_AGENCIA || 'silvestreai'
const DIAS = 14
const DIA_MS = 86_400_000
const ACTIVIDAD = 14 // cuántos trabajos recientes se enseñan
const H48 = 48 * 3600_000
// Un fallo suelto es un aviso; «roto» es fallar seguido sin un acierto reciente,
// o fallar por algo que no se arregla solo (la clave, el saldo).
const RACHA_ROTO = 3
const NO_SE_ARREGLA_SOLO = new Set(['claude-clave', 'claude-saldo'])

// ── El mapa ─────────────────────────────────────────────────────────────────
// `trabajo`: el tipo en agent_jobs. `agente`: el de agent_ejecuciones (equipo).
// `departamento`: el de helm_propuestas. `claude`: sin la clave no corre.
// `aDemanda`: sus errores son respuestas a quien lo usa («ese creador no
// existe»), no averías: nunca cuenta como roto.

const SONNET = 'Claude Sonnet'
const HAIKU = 'Claude Haiku'
const OPUS = 'Claude Opus'
const REGLAS = 'Reglas, sin IA'

const TRONCO = [
  { id: 'entradas', nombre: 'Quién lo pide', que: 'El reloj del worker (cada minuto), el panel, el bot de Telegram y el conector MCP.' },
  { id: 'cola', nombre: 'La cola', que: 'agent_jobs: un trabajo por fila, con su clave para no repetirse y hasta 3 intentos.' },
  { id: 'worker', nombre: 'Un solo worker', que: 'helm-agents.service: coge un trabajo cada vez, por carriles. Primero lo que alguien está esperando, luego lo del día y, cuando no hay otra cosa, el corpus.' },
  { id: 'salidas', nombre: 'Lo que deja', que: 'Memoria y guiones en borrador, propuestas que alguien aprueba, noticias, informes y avisos.' },
]

const CAPAS = [
  {
    id: 'corpus', titulo: 'Corpus de referencia', cadena: true,
    nota: 'Cada reel que se pega pasa por los cuatro pasos, en orden. Lo que sale alimenta a los guionistas.',
    nodos: [
      { id: 'descargar', trabajo: 'descargar', nombre: 'Descargar', que: 'Baja el audio del reel. Si Instagram pide sesión, lo baja por Apify.', motor: 'yt-dlp → Apify', cuando: 'Al pegar un enlace' },
      { id: 'transcribir', trabajo: 'transcribir', nombre: 'Transcribir', que: 'Pasa el audio a texto, frase a frase.', motor: 'Whisper, en el minipc', cuando: 'Tras descargar' },
      { id: 'etiquetar', trabajo: 'etiquetar', nombre: 'Etiquetar', que: 'Clasifica gancho, estructura y papel de cada frase. Sin Claude ni Jev, espera: el 7B local ya no etiqueta.', motor: `${HAIKU} → Jev`, cuando: 'Tras transcribir', claude: 'espera' },
      { id: 'estudiar', trabajo: 'estudiar', nombre: 'Estudiar', que: 'Con 3 reels nuevos de un creador, escribe qué le funciona y por qué.', motor: SONNET, cuando: 'Cada 30 min, si hay reels nuevos', claude: true },
    ],
  },
  {
    id: 'equipo', titulo: 'El equipo de cada perfil', trabajo: 'equipo',
    nota: 'El director corre cada mañana desde las 6:00 y reparte encargos a los demás; el guionista va el último. Comparten memoria. Solo dejan borradores y tareas propuestas: nadie publica ni toca el CRM.',
    nodos: [
      { id: 'director', agente: 'director', nombre: 'Director', que: 'Mira calendario, agenda y tareas, deja el plan del día y reparte.', motor: SONNET, cuando: 'Cada día, 6:00', claude: true, manda: true },
      { id: 'investigador', agente: 'investigador', nombre: 'Investigador', que: 'Saca del corpus los temas y ganchos que se repiten.', motor: HAIKU, cuando: 'Si lo encarga el director', claude: true },
      { id: 'analista', agente: 'analista', nombre: 'Analista', que: 'Compara las métricas de los reels propios, con cifras.', motor: HAIKU, cuando: 'Si lo encarga el director', claude: true },
      { id: 'productor', agente: 'productor', nombre: 'Productor', que: 'Sigue cada pieza de guion a publicado y avisa de lo atascado.', motor: HAIKU, cuando: 'Si lo encarga el director', claude: true },
      { id: 'comercial', agente: 'comercial', nombre: 'Comercial', que: 'Repasa leads, llamadas y cobros. Avisa; no escribe a nadie.', motor: HAIKU, cuando: 'Si lo encarga el director', claude: true },
      { id: 'guionista', agente: 'guionista', nombre: 'Guionista', que: 'Escribe los guiones del día y los deja como borrador.', motor: SONNET, cuando: 'El último, tras los demás', claude: true },
      { id: 'informe', agente: 'informe', nombre: 'Informe', que: 'Cruza contenido, leads y ventas de la semana.', motor: SONNET, cuando: 'Los lunes', claude: true },
      { id: 'programador', agente: 'programador', nombre: 'Programador', que: 'Prepara el contenido de la semana entrante.', motor: SONNET, cuando: 'Los lunes, 6:00', claude: true },
      { id: 'virales', agente: 'virales', nombre: 'Virales', que: 'Busca qué está funcionando fuera.', motor: SONNET, cuando: 'Los lunes', claude: true },
      { id: 'editor', agente: 'editor', nombre: 'Editor', que: 'Propone el montaje de un reel.', motor: HAIKU, cuando: 'A mano', claude: true },
    ],
  },
  {
    id: 'departamentos', titulo: 'Departamentos', cadena: true,
    nota: `Una pasada al día por perfil desde las 6:45, uno detrás de otro (5 min como mucho cada uno). No usan IA: son reglas sobre el CRM. No hacen nada solos: proponen, y alguien aprueba. Cada agente deja como mucho ${TOPE_PENDIENTES} propuestas pendientes por perfil; si las últimas ${MUESTRA_SIN_CASO} caducaron sin respuesta, baja a ${TOPE_SIN_CASO}.`,
    trabajo: 'departamentos',
    nodos: [
      { id: 'limpieza-crm', nombre: 'Limpieza del CRM', que: 'Duplicados y fichas a medias.' },
      { id: 'cobrador', nombre: 'Cobrador', que: 'Cuotas que vencen.' },
      { id: 'conciliacion', nombre: 'Conciliación', que: 'Cobros sin casar con su venta.' },
      { id: 'caja', nombre: 'Caja', que: 'Previsión de cobros y pagos.', propone: false },
      { id: 'comisiones', nombre: 'Comisiones', que: 'Lo que toca a cada closer.' },
      { id: 'seguimiento', nombre: 'Seguimiento', que: 'Leads que se enfrían.' },
      { id: 'llamadas', nombre: 'Llamadas', que: 'Llamadas sin resultado apuntado.' },
      { id: 'prospector', nombre: 'Prospector', que: 'A quién escribir hoy.' },
      { id: 'bienvenida', nombre: 'Bienvenida', que: 'Clientes nuevos sin acoger.' },
      { id: 'documentacion', nombre: 'Documentación', que: 'Papeles que faltan.' },
      { id: 'postventa', nombre: 'Postventa', que: 'Clientes sin noticias.' },
      { id: 'resenas', nombre: 'Reseñas', que: 'A quién pedírsela.' },
      { id: 'guionista-ventas', nombre: 'Guionista de ventas', que: 'Mensajes para el equipo comercial.' },
      { id: 'anuncios', nombre: 'Anuncios', que: 'Qué creatividad probar.' },
      { id: 'media-buyer', nombre: 'Media buyer', que: 'Presupuesto de Meta Ads. Sin tope: frena gasto.' },
      { id: 'director', nombre: 'Director', que: 'El parte: resume lo propuesto.', propone: false },
    ].map(n => ({ ...n, departamento: n.id, id: `dep-${n.id}`, motor: REGLAS, cuando: 'Cada día, 6:45' })),
  },
  {
    id: 'contenido', titulo: 'Contenido programado',
    nota: 'Cada uno con su reloj; todos pasan por la misma cola.',
    nodos: [
      { id: 'noticias', trabajo: 'noticias', nombre: 'Noticias', que: 'Las breves del día de cada perfil con la sección encendida.', motor: SONNET, cuando: 'Cada día, 5:30', claude: true },
      { id: 'articulo', trabajo: 'articulo', nombre: 'Redacción', que: 'Los artículos del diario, por ediciones.', motor: OPUS, cuando: 'Tres ediciones al día', claude: true },
      { id: 'radar', trabajo: 'radar', nombre: 'Radar', que: 'Qué se mueve en el sector. Solo en el perfil de la casa.', motor: SONNET, cuando: 'A mano (o diario, 7:00)', claude: true },
      { id: 'estudio-contenido', trabajo: 'estudio-contenido', nombre: 'Estudio de contenido', que: 'El informe semanal del Instagram propio.', motor: SONNET, cuando: 'Los lunes, o a mano', claude: true },
      { id: 'avatar', trabajo: 'avatar', nombre: 'Avatar', que: 'El cliente ideal, a partir de las fichas.', motor: `${HAIKU} + Sonnet`, cuando: 'A mano', claude: true },
      { id: 'web-estudio', trabajo: 'web-estudio', nombre: 'Web Creator', que: 'El estudio previo de cada web en fabricación.', motor: SONNET, cuando: 'Al entrar un contacto en la etapa' },
      { id: 'ad-estudio', trabajo: 'ad-estudio', nombre: 'Estudio de anuncio', que: 'Cruza cada anuncio con las conversiones que trajo y da el veredicto.', motor: REGLAS, cuando: 'A los 5 días de publicarlo' },
      { id: 'metricas', trabajo: 'metricas', nombre: 'Métricas de Instagram', que: 'Baja de Meta las cifras de cada cuenta. Sin permiso, una vez al día.', motor: 'API de Meta', cuando: 'Cada 3 h desde las 6:00' },
      { id: 'editor-render', trabajo: 'editor-render', nombre: 'Editor de reels', que: 'Monta el vídeo subido. Va por delante de todo: hay alguien esperando.', motor: 'ffmpeg + Whisper', cuando: 'Al subir un vídeo' },
    ],
  },
  {
    id: 'relojes', titulo: 'Con reloj propio',
    nota: 'No esperan a la cola: corren dentro del worker con su temporizador y su cerrojo.',
    nodos: [
      { id: 'vigilante-ads', nombre: 'Vigilante de Meta Ads', que: 'El freno del gasto: pausa lo que se pasa de presupuesto.', motor: REGLAS, cuando: 'Cada 30 min', siempre: true },
      { id: 'correos', nombre: 'Email marketing', que: 'Manda lo que toque de las campañas activas.', motor: 'Resend', cuando: 'Cada minuto', siempre: true },
      { id: 'limpieza-editor', nombre: 'Limpieza del editor', que: 'Borra ediciones viejas y cierra las colgadas.', motor: REGLAS, cuando: 'Cada hora', siempre: true },
    ],
  },
  {
    id: 'conversacion', titulo: 'Conversación',
    nota: 'Fuera de la cola: contestan en el momento, dentro de la API.',
    nodos: [
      { id: 'telegram', nombre: 'Bot de la agencia', que: 'Telegram: consulta y, con aprobación, actúa sobre los perfiles.', motor: SONNET, cuando: 'Al escribirle', claude: true, fuera: true },
      { id: 'conector', agente: 'conector', nombre: 'Conector MCP', que: 'Claude (escritorio) entra a HELM con las herramientas de cada perfil.', motor: 'El Claude de quien lo usa', cuando: 'Al usarlo', aDemanda: true },
    ],
  },
]

// ── El pulso ────────────────────────────────────────────────────────────────

/** Los tipos de trabajo que salen en el mapa: tienen que ser los del registro. */
export function trabajosDelMapa() {
  const t = new Set()
  for (const capa of CAPAS) {
    if (capa.trabajo) t.add(capa.trabajo)
    for (const n of capa.nodos) if (n.trabajo) t.add(n.trabajo)
  }
  return t
}

const bien = (f) => f.estado === 'hecho' || f.estado === 'ok'

/**
 * La salud de un nodo a partir de sus resultados (`filas`: { estado: 'hecho' |
 * 'ok' | 'error', en, error }), del más nuevo al más viejo o en cualquier orden.
 * → { estado: 'ok'|'aviso'|'error'|'sin-datos', ok, err, ultimoOk, ultimoError, error, causa }
 */
export function saludDe(filas, ahora = Date.now()) {
  const cerradas = (filas || []).filter(f => f.en && (bien(f) || f.estado === 'error'))
    .sort((a, b) => new Date(b.en) - new Date(a.en))
  const ok = cerradas.filter(bien)
  const err = cerradas.filter(f => f.estado === 'error')
  const s = {
    estado: 'sin-datos', ok: ok.length, err: err.length,
    ultimoOk: ok[0]?.en || null, ultimoError: err[0]?.en || null,
    error: err[0] ? String(err[0].error || '').slice(0, 160) : null,
    causa: err[0] ? clasifica({ message: err[0].error }).causa : null,
  }
  if (!cerradas.length) return s
  const recientes = cerradas.filter(f => ahora - new Date(f.en).getTime() < H48)
  const okRecientes = recientes.filter(bien).length
  if (bien(cerradas[0])) s.estado = recientes.length - okRecientes > okRecientes ? 'aviso' : 'ok'
  else {
    const racha = cerradas.findIndex(bien)
    const seguidos = racha === -1 ? cerradas.length : racha
    s.estado = NO_SE_ARREGLA_SOLO.has(s.causa) || (!okRecientes && seguidos >= RACHA_ROTO) ? 'error' : 'aviso'
  }
  return s
}

/** La salud de un departamento por lo que pasa con sus propuestas (`filas`: { estado }). */
export function saludPropuestas(filas) {
  const n = (e) => (filas || []).filter(f => f.estado === e).length
  const total = (filas || []).length
  const respondidas = total - n('pendiente') - n('caducada')
  const s = { estado: 'sin-datos', pendientes: n('pendiente'), caducadas: n('caducada'), respondidas, total }
  if (!total) return s
  // Nadie le hace caso: caducan muchas y se responde a menos de una de cada diez.
  s.estado = n('caducada') >= MUESTRA_SIN_CASO && respondidas * 10 <= n('caducada') ? 'aviso' : 'ok'
  if (s.estado === 'aviso') s.error = `Caducan sin respuesta: ${n('caducada')} caducadas por ${respondidas} respondidas`
  return s
}

/**
 * Día a día, del más viejo a hoy: [bien, mal] por cada uno de los `dias`.
 * `mal(f)` dice qué cuenta como mal (por defecto, lo que acabó en error).
 */
export function serieDe(filas, ahora = Date.now(), { dias = DIAS, mal = (f) => f.estado === 'error' } = {}) {
  const s = Array.from({ length: dias }, () => [0, 0])
  for (const f of filas || []) {
    if (!f.en) continue
    const hace = Math.floor((ahora - new Date(f.en).getTime()) / DIA_MS)
    if (hace < 0 || hace >= dias) continue
    s[dias - 1 - hace][mal(f) ? 1 : 0]++
  }
  return s
}

/** Lo que tarda de normal, en segundos: la mediana de lo que acabó bien. */
export function medianaS(filas) {
  const d = (filas || []).filter(f => bien(f) && f.desde && f.en)
    .map(f => (new Date(f.en) - new Date(f.desde)) / 1000).filter(x => x >= 0).sort((a, b) => a - b)
  return d.length ? Math.round(d[Math.floor(d.length / 2)]) : null
}

// Por qué se quedó un reel sin terminar, y qué se hace con él.
const CAUSAS_REEL = [
  { id: 'restringido', nombre: 'Instagram no lo enseña a todo el mundo', si: (e) => /isn't available to everyone/i.test(e), arreglo: 'Restringido por edad o país. Al relanzarlo se intenta por Apify; si tampoco, se queda fuera.' },
  { id: 'instagram-sesion', nombre: 'Instagram pide sesión', si: (e) => pideSesion({ message: e }), arreglo: 'Desde esta IP Instagram ya no deja bajar reels sin sesión. Al relanzarlos se bajan por Apify.' },
  { id: 'modelo-local', nombre: 'el modelo local no contestó', si: (e) => /modelo local|aborted due to timeout/i.test(e), arreglo: 'Ya tienen transcripción: al relanzarlos esperan a Claude en vez de fallar.' },
  { id: 'etiquetas', nombre: 'etiquetas fuera de lista', si: (e) => /JSON válido|no está en la lista/i.test(e), arreglo: 'Al relanzarlo, un gancho fuera de lista ya no tira el reel: se queda vacío.' },
  { id: 'transcripcion', nombre: 'falló la transcripción', si: (e) => /agents-transcribe/i.test(e), arreglo: 'Al relanzarlo se baja y se transcribe de nuevo.' },
]
const OTRA_CAUSA = { id: 'otra', nombre: 'otra causa', arreglo: 'Mira el error del reel en el corpus.' }

/** El corpus en cifras: cuántos reels hay en cada punto y por qué fallaron los que fallaron. */
export function resumenCorpus(sinTerminar, etiquetados = 0) {
  const mal = (sinTerminar || []).filter(r => r.estado === 'error')
  const causas = new Map()
  for (const r of mal) {
    const c = CAUSAS_REEL.find(c => c.si(String(r.error || ''))) || OTRA_CAUSA
    causas.set(c, (causas.get(c) || 0) + 1)
  }
  return {
    etiquetados, error: mal.length, enCamino: (sinTerminar || []).length - mal.length,
    causas: [...causas].map(([{ id, nombre, arreglo }, n]) => ({ id, nombre, arreglo, n })).sort((a, b) => b.n - a.n),
  }
}

const lista = (nombres, max = 6) => nombres.length <= max ? nombres.join(', ') : `${nombres.slice(0, max).join(', ')} y ${nombres.length - max} más`
const ORDEN = { error: 0, aviso: 1, info: 2 }

/**
 * Lo que hay que hacer, por orden: primero lo que tiene algo parado, luego lo
 * que conviene mirar. Cada cosa dice a quién le toca. Sale del pulso; no
 * inventa nada que no esté en las cifras.
 * → [{ nivel: 'error'|'aviso'|'info', titulo, detalle, quien, desde? }]
 */
export function queHacer({ worker, capas = [], cola, corpus, perfiles = [], cifras = {}, sinPermiso = [] }) {
  const q = []
  const pon = (nivel, titulo, detalle, quien, desde = null) => q.push({ nivel, titulo, detalle, quien, ...(desde ? { desde } : {}) })
  const nodos = capas.flatMap(c => c.nodos)
  const enPausa = nodos.filter(n => n.salud?.estado === 'pausa').map(n => n.nombre)

  if (!worker) pon('error', 'El worker no deja su estado', 'Hasta que se reinicie helm-agents con la versión nueva no se sabe si está vivo.', 'Tú')
  else if (!worker.vivo) pon('error', 'El worker está parado', 'Nada de la cola está corriendo. Mira «systemctl status helm-agents» y su registro.', 'Tú', worker.visto)

  if (worker?.claude?.cortado) {
    const causa = worker.claude.causa
    pon('error',
      causa === 'claude-clave' ? 'La clave de Anthropic no vale' : causa === 'claude-saldo' ? 'La cuenta de Anthropic no tiene saldo' : 'Claude no contesta',
      `${enPausa.length} agentes en pausa: ${lista(enPausa)}. ${causa === 'claude-saldo' ? 'Recarga saldo en la consola de Anthropic.' : 'Pon una clave válida en AGENTS_ANTHROPIC_KEY (.env.server) y reinicia helm-agents.'} No hay que relanzar nada: se comprueba cada hora y, al volver, se encola lo del día.`,
      'Tú', worker.claude.desde)
  } else if (worker && !worker.hayClave) {
    pon('error', 'El worker no tiene clave de Anthropic', 'Lo que usa Claude no puede correr. Falta AGENTS_ANTHROPIC_KEY en .env.server.', 'Tú')
  }

  // Lo que falla por Claude ya está dicho arriba, y lo del corpus se cuenta
  // abajo por reels: aquí va solo lo que falla por otra cosa.
  const yaDicho = (s) => Boolean(worker?.claude?.cortado && s?.causa?.startsWith('claude-'))
  for (const capa of capas) {
    if (capa.grupo?.estado === 'error' && !yaDicho(capa.grupo)) pon('error', `${capa.titulo}: la pasada falla`, capa.grupo.error || 'Falla seguido, sin un acierto reciente.', 'Tú', capa.grupo.ultimoError)
    if (capa.id === 'departamentos' || (capa.id === 'corpus' && corpus?.error)) continue
    for (const n of capa.nodos.filter(n => n.salud?.estado === 'error' && !yaDicho(n.salud))) {
      pon('error', `${n.nombre} falla seguido`, n.salud.error || 'Sin un acierto reciente.', 'Tú', n.salud.ultimoError)
    }
  }

  if (sinPermiso.length) {
    pon('aviso', `Instagram sin permiso: ${lista(sinPermiso)}`,
      'Meta canceló el permiso. Quien lleve la cuenta tiene que reconectar Instagram en sus Ajustes; hasta entonces sus métricas no se actualizan (se prueba una vez al día, no cada 3 horas).', 'Quien lleva la cuenta')
  }

  if (corpus?.error) {
    pon('aviso', `${corpus.error} ${corpus.error === 1 ? 'reel del corpus se quedó' : 'reels del corpus se quedaron'} sin terminar`,
      `${corpus.causas.map(c => `${c.n} · ${c.nombre}`).join('; ')}. Se relanzan todos de una vez con scripts/agentes-rescate.mjs.`, 'Tú')
  }

  const sinCaso = nodos.filter(n => n.salud?.total != null && n.salud.estado === 'aviso')
  if (sinCaso.length) {
    pon('aviso', `${sinCaso.length} ${sinCaso.length === 1 ? 'departamento propone' : 'departamentos proponen'} y nadie responde`,
      `${lista(sinCaso.map(n => n.nombre))}. El freno ya los deja en ${TOPE_SIN_CASO} propuestas por perfil en vez de ${TOPE_PENDIENTES}. Es una decisión de producto: o alguien las revisa, o se apagan en los perfiles que no las usan.`, 'Tú')
  }
  const cargados = perfiles.filter(p => p.pendientes >= 15)
  if (cargados.length) {
    pon('aviso', `${cargados.reduce((t, p) => t + p.pendientes, 0)} propuestas esperan respuesta`,
      `${cargados.map(p => `${p.nombre}: ${p.pendientes}`).join(' · ')}. Caducan solas; mientras, tapan las que importan.`, 'Cada perfil')
  }

  if (worker?.etiquetaElLocal && worker.hayClave) pon('aviso', 'El modelo local está etiquetando reels', 'HELM_ETIQUETAR_LOCAL=1: lo que deja son borradores. Quítalo para que el etiquetado espere a Claude.', 'Tú')
  if (cifras.borradoresDelLocal) pon('info', `${cifras.borradoresDelLocal} reels llevan etiquetas del modelo local`, 'Son borradores: sirven para buscar, no para fiarse del tipo de gancho.', 'Nadie')
  if (cola?.aplazados) pon('info', `${cola.aplazados} ${cola.aplazados === 1 ? 'trabajo espera' : 'trabajos esperan'} para reintentarse`, 'Fallaron o se aplazaron y vuelven solos a su hora.', 'Nadie')

  return q.sort((a, b) => ORDEN[a.nivel] - ORDEN[b.nivel])
}

/** En una línea: cómo está el sistema. */
export function veredicto(quehacer, worker) {
  const n = (nivel) => quehacer.filter(x => x.nivel === nivel).length
  if (worker && !worker.vivo) return { estado: 'error', titulo: 'Parado', detalle: 'El worker no da señal: no corre nada de la cola.' }
  if (worker && (worker.claude?.cortado || !worker.hayClave)) {
    return { estado: 'error', titulo: 'A medio gas', detalle: 'Corre lo que no necesita IA: departamentos, métricas, correos, el freno de Meta Ads y la bajada y transcripción de reels. Todo lo que usa Claude está en pausa.' }
  }
  if (n('error')) return { estado: 'error', titulo: n('error') === 1 ? 'Hay una cosa rota' : `Hay ${n('error')} cosas rotas`, detalle: 'El resto corre con normalidad.' }
  if (n('aviso')) return { estado: 'aviso', titulo: 'Funciona, con avisos', detalle: 'Nada parado. Lo de abajo conviene mirarlo.' }
  return { estado: 'ok', titulo: 'Todo en orden', detalle: 'Nada parado y nada que mirar.' }
}

async function puedeVerla(auth) {
  if (auth.plataforma) return true
  if (!auth.agenciaId) return false
  const { data } = await supabase.from('agencias').select('slug').eq('id', auth.agenciaId).maybeSingle()
  return Boolean(data?.slug) && data.slug === AGENCIA()
}

const cuenta = async (q) => { const { count, error } = await q; if (error) throw error; return count || 0 }
const filas = async (q) => { const { data, error } = await q; if (error) throw error; return data || [] }

async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Solo GET' })
  if (!(await puedeVerla(req.ctx.auth))) return res.status(404).json({ error: 'Not found' })

  const ahora = Date.now()
  const desde = new Date(ahora - DIAS * DIA_MS).toISOString()
  const [trabajos, ejecuciones, propuestas, worker, pendientes, corriendo, conEquipo, directores, porResponder, reelsSinTerminar, etiquetados, borradores, sinPermiso] = await Promise.all([
    todasLasFilas(() => supabase.from('agent_jobs').select('id, tipo, estado, error, empezado_en, acabado_en, cliente:payload->>clientId')
      .gte('created_at', desde).in('estado', ['hecho', 'error']).order('id')),
    todasLasFilas(() => supabase.from('agent_ejecuciones').select('id, client_id, agente, estado, error, acabado_en, empezado_en')
      .gte('empezado_en', desde).order('id')),
    todasLasFilas(() => supabase.from('helm_propuestas').select('id, client_id, agente, estado, creada_en').gte('creada_en', desde).order('id')),
    leeEstado(),
    todasLasFilas(() => supabase.from('agent_jobs').select('id, tipo, error, correr_tras').eq('estado', 'pendiente').order('id')),
    cuenta(supabase.from('agent_jobs').select('id', { count: 'exact', head: true }).eq('estado', 'corriendo')),
    filas(supabase.from('agent_perfiles').select('client_id').eq('activo', true)).catch(() => []),
    // El último director que acabó bien de cada perfil: puede ser de hace más de 14 días.
    filas(supabase.from('agent_ejecuciones').select('client_id, acabado_en').eq('agente', 'director').eq('estado', 'hecho')
      .order('acabado_en', { ascending: false }).limit(300)).catch(() => []),
    todasLasFilas(() => supabase.from('helm_propuestas').select('id, client_id').eq('estado', 'pendiente').order('id')).catch(() => []),
    todasLasFilas(() => supabase.from('agent_reels').select('id, estado, error').neq('estado', 'etiquetado').order('id')).catch(() => []),
    cuenta(supabase.from('agent_reels').select('id', { count: 'exact', head: true }).eq('estado', 'etiquetado')).catch(() => 0),
    cuenta(supabase.from('agent_reels').select('id', { count: 'exact', head: true }).eq('etiquetas->>por', 'local')).catch(() => null),
    sinPermisoDeInstagram().catch(() => new Set()),
  ])

  // Los nombres de los perfiles que salen: los que tienen equipo, los de la
  // actividad reciente y los que tienen el Instagram sin permiso.
  const ultimos = trabajos.filter(t => t.acabado_en).sort((a, b) => new Date(b.acabado_en) - new Date(a.acabado_en)).slice(0, ACTIVIDAD)
  const ids = [...new Set([...conEquipo.map(p => p.client_id), ...ultimos.map(t => t.cliente), ...sinPermiso].filter(Boolean))]
  const clientes = ids.length ? await filas(supabase.from('clients').select('id, name, slug').in('id', ids)).catch(() => []) : []
  const nombre = (id) => { const c = clientes.find(c => c.id === id); return c ? (c.name || c.slug) : null }

  const deTrabajo = (t) => ({ estado: t.estado, en: t.acabado_en, desde: t.empezado_en, error: t.error })
  const deAgente = (e) => ({ estado: e.estado, en: e.acabado_en || e.empezado_en, desde: e.acabado_en ? e.empezado_en : null, error: e.error })
  const porTipo = Map.groupBy(trabajos, t => t.tipo)
  const porAgente = Map.groupBy(ejecuciones, e => e.agente)
  const porDepartamento = Map.groupBy(propuestas, p => p.agente)
  const enCola = Map.groupBy(pendientes, p => p.tipo)
  const claude = worker?.claude?.cortado ? worker.claude : null
  const pulso = (rs) => ({ salud: saludDe(rs, ahora), serie: serieDe(rs, ahora), tardaS: medianaS(rs) })

  const capas = CAPAS.map(capa => {
    const delGrupo = capa.trabajo ? pulso((porTipo.get(capa.trabajo) || []).map(deTrabajo)) : null
    const nodos = capa.nodos.map(({ trabajo, agente, departamento, ...n }) => {
      let p = { salud: { estado: 'sin-datos', sinMedir: true } }
      if (trabajo) {
        const suyos = porTipo.get(trabajo) || []
        p = pulso(suyos.map(deTrabajo))
        // El fallo de un paso del corpus, dicho por su causa y no con la orden
        // que falló (se mira el error entero: el de la salud va recortado).
        const ultimo = capa.id === 'corpus' && p.salud.error ? suyos.find(t => t.acabado_en === p.salud.ultimoError)?.error : null
        const causa = ultimo ? CAUSAS_REEL.find(c => c.si(String(ultimo))) : null
        if (causa) p.salud.error = `${causa.nombre[0].toUpperCase()}${causa.nombre.slice(1)}. ${causa.arreglo}`
      }
      else if (agente) p = pulso((porAgente.get(agente) || []).map(deAgente))
      else if (departamento) {
        const suyas = porDepartamento.get(departamento) || []
        let salud = n.propone === false ? { estado: delGrupo.salud.estado } : saludPropuestas(suyas)
        // Sin propuestas no es «sin datos» si la pasada corre: es que no había nada que proponer.
        if (salud.estado === 'sin-datos' && delGrupo.salud.estado === 'ok') salud = { ...salud, estado: 'ok' }
        if (delGrupo.salud.estado === 'error') salud = { ...salud, estado: 'error', error: delGrupo.salud.error }
        // Sus barras son las propuestas de cada día; en rojo, las que caducaron sin respuesta.
        p = { salud, serie: n.propone === false ? null : serieDe(suyas.map(x => ({ estado: x.estado, en: x.creada_en })), ahora, { mal: (f) => f.estado === 'caducada' }) }
      } else if (n.siempre && worker) p = { salud: { estado: worker.vivo ? 'ok' : 'error' } }
      if (n.aDemanda && p.salud.estado === 'error') p.salud = { ...p.salud, estado: 'aviso' }
      // Con Claude cortado, lo que depende de él no está roto: está en pausa.
      if (claude && n.claude && !n.fuera) p.salud = { ...p.salud, estado: 'pausa', causa: claude.causa }
      return {
        ...n, ...p,
        ...(trabajo ? { carril: carrilDe(trabajo), topeMin: topeMin(trabajo), enCola: (enCola.get(trabajo) || []).length } : {}),
      }
    })
    return {
      id: capa.id, titulo: capa.titulo, nota: capa.nota, cadena: Boolean(capa.cadena),
      grupo: delGrupo ? { ...delGrupo.salud, serie: delGrupo.serie, tardaS: delGrupo.tardaS, carril: carrilDe(capa.trabajo), enCola: (enCola.get(capa.trabajo) || []).length } : null,
      nodos,
    }
  })

  // En cola hay tres cosas distintas: lo que espera turno, lo que tiene fecha
  // (el estudio de un anuncio, a los 5 días) y lo que falló o se aplazó y vuelve.
  const futuros = pendientes.filter(p => new Date(p.correr_tras).getTime() > ahora)
  const aplazados = futuros.filter(p => p.error)
  const listos = pendientes.filter(p => new Date(p.correr_tras).getTime() <= ahora)
  const cola = {
    listos: listos.length, programados: futuros.length - aplazados.length, aplazados: aplazados.length, corriendo,
    porTipo: Object.fromEntries([...enCola].map(([k, v]) => [k, v.length])),
  }
  const nombreDe = new Map(CAPAS.flatMap(c => [...(c.trabajo ? [[c.trabajo, c.titulo]] : []), ...c.nodos.filter(n => n.trabajo).map(n => [n.trabajo, n.nombre])]))
  // Cada carril con lo que tiene esperando turno ahora mismo y lo que ha hecho.
  const carriles = CARRILES.map(c => {
    const suyos = (t) => carrilDe(t.tipo) === c.id
    return {
      ...c, tipos: tiposDe(c.id).map(t => nombreDe.get(t) || t),
      esperando: listos.filter(suyos).length, despues: futuros.filter(suyos).length,
      hechos: trabajos.filter(t => suyos(t) && t.estado === 'hecho').length, fallados: trabajos.filter(t => suyos(t) && t.estado === 'error').length,
    }
  })

  const pendientesDe = Map.groupBy(porResponder, p => p.client_id)
  const propuestasDe = Map.groupBy(propuestas, p => p.client_id)
  const perfiles = conEquipo.map(({ client_id: id }) => {
    const suyas = propuestasDe.get(id) || []
    const caducadas = suyas.filter(p => p.estado === 'caducada').length
    return {
      nombre: nombre(id) || 'Perfil sin nombre',
      directorOk: directores.find(d => d.client_id === id)?.acabado_en || null,
      pendientes: (pendientesDe.get(id) || []).length, caducadas,
      respondidas: suyas.length - caducadas - suyas.filter(p => p.estado === 'pendiente').length,
      instagram: sinPermiso.has(id) ? 'sin-permiso' : null,
    }
  }).sort((a, b) => b.pendientes - a.pendientes)

  const corpus = resumenCorpus(reelsSinTerminar, etiquetados)
  const cifras = {
    perfilesConEquipo: conEquipo.length, borradoresDelLocal: borradores, instagramSinPermiso: sinPermiso.size,
    departamentos: DEPARTAMENTOS.length,
    trabajos: { ok: trabajos.filter(t => t.estado === 'hecho').length, err: trabajos.filter(t => t.estado === 'error').length },
  }
  const estado = worker ? {
    vivo: worker.vivo, visto: worker.en, arrancado: worker.arrancado, parando: Boolean(worker.parando),
    trabajo: worker.trabajo ? { tipo: worker.trabajo.tipo, nombre: nombreDe.get(worker.trabajo.tipo) || worker.trabajo.tipo, desde: worker.trabajo.desde, perfil: nombre(worker.trabajo.clientId) } : null,
    claude: {
      cortado: Boolean(worker.claude?.cortado), causa: worker.claude?.causa || null,
      desde: worker.claude?.desde ? new Date(worker.claude.desde).toISOString() : null,
      // Un respiro es otra cosa: Anthropic va lento y se le deja unos minutos.
      respiroHasta: worker.claude?.respiroHasta > ahora ? new Date(worker.claude.respiroHasta).toISOString() : null,
    },
    hayClave: Boolean(worker.claveClaude), etiquetaElLocal: Boolean(worker.etiquetaElLocal), apify: worker.apify ?? null,
  } : null

  const quehacer = queHacer({ worker: estado, capas, cola, corpus, perfiles, cifras, sinPermiso: [...sinPermiso].map(id => nombre(id) || 'un perfil') })
  const todos = capas.flatMap(c => c.nodos)
  return res.status(200).json({
    generado: new Date(ahora).toISOString(), dias: DIAS,
    veredicto: veredicto(quehacer, estado), quehacer,
    resumen: Object.fromEntries(['ok', 'aviso', 'error', 'pausa', 'sin-datos'].map(e => [e, todos.filter(n => n.salud.estado === e).length])),
    tronco: TRONCO, carriles, capas, worker: estado, cola, cifras, corpus, perfiles,
    actividad: ultimos.map(t => ({
      tipo: t.tipo, nombre: nombreDe.get(t.tipo) || t.tipo, estado: t.estado, en: t.acabado_en, perfil: nombre(t.cliente),
      duraS: t.empezado_en ? Math.max(0, Math.round((new Date(t.acabado_en) - new Date(t.empezado_en)) / 1000)) : null,
      error: t.estado === 'error' ? String(t.error || '').slice(0, 160) : null,
    })),
  })
}

export default wrap(handler, { superadmin: true, rateLimit: { max: 30, windowMs: 60_000 } })
