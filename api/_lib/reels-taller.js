// HELM — Reels · Taller: todo lo que se está haciendo con los reels de un
// perfil, leído del autopublicador del minipc (sin IA y SOLO LECTURA: aquí no
// se publica, no se mueve y no se borra nada).
//
//   · En edición: las sesiones que montan reels (su log y su carpeta de trabajo).
//   · Próximas publicaciones: las pasadas de los timers de systemd del usuario,
//     emparejadas con el vídeo que saldrá en cada una según el orden de su cola.
//   · En cola, Publicado (7 días), Por revisar y los avisos de los publicadores.
//
// Qué carpeta, qué colas, qué timers y qué logs son de cada perfil lo dice
// ~/auto-publicador/taller.json (HELM_TALLER_CONFIG para otro). Las rutas que
// salen hacia el panel son siempre RELATIVAS a una raíz declarada de la cuenta
// y van dentro de un token firmado (ver sirveMedia): el navegador nunca elige
// qué fichero se lee.
//
// Este módulo no importa la base ni la sesión: api/reels.js le pasa `db`,
// `firma` y `verifica`. Así sus funciones puras se prueban con node:test.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { pipeline } from 'node:stream/promises'

export const TZ = 'Europe/Madrid'
const HOME = os.homedir()
export const rutaConfig = () => process.env.HELM_TALLER_CONFIG
  || path.join(process.env.AUTO_PUBLICADOR_DIR || path.join(HOME, 'auto-publicador'), 'taller.json')
export const dirUnidades = () => process.env.HELM_TALLER_UNIDADES || path.join(HOME, '.config', 'systemd', 'user')
export const dirMiniaturas = () => process.env.HELM_TALLER_CACHE || path.join(HOME, '.cache', 'helm-taller')
const BRUTOS = () => path.join(HOME, 'brutos')

const coll = new Intl.Collator('es')
const ordena = (a, b) => coll.compare(a, b)
const VIDEO_RE = /\.(mp4|mov)$/i
const MEDIA_RE = /\.(mp4|mov|jpe?g)$/i
const HORAS_PROXIMAS = 72
const DIAS_PUBLICADO = 7
const MAX_POR_LISTA = 60
const MAX_PUBLICADO = 250
const FRANJA_TOKEN_S = 15 * 60 // los enlaces firmados no cambian en 15 min (la miniatura no se vuelve a bajar)
const VIDA_TOKEN_S = 3600 // y valen al menos 1 h desde que se dan
const EN_ESCRITURA_MS = 90_000
const TRABAJANDO_MS = 10 * 60_000
const CACHE_MS = 20_000
const TOKEN_KIND = 'reels-taller'

const REDES = { tiktok: 'TikTok', youtube: 'YouTube Shorts', x: 'X', linkedin: 'LinkedIn', instagram: 'Instagram' }
const ESTADOS_FABRICA = { backlog: 'Por hacer', curso: 'En curso', revision: 'En revisión', bloqueada: 'Bloqueada', hecho: 'Hecho' }
// Esta misma obra (el Taller) no se enseña como tarea de ningún perfil.
const TAREAS_FUERA = new Set(['ce2ca8cb'])

// ── Hora de España ─────────────────────────────────────────────────────────

const fmtPartes = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
})
/** Las partes de un instante en hora de España. */
export function partesMadrid(ms) {
  const p = Object.fromEntries(fmtPartes.formatToParts(new Date(ms)).map(x => [x.type, x.value]))
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second, dia: `${p.year}-${p.month}-${p.day}` }
}
const desfase = (ms) => { const p = partesMadrid(ms); return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000 }
/** Una hora de pared de España (año, mes 1-12, día, h, min, s) → ms UTC. */
export function madridAUtc(y, mo, d, h, mi, s = 0) {
  const pared = Date.UTC(y, mo - 1, d, h, mi, s)
  let t = pared - desfase(pared)
  t = pared - desfase(t) // segunda vuelta por si cae en el cambio de hora
  return t
}

// ── Unidades de systemd ───────────────────────────────────────────────────

/** Un .timer o .service → { Clave: [valores] } (solo lo que hace falta aquí). */
export function parseaUnidad(texto) {
  const out = {}
  for (const linea of String(texto || '').split(/\r?\n/)) {
    const l = linea.trim()
    if (!l || l.startsWith('#') || l.startsWith(';') || l.startsWith('[')) continue
    const i = l.indexOf('=')
    if (i < 1) continue
    const k = l.slice(0, i).trim()
    ;(out[k] ||= []).push(l.slice(i + 1).trim())
  }
  return out
}

/** Del .service: el ejecutable con sus argumentos, la cola de redes (XPOST_COLA) y el vídeo fijo si lo lleva. */
export function parseaService(texto) {
  const u = parseaUnidad(texto)
  const exec = (u.ExecStart || []).at(-1) || ''
  const args = exec.split(/\s+/).filter(Boolean)
  const env = {}
  for (const e of u.Environment || []) {
    for (const m of e.matchAll(/"?([A-Z_][A-Z0-9_]*)=([^"\s]*)"?/g)) env[m[1]] = m[2]
  }
  const video = args.slice(1).reverse().find(a => VIDEO_RE.test(a)) || null
  return { exec, args, env, video: video ? path.basename(video) : null }
}

/** Un campo de hora o minuto de OnCalendar («*», «9», «09..23», «0,30», «*\/15», «8..22/2») → lista o null. */
export function campoCalendario(campo, max) {
  const vals = new Set()
  for (const trozo of String(campo).split(',')) {
    const m = /^(\*|\d{1,2})(?:\.\.(\d{1,2}))?(?:\/(\d{1,2}))?$/.exec(trozo)
    if (!m) return null
    const ini = m[1] === '*' ? 0 : +m[1]
    const fin = m[2] != null ? +m[2] : (m[1] === '*' || m[3] ? max : ini)
    const paso = m[3] ? +m[3] : 1
    if (ini > max || fin > max || ini > fin || paso < 1) return null
    for (let v = ini; v <= fin; v += paso) vals.add(v)
  }
  return [...vals].sort((a, b) => a - b)
}

/**
 * Las pasadas de una expresión OnCalendar entre `desde` y `hasta` (ms), o null
 * si es una forma que aquí no se entiende (entonces se pregunta a systemd-analyze).
 * Formas: «AAAA-MM-DD HH:MM[:SS] [zona]» y «*-*-* H:M[:S] [zona]». Sin zona,
 * la del minipc (UTC).
 */
export function pasadasDe(expr, desde, hasta) {
  const e = String(expr || '').trim()
  const zonaOk = (z) => !z || z === TZ || z === 'UTC'
  const aMs = (z, y, mo, d, h, mi, s) => (z === TZ ? madridAUtc(y, mo, d, h, mi, s) : Date.UTC(y, mo - 1, d, h, mi, s))
  let m = /^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s+(\S+))?$/.exec(e)
  if (m) {
    if (!zonaOk(m[7])) return null
    const t = aMs(m[7], +m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0))
    return t >= desde && t <= hasta ? [t] : []
  }
  m = /^(?:\*-\*-\*|daily)?\s*([\d*.,/]+):([\d*.,/]+)(?::(\d{2}))?(?:\s+(\S+))?$/.exec(e)
  if (!m || !zonaOk(m[4])) return null
  const horas = campoCalendario(m[1], 23)
  const mins = campoCalendario(m[2], 59)
  if (!horas || !mins) return null
  const out = []
  const zona = m[4] === TZ ? TZ : 'UTC'
  // Se recorren los días de pared (de la zona) desde el día anterior a `desde`.
  let dia = zona === TZ ? partesMadrid(desde - 86_400_000) : (() => { const x = new Date(desde - 86_400_000); return { y: x.getUTCFullYear(), mo: x.getUTCMonth() + 1, d: x.getUTCDate() } })()
  for (let n = 0; n < 40; n++) {
    const base = Date.UTC(dia.y, dia.mo - 1, dia.d + n)
    const x = new Date(base)
    const [y, mo, d] = [x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate()]
    if (aMs(zona, y, mo, d, 0, 0, 0) > hasta) break
    for (const h of horas) for (const mi of mins) {
      const t = aMs(zona, y, mo, d, h, mi, +(m[3] || 0))
      if (t >= desde && t <= hasta) out.push(t)
    }
  }
  return out.sort((a, b) => a - b)
}

const ejecuta = (bin, args, { timeout = 5000, env } = {}) => new Promise((resolve, reject) => {
  execFile(bin, args, { timeout, maxBuffer: 4 << 20, env: env ? { ...process.env, ...env } : process.env }, (err, stdout) => {
    if (err) reject(err); else resolve(String(stdout))
  })
})

/** Último recurso para expresiones raras: systemd-analyze (sin shell, 5 s como mucho). */
async function pasadasSystemd(expr, desde, hasta) {
  try {
    const out = await ejecuta('systemd-analyze', ['calendar', '--iterations=40', expr])
    const ts = [...out.matchAll(/\(in UTC\):\s+\w+\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) UTC/g)].map(x => Date.parse(x[1].replace(' ', 'T') + 'Z'))
    return [...new Set(ts)].filter(t => t >= desde && t <= hasta).sort((a, b) => a - b)
  } catch { return [] }
}

/** «300», «5min», «5m», «30s», «1h 30min» → ms (RandomizedDelaySec). */
export function parseaDuracion(v) {
  const s = String(v || '').trim()
  if (!s) return 0
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s) * 1000)
  const unidades = { ms: 1, msec: 1, s: 1000, sec: 1000, second: 1000, seconds: 1000, m: 60_000, min: 60_000, minute: 60_000, minutes: 60_000, h: 3600_000, hr: 3600_000, hour: 3600_000, hours: 3600_000 }
  let total = 0
  let visto = false
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)/gi)) {
    const u = unidades[m[2].toLowerCase()]
    if (!u) return 0
    total += Number(m[1]) * u
    visto = true
  }
  return visto ? Math.round(total) : 0
}

/**
 * Las pasadas de un timer encendido, como las ve systemd:
 *   · la que está saliendo ahora (su servicio sigue en marcha: la subida tarda),
 *   · la próxima con su hora REAL (next de list-timers, ya con el retardo al azar),
 *   · y las siguientes de su calendario (con el margen del retardo, que aún no se sabe).
 * Sin list-timers (estado null) se usa solo el calendario.
 * @param {{ calendario:number[], retardo?:number }} u  calendario ya calculado (ms, ordenado)
 * @param {{ next?:number|null, last?:number|null, enMarcha?:boolean }|null} estado
 */
export function pasadasDeTimer(u, estado, ahora, hasta) {
  const retardo = u.retardo || 0
  const cal = [...new Set(u.calendario || [])].sort((a, b) => a - b)
  if (!estado) return cal.filter(t => t >= ahora && t <= hasta).map(t => ({ cuando: t, exacta: !retardo, margen: retardo }))
  const out = []
  if (estado.enMarcha) out.push({ cuando: Math.min(estado.last || ahora, ahora), exacta: true, margen: 0, enMarcha: true })
  const next = estado.next || null
  if (next) {
    if (next <= hasta) out.push({ cuando: next, exacta: true, margen: 0 })
    for (const t of cal) if (t > next && t <= hasta) out.push({ cuando: t, exacta: !retardo, margen: retardo })
  } else if (estado.enMarcha) {
    // Mientras la pasada está subiendo, systemd no da «next»: las siguientes salen del calendario.
    const desde = Math.max(ahora, (estado.last || ahora) + retardo + 1)
    for (const t of cal) if (t > desde && t <= hasta) out.push({ cuando: t, exacta: !retardo, margen: retardo })
  }
  return out
}

let timersCache = { exp: 0, val: null }
/** systemctl --user list-timers: { unidad → { next, last } } (ms), o null si no se puede preguntar. */
export async function listaTimers() {
  if (timersCache.exp > Date.now()) return timersCache.val
  let val = null
  try {
    const uid = typeof process.getuid === 'function' ? process.getuid() : 1000
    const out = await ejecuta('systemctl', ['--user', 'list-timers', '--all', '--output=json'], {
      env: { XDG_RUNTIME_DIR: `/run/user/${uid}`, DBUS_SESSION_BUS_ADDRESS: `unix:path=/run/user/${uid}/bus` },
    })
    val = timersDeJson(out)
  } catch { val = null }
  timersCache = { exp: Date.now() + CACHE_MS, val }
  return val
}

let marchaCache = { exp: 0, val: null }
/** Los servicios del usuario que están en marcha ahora (una pasada subiendo un vídeo). → Set o null. */
export async function serviciosEnMarcha() {
  if (marchaCache.exp > Date.now()) return marchaCache.val
  let val = null
  try {
    const uid = typeof process.getuid === 'function' ? process.getuid() : 1000
    const out = await ejecuta('systemctl', ['--user', 'list-units', '--type=service', '--state=active,activating,reloading', '--output=json', '--no-pager'], {
      env: { XDG_RUNTIME_DIR: `/run/user/${uid}`, DBUS_SESSION_BUS_ADDRESS: `unix:path=/run/user/${uid}/bus` },
    })
    val = enMarchaDeJson(out)
  } catch { val = null }
  marchaCache = { exp: Date.now() + CACHE_MS, val }
  return val
}
/** La salida JSON de list-units → Set de los servicios activos o arrancando. */
export function enMarchaDeJson(texto) {
  const arr = JSON.parse(texto)
  return new Set((Array.isArray(arr) ? arr : []).filter(u => u?.unit && /^(active|activating|reloading)$/.test(u.active || '')).map(u => u.unit))
}
/** La salida JSON de list-timers → Map (µs epoch → ms; 0 = nunca). */
export function timersDeJson(texto) {
  const arr = JSON.parse(texto)
  const m = new Map()
  for (const t of Array.isArray(arr) ? arr : []) {
    if (!t?.unit) continue
    const us = (v) => (Number(v) > 0 ? Math.floor(Number(v) / 1000) : null)
    m.set(t.unit, { next: us(t.next), last: us(t.last) })
  }
  return m
}

/** Lee un timer y su service. Devuelve null si el .timer no existe. */
async function leeTimer(nombre) {
  if (!/^[\w@.-]+\.timer$/.test(nombre)) return null
  const dir = dirUnidades()
  const t = await fsp.readFile(path.join(dir, nombre), 'utf8').catch(() => null)
  if (t == null) return null
  const timer = parseaUnidad(t)
  const unit = (timer.Unit || [])[0] || nombre.replace(/\.timer$/, '.service')
  const s = await fsp.readFile(path.join(dir, unit), 'utf8').catch(() => '')
  return { nombre, unidad: unit, calendario: timer.OnCalendar || [], retardo: parseaDuracion((timer.RandomizedDelaySec || []).at(-1)), servicio: parseaService(s) }
}

/** Los timers de una cola según taller.json: { unidades: [...] } o { glob: 'prefijo-*.timer' } o [..]. */
async function timersDeCola(def) {
  if (!def) return []
  let nombres = []
  if (Array.isArray(def)) nombres = def
  else if (Array.isArray(def.unidades)) nombres = def.unidades
  else if (def.glob) {
    const re = globARegex(def.glob)
    nombres = (await fsp.readdir(dirUnidades()).catch(() => [])).filter(f => f.endsWith('.timer') && re.test(f))
  }
  return (await Promise.all(nombres.map(leeTimer))).filter(Boolean)
}

export function globARegex(glob) {
  const esc = String(glob).split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')
  return new RegExp(`^${esc}$`)
}

/**
 * Empareja pasadas con la cola, como hacen los publicadores: la primera pasada
 * se lleva el primero por nombre, la segunda el segundo… Las pasadas que
 * sobran salen sin vídeo (hueco). Si la pasada trae su vídeo fijo (el nombre
 * en el ExecStart), se busca ese.
 * @param {{cuando:number, video?:string|null}[]} pasadas
 * @param {{nombre:string}[]} cola  ya ordenada
 */
export function emparejaProximas(pasadas, cola) {
  const orden = [...pasadas].sort((a, b) => a.cuando - b.cuando)
  const libres = [...cola]
  const fijos = new Set(orden.filter(p => p.video).map(p => p.video))
  // Los vídeos con su pasada fija no entran en el reparto por orden.
  const reparto = libres.filter(r => !fijos.has(r.nombre) && !fijos.has(r.video_nombre))
  let i = 0
  return orden.map(p => {
    if (p.video) {
      const r = cola.find(x => x.nombre === p.video || x.video_nombre === p.video) || null
      return { ...p, reel: r, hueco: !r }
    }
    const r = reparto[i++] || null
    return { ...p, reel: r, hueco: !r }
  })
}

// ── Ficheros y textos ─────────────────────────────────────────────────────

/** Fecha de un fichero de publicado/: «20261125-1300-P03_x.mp4» → ms UTC (era hora de España). */
export function fechaDePublicado(nombre) {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})-/.exec(String(nombre || ''))
  return m ? madridAUtc(+m[1], +m[2], +m[3], +m[4], +m[5]) : null
}

/** El nombre de un vídeo, para leer: sin fecha, sin código «N10_», sin etiquetas y con espacios. */
export function nombreLimpio(nombre) {
  let s = String(nombre || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/^\d{8}-\d{4}-/, '')
  const antes = s
  for (let i = 0; i < 3; i++) s = s.replace(/^[A-Z]?\d{1,3}_/, '')
  if (s === antes) s = s.replace(/^\d{2}-/, '') // «01-eso-ya-se-intento»
  s = s.replace(/_R\d{4}[a-z]?$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  return s ? s[0].toUpperCase() + s.slice(1) : String(nombre || '')
}

/** El código corto de un vídeo para distinguir variaciones: «Q19 · b», «T03 · V2», «N01». */
export function codigoDe(nombre) {
  const s = String(nombre || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/^\d{8}-\d{4}-/, '')
  const m = /^(?:\d{2}_(?=[A-Z]\d))?([A-Z]?\d{1,3})(?=[_-])/.exec(s)
  if (!m) return null
  const v = /_V(\d+)(?:_|$)/.exec(s)?.[1]
  const r = /_R\d{4}([a-z])$/i.exec(s)?.[1]
  return [m[1], v ? `V${v}` : r ? r.toLowerCase() : null].filter(Boolean).join(' · ')
}

const corta = (s, n) => { const t = String(s || '').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t }
const primeraLinea = (s) => String(s || '').split(/\r?\n/).map(x => x.trim()).find(Boolean) || ''

/** Título y caption: la primera línea no vacía del .txt; del .json de redes, youtube_title o tiktok. */
export function tituloDe({ txt, json, nombre }) {
  if (txt && primeraLinea(txt)) return { titulo: corta(primeraLinea(txt), 90), caption: corta(txt, 2200) }
  if (json && typeof json === 'object') {
    const yt = String(json.youtube_title || '').replace(/\s*#shorts\b/ig, '').trim()
    const cap = json.tiktok || json.youtube_description || json.x || json.linkedin || ''
    const t = yt || primeraLinea(cap)
    if (t) return { titulo: corta(t, 90), caption: corta(cap, 2200) }
  }
  return { titulo: corta(nombreLimpio(nombre), 90), caption: '' }
}

async function leeTexto(ruta, max = 64 << 10) {
  try {
    const st = await fsp.stat(ruta)
    if (!st.isFile() || st.size > max) return null
    return await fsp.readFile(ruta, 'utf8')
  } catch { return null }
}
async function leeJson(ruta, max = 2 << 20) {
  const t = await leeTexto(ruta, max)
  if (t == null) return null
  try { return JSON.parse(t) } catch { return null }
}
const statSeguro = (r) => fsp.lstat(r).then(s => (s.isSymbolicLink() ? null : s)).catch(() => null)
const lista = (dir) => fsp.readdir(dir).catch(() => [])

/**
 * Resuelve `rel` dentro de `raiz` sin salirse: nada de «..», de rutas absolutas,
 * de _archivo, de ficheros ocultos ni de enlaces que apunten fuera. Solo
 * vídeo (mp4/mov) y JPG. → { real, st } o null.
 */
export async function rutaSegura(raiz, rel) {
  if (typeof rel !== 'string' || !rel || rel.length > 400 || /\p{Cc}/u.test(rel) || path.isAbsolute(rel)) return null
  if (rel.split(/[\\/]/).some(t => !t || t === '..' || t === '_archivo' || t.startsWith('.'))) return null
  if (!MEDIA_RE.test(rel)) return null
  let base
  try { base = await fsp.realpath(raiz) } catch { return null }
  const real = await fsp.realpath(path.resolve(base, rel)).catch(() => null)
  if (!real || !real.startsWith(base + path.sep)) return null
  const brutos = BRUTOS()
  if (real === brutos || real.startsWith(brutos + path.sep)) return null
  if (real.split(path.sep).includes('_archivo')) return null
  const st = await fsp.stat(real).catch(() => null)
  if (!st?.isFile()) return null
  return { real, st }
}

// ── Configuración (taller.json) ───────────────────────────────────────────

let cfgCache = { exp: 0, mtime: 0, val: null }
export async function leeConfig() {
  const ruta = rutaConfig()
  const st = await fsp.stat(ruta).catch(() => null)
  if (!st) return null
  if (cfgCache.val && cfgCache.mtime === st.mtimeMs && cfgCache.exp > Date.now()) return cfgCache.val
  const val = await leeJson(ruta, 1 << 20)
  cfgCache = { exp: Date.now() + 60_000, mtime: st.mtimeMs, val }
  return val
}

/**
 * La cuenta del perfil: por client_id en taller.json o, si no sale, por la
 * carpeta de helm_reels_config. La carpeta de la base la puede cambiar el
 * propio perfil (action=config), así que solo vale para una cuenta de
 * taller.json que NO sea de otro perfil: sin client_id o con el mismo.
 */
export function cuentaDe(cfg, clientId, carpetaBd) {
  if (!cfg?.cuentas || typeof clientId !== 'string' || !clientId) return null
  for (const [carpeta, c] of Object.entries(cfg.cuentas)) if (c?.client_id === clientId) return { carpeta, ...c }
  if (typeof carpetaBd !== 'string' || !Object.hasOwn(cfg.cuentas, carpetaBd)) return null
  const c = cfg.cuentas[carpetaBd]
  if (!c || (c.client_id && c.client_id !== clientId)) return null
  return { carpeta: carpetaBd, ...c }
}

const idDe = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12)

/** El directorio fijo de un patrón («/a/b/*.mp4» → /a/b, «/a/{id}/{id}.mp4» → /a). */
function baseDeGlob(g) {
  const partes = String(g || '').split('/')
  const i = partes.findIndex(p => /[*{]/.test(p))
  return (i < 0 ? partes.slice(0, -1) : partes.slice(0, i)).join('/') || '/'
}

/**
 * Las raíces de las que se puede servir algo de esta cuenta: su carpeta del
 * autopublicador y las carpetas de trabajo de sus sesiones de edición.
 * → { clave: rutaAbsoluta }
 */
export function raicesDe(cfg, cuenta) {
  const raiz = cfg?.raiz || path.join(HOME, 'auto-publicador')
  const r = { ap: path.join(raiz, cuenta.carpeta) }
  for (const s of cuenta.sesiones || []) for (const t of s.trabajo || []) {
    const dir = t.carpetas ? baseDeGlob(t.carpetas.replace(/\/?$/, '/x')) : baseDeGlob(t.glob)
    if (dir && dir !== '/') r['t' + idDe(dir).slice(0, 8)] = dir
  }
  return r
}
const claveDeRaiz = (raices, dir) => Object.entries(raices).find(([, v]) => v === dir)?.[0]

// ── El taller de un perfil ────────────────────────────────────────────────

const cacheTaller = new Map() // `${clientId}:${interno}` → { exp, val }

/**
 * @param {string} clientId
 * @param {{ interno?: boolean, db?: object, firma: (payload:object)=>Promise<string>, carpetaBd?: string|null, ahora?: number }} opts
 */
export async function taller(clientId, opts) {
  const clave = `${clientId}:${opts.interno ? 1 : 0}`
  const visto = cacheTaller.get(clave)
  if (visto && visto.exp > Date.now()) return visto.val
  const val = await construyeTaller(clientId, opts)
  if (cacheTaller.size > 50) cacheTaller.clear()
  cacheTaller.set(clave, { exp: Date.now() + CACHE_MS, val })
  return val
}

export async function construyeTaller(clientId, { interno = false, db = null, firma, carpetaBd = null, ahora = Date.now() } = {}) {
  const cfg = await leeConfig()
  const cuenta = cuentaDe(cfg, clientId, carpetaBd)
  if (!cuenta) return { sinTaller: true, actualizado: new Date(ahora).toISOString() }
  const raices = raicesDe(cfg, cuenta)
  const dirCuenta = raices.ap
  const avisos = []
  const ctx = { clientId, firma, raices, ahora, tokens: new Map() }

  const [timers, enMarcha] = await Promise.all([listaTimers(), serviciosEnMarcha()])
  if (!timers) avisos.push('Ahora mismo no se puede saber qué publicaciones están encendidas: las horas de las próximas son las previstas en su calendario.')
  const estadoDe = (u) => {
    if (!timers) return null
    const t = timers.get(u.nombre)
    return { next: t?.next || null, last: t?.last || null, enMarcha: Boolean(enMarcha?.has(u.unidad)) }
  }
  // Encendida: tiene próxima pasada o está saliendo ahora mismo.
  const activo = async (u) => {
    if (timers) { const e = estadoDe(u); return Boolean(e.next || e.enMarcha) }
    return Boolean(await fsp.lstat(path.join(dirUnidades(), 'timers.target.wants', u.nombre)).catch(() => null))
  }

  // Colas
  const colas = []
  const proximas = []
  for (const def of cuenta.colas || []) {
    const dir = path.join(dirCuenta, def.ruta)
    const items = await escaneaCola(ctx, dir, def)
    const unidades = await timersDeCola(defTimers(cuenta, def))
    const encendidas = []
    for (const u of unidades) if (await activo(u)) encendidas.push(u)
    const parada = encendidas.length === 0
    const donde = dondeDe(cuenta, def)
    colas.push({
      id: def.id, etiqueta: def.etiqueta, tipo: def.tipo, donde, reels: items.slice(0, MAX_POR_LISTA), total: items.length,
      parada,
      motivo: parada ? (def.parada_motivo || (unidades.length ? 'Esta publicación está apagada.' : 'No tiene publicación automática programada.')) : null,
    })
    const pasadas = []
    const hasta = ahora + HORAS_PROXIMAS * 3600_000
    // El calendario se calcula desde un poco antes: la pasada de las 20:30 con
    // retardo al azar puede salir a las 20:34 (y list-timers la da como next).
    const desde = ahora - Math.max(3600_000, ...encendidas.map(u => u.retardo || 0))
    for (const u of encendidas) {
      const cal = []
      for (const expr of u.calendario) {
        let ts = pasadasDe(expr, desde, hasta)
        if (ts == null) ts = await pasadasSystemd(expr, desde, hasta)
        cal.push(...ts)
      }
      for (const p of pasadasDeTimer({ calendario: cal, retardo: u.retardo }, estadoDe(u), ahora, hasta)) {
        pasadas.push({ ...p, video: def.modo === 'por_unidad' ? u.servicio.video : null })
      }
    }
    const vistas = new Set()
    const unicas = pasadas.filter(p => { const k = `${p.cuando}:${p.video || ''}`; if (vistas.has(k)) return false; vistas.add(k); return true })
    for (const p of emparejaProximas(unicas, items)) {
      // El reel va en ligero (sin caption): el completo está en su cola y el panel lo busca por id.
      proximas.push({
        cuando: new Date(p.cuando).toISOString(), donde, tipo: def.tipo, cola: def.etiqueta, reel: ligero(p.reel), hueco: p.hueco,
        enMarcha: Boolean(p.enMarcha), margenMin: p.exacta ? 0 : Math.round((p.margen || 0) / 60_000),
      })
    }
  }
  for (const prep of cuenta.en_preparacion || []) {
    const items = await escaneaCola(ctx, path.join(dirCuenta, prep.ruta), { patron: '\\.(mp4|mov)$', flags: 'i' })
    if (items.length) colas.push({ id: 'prep-' + idDe(prep.ruta), etiqueta: prep.etiqueta, tipo: 'preparacion', donde: null, reels: items.slice(0, MAX_POR_LISTA), total: items.length, parada: false, motivo: null })
  }
  proximas.sort((a, b) => a.cuando.localeCompare(b.cuando))

  const [todosPublicados, porRevisar, archivados, edicion] = await Promise.all([
    escaneaPublicado(ctx, cuenta, dirCuenta, db),
    escaneaPorRevisar(ctx, cuenta, dirCuenta),
    cuentaArchivo(cuenta, dirCuenta),
    escaneaEdicion(ctx, cuenta, timers, interno),
  ])
  const publicados = todosPublicados.slice(0, MAX_PUBLICADO)
  const alertas = interno ? await leeAvisos(cuenta, ahora) : []
  const tareas = interno && db ? await tareasDe(db, cfg, cuenta).catch(() => []) : []

  const hoy = partesMadrid(ahora).dia
  const resumen = {
    enEdicion: edicion.reels,
    sesionesTrabajando: edicion.sesiones.filter(s => s.estado === 'trabajando').length,
    enCola: colas.filter(c => c.tipo !== 'preparacion').map(c => ({ etiqueta: c.etiqueta, tipo: c.tipo, total: c.total, parada: c.parada })),
    porRevisar: porRevisar.length,
    publicadosHoy: todosPublicados.filter(p => partesMadrid(Date.parse(p.cuando)).dia === hoy).length,
    proxima: proximas.find(p => !p.hueco) || proximas[0] || null,
  }

  return {
    nombre: cuenta.nombre || cuenta.carpeta,
    instagram: cuenta.instagram || null,
    nota: cuenta.nota || null,
    actualizado: new Date(ahora).toISOString(),
    interno,
    resumen,
    sesiones: edicion.sesiones,
    trabajo: edicion.trabajo,
    tareas,
    proximas,
    colas,
    publicados,
    publicadosTotal: todosPublicados.length,
    porRevisar,
    alertas,
    archivados,
    avisos,
  }
}

const ligero = (r) => (r ? { id: r.id, nombre: r.nombre, codigo: r.codigo, titulo: r.titulo, video: r.video, miniatura: r.miniatura } : null)

function defTimers(cuenta, def) {
  const t = cuenta.timers || {}
  if (def.tipo === 'normal_ig') return t.normal_ig
  if (def.tipo === 'prueba_ig') return t.prueba_ig
  if (def.tipo === 'redes') return t.redes?.[def.id]
  return null
}

function nombresRedes(lista) {
  const n = (lista || []).map(r => REDES[r] || r)
  return n.length <= 1 ? (n[0] || '') : `${n.slice(0, -1).join(', ')} y ${n.at(-1)}`
}
function dondeDe(cuenta, def) {
  if (def.tipo === 'normal_ig') return 'Instagram'
  if (def.tipo === 'prueba_ig') return 'Instagram · prueba'
  if (def.tipo === 'redes') return nombresRedes(cuenta.redes) || 'Otras redes'
  return null
}

/** Firma un fichero de una raíz de la cuenta: URLs de vídeo y de miniatura. */
async function urlsDe(ctx, raizDir, abs) {
  const raiz = claveDeRaiz(ctx.raices, raizDir)
  if (!raiz || !ctx.firma) return { video: null, miniatura: null }
  const rel = path.relative(raizDir, abs)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return { video: null, miniatura: null }
  const k = `${raiz}:${rel}`
  let t = ctx.tokens.get(k)
  if (!t) {
    // iat/exp por franjas de 15 min: el mismo vídeo da el mismo enlace durante
    // la franja (el navegador reutiliza la miniatura) y vale entre 1 h y 1 h 15.
    const iat = Math.floor(Math.floor(ctx.ahora / 1000) / FRANJA_TOKEN_S) * FRANJA_TOKEN_S
    t = encodeURIComponent(await ctx.firma({ kind: TOKEN_KIND, clientId: ctx.clientId, r: raiz, p: rel, iat, exp: iat + FRANJA_TOKEN_S + VIDA_TOKEN_S }))
    ctx.tokens.set(k, t)
  }
  return { video: `/api/reels?action=taller-media&t=${t}`, miniatura: `/api/reels?action=taller-media&tipo=mini&t=${t}` }
}

/** Un reel para el panel a partir de su vídeo (y su .txt / .json de al lado). */
async function reelDe(ctx, raizDir, videoAbs, { nombre, textos, extra } = {}) {
  const st = await statSeguro(videoAbs)
  const base = path.basename(videoAbs).replace(/\.[^.]+$/, '')
  const dir = path.dirname(videoAbs)
  let t = textos
  if (!t) {
    const txt = await leeTexto(path.join(dir, base + '.txt'))
    const json = txt ? null : await leeJson(path.join(dir, base + '.json'))
    t = tituloDe({ txt, json, nombre: nombre || base })
  }
  const urls = st?.isFile() ? await urlsDe(ctx, raizDir, videoAbs) : { video: null, miniatura: null }
  return {
    id: idDe(videoAbs),
    nombre: nombre || path.basename(videoAbs),
    codigo: codigoDe(nombre || path.basename(videoAbs)),
    titulo: t.titulo,
    caption: t.caption,
    ...urls,
    bytes: st?.size ?? null,
    modificado: st ? new Date(st.mtimeMs).toISOString() : null,
    ...(extra || {}),
  }
}

/** Una cola: sus ficheros por orden, como los coge el publicador. */
async function escaneaCola(ctx, dir, def) {
  let re
  try { re = new RegExp(def.patron || '\\.(mp4|mov)$', def.flags || '') } catch { return [] }
  const nombres = (await lista(dir)).filter(f => !f.startsWith('.') && re.test(f)).sort(ordena)
  const out = []
  for (const f of nombres) {
    const abs = path.join(dir, f)
    const esJson = /\.json$/i.test(f)
    const base = f.replace(/\.[^.]+$/, '')
    const videoAbs = esJson ? path.join(dir, base + '.mp4') : abs
    const st = await statSeguro(videoAbs)
    if (st && ctx.ahora - st.mtimeMs < EN_ESCRITURA_MS) continue // se está escribiendo
    let textos
    if (esJson) textos = tituloDe({ json: await leeJson(abs), txt: await leeTexto(path.join(dir, base + '.txt')), nombre: base })
    const r = await reelDe(ctx, ctx.raices.ap, videoAbs, { nombre: f, textos })
    // video_nombre: para emparejar por el vídeo (en las colas de redes el elemento es el .json).
    out.push({ ...r, video_nombre: path.basename(videoAbs), sinVideo: !st })
  }
  return out
}

/**
 * El resultado de Upload-Post de un vídeo: results como lista
 * ([{platform, success, post_url}]) o como objeto por red ({tiktok: {success, url}}).
 */
export function resultadoRedes(json) {
  const res = json?.results
  const filas = Array.isArray(res) ? res
    : res && typeof res === 'object' ? Object.entries(res).map(([platform, v]) => ({ platform, ...(v && typeof v === 'object' ? v : {}) }))
      : []
  return filas.filter(x => x && x.platform).map(x => {
    const url = x.post_url || x.url || ''
    return {
      red: REDES[x.platform] || x.platform, ok: x.success === true, url: x.success === true && /^https:\/\//.test(url) ? url : null,
      error: x.success === true ? null : corta(limpiaTexto(x.error_message || x.message || x.error || ''), 160) || null,
    }
  })
}
/**
 * Junto al vídeo, el resultado se guarda con tres nombres según el publicador:
 * «X.resultado.json», «X.redes.json» (xpost-tras-ig: with_suffix) o «X.mp4.redes.json».
 */
export const nombresResultado = (archivo) => {
  const base = archivo.replace(/\.[^.]+$/, '')
  return [`${base}.resultado.json`, `${base}.redes.json`, `${archivo}.redes.json`]
}
async function leeResultado(dir, archivo) {
  for (const n of nombresResultado(archivo)) {
    const j = await leeJson(path.join(dir, n))
    if (j) return j
  }
  return null
}

/** publicado/ y redes/publicado/ de los últimos 7 días, lo último primero. */
async function escaneaPublicado(ctx, cuenta, dirCuenta, db) {
  const desde = ctx.ahora - DIAS_PUBLICADO * 86_400_000
  const out = []
  const normal = (cuenta.colas || []).find(c => c.tipo === 'normal_ig')
  let reNormal = null
  try { reNormal = normal ? new RegExp(normal.patron, normal.flags || '') : null } catch { reNormal = null }
  const fuentes = [
    cuenta.publicado?.ig ? { dir: path.join(dirCuenta, cuenta.publicado.ig), red: 'ig' } : null,
    cuenta.publicado?.redes ? { dir: path.join(dirCuenta, cuenta.publicado.redes), red: 'redes' } : null,
  ].filter(Boolean)
  for (const f of fuentes) {
    const nombres = (await lista(f.dir)).filter(n => VIDEO_RE.test(n) && !n.startsWith('.'))
    for (const n of nombres) {
      const cuando = fechaDePublicado(n)
      if (!cuando || cuando < desde) continue
      const abs = path.join(f.dir, n)
      const r = await reelDe(ctx, ctx.raices.ap, abs, { nombre: n })
      const sinFecha = n.replace(/^\d{8}-\d{4}-/, '')
      const item = { ...r, cuando: new Date(cuando).toISOString(), enlaces: [], visitas: null }
      if (f.red === 'ig') {
        item.donde = 'Instagram'
        item.tipo = reNormal && reNormal.test(sinFecha) ? 'normal' : 'prueba'
        item._ruta = abs
      } else {
        item.donde = nombresRedes(cuenta.redes) || 'Otras redes'
        item.tipo = 'redes'
        item.redes = resultadoRedes(await leeResultado(f.dir, n))
        item.enlaces = item.redes.filter(x => x.url).map(x => ({ red: x.red, url: x.url }))
      }
      out.push(item)
    }
  }
  // Lo de Instagram, con su enlace y sus visitas de la base (helm_reels_cola → helm_ig_media).
  if (db) {
    const ig = out.filter(x => x._ruta)
    if (ig.length) {
      try {
        const { data: filas } = await db.from('helm_reels_cola').select('video, media_id, permalink, trial').eq('client_id', ctx.clientId).in('video', ig.map(x => x._ruta))
        const porRuta = new Map((filas || []).map(f => [f.video, f]))
        const ids = (filas || []).map(f => f.media_id).filter(Boolean)
        let medias = new Map()
        if (ids.length) {
          const { data: m } = await db.from('helm_ig_media').select('media_id, permalink, thumb_url, visitas').eq('client_id', ctx.clientId).in('media_id', ids)
          medias = new Map((m || []).map(x => [x.media_id, x]))
        }
        for (const x of ig) {
          const f = porRuta.get(x._ruta)
          if (!f) continue
          if (typeof f.trial === 'boolean') x.tipo = f.trial ? 'prueba' : 'normal'
          const m = medias.get(f.media_id)
          const link = m?.permalink || f.permalink
          if (link && /^https:\/\/(www\.)?instagram\.com\//.test(link)) x.enlaces.push({ red: 'Instagram', url: link })
          if (m?.visitas != null) x.visitas = Number(m.visitas)
          if (m?.thumb_url && /^https:\/\//.test(m.thumb_url)) x.miniaturaIg = m.thumb_url
        }
      } catch { /* sin base: se enseña sin enlaces */ }
    }
  }
  for (const x of out) delete x._ruta
  out.sort((a, b) => b.cuando.localeCompare(a.cuando))
  return out
}

async function escaneaPorRevisar(ctx, cuenta, dirCuenta) {
  const out = []
  for (const rel of cuenta.por_revisar || []) {
    const dir = path.join(dirCuenta, rel)
    const red = rel.startsWith('redes')
    for (const n of (await lista(dir)).filter(f => VIDEO_RE.test(f) && !f.startsWith('.')).sort(ordena)) {
      const r = await reelDe(ctx, ctx.raices.ap, path.join(dir, n), { nombre: n })
      const res = red ? resultadoRedes(await leeResultado(dir, n)) : []
      out.push({
        ...r, donde: red ? (nombresRedes(cuenta.redes) || 'Otras redes') : 'Instagram', redes: res,
        motivo: red ? 'No salió en todas las redes: mira cuáles faltan.' : 'No se sabe si salió en Instagram: míralo en la app antes de volver a ponerlo en la cola.',
      })
    }
  }
  return out
}

async function cuentaArchivo(cuenta, dirCuenta) {
  let n = 0
  for (const rel of cuenta.archivo_solo_recuento || []) n += (await lista(path.join(dirCuenta, rel))).filter(f => VIDEO_RE.test(f)).length
  return n
}

// ── En edición ────────────────────────────────────────────────────────────

/** Quita rutas, comillas de código y espacios sobrantes de un texto para el panel. */
export function limpiaTexto(s) {
  return String(s || '')
    .replace(/`+/g, '')
    .replace(/(?:~|\/home\/[^/\s]+|\/tmp|\/run|\/etc)(?:\/[^\s/'"«»)]+)+\/?/g, (m) => path.basename(m.replace(/\/$/, '')))
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Lee el final de un fichero sin cargarlo entero. */
export async function leeCola(ruta, bytes) {
  const fh = await fsp.open(ruta, 'r')
  try {
    const { size } = await fh.stat()
    const ini = Math.max(0, size - bytes)
    const buf = Buffer.alloc(size - ini)
    await fh.read(buf, 0, buf.length, ini)
    let texto = buf.toString('utf8')
    if (ini > 0) texto = texto.slice(texto.indexOf('\n') + 1) // la primera línea sale cortada
    return texto
  } finally { await fh.close() }
}

/** El mensaje de texto de la sesión principal de una línea del log stream-json, o null. */
function pasoDeLinea(l) {
  if (!l || !l.includes('"assistant"')) return null
  let o
  try { o = JSON.parse(l) } catch { return null }
  if (o?.type !== 'assistant' || o.parent_tool_use_id != null) return null
  const textos = (o.message?.content || []).filter(c => c?.type === 'text' && String(c.text || '').trim())
  if (!textos.length) return null
  return { texto: textos.at(-1).text, cuando: o.timestamp || null }
}
const fmtPaso = (p, otro) => ({ texto: corta(limpiaTexto(p.texto), 240), cuando: p.cuando, ...(otro ? { otro } : {}) })

/**
 * El último mensaje de texto de la sesión principal en un log stream-json
 * (los de subagentes —con parent_tool_use_id— no cuentan). → { texto, cuando } o null.
 * Con `si` (una sesión compartida entre perfiles), el último que case con esa
 * regex; `otro: true` dice que lo más reciente es de otro perfil.
 */
export function ultimoPaso(lineas, { si = null } = {}) {
  const ls = Array.isArray(lineas) ? lineas : String(lineas || '').split('\n')
  let otro = false
  for (let i = ls.length - 1; i >= 0; i--) {
    const p = pasoDeLinea(ls[i])
    if (!p) continue
    if (si && !si.test(p.texto)) { otro = true; continue }
    return fmtPaso(p, otro)
  }
  return otro ? { texto: null, cuando: null, otro } : null
}

const BLOQUE_LOG = 256 << 10
const MAX_LOG_ATRAS = 64 << 20 // la primera vez se mira como mucho esto hacia atrás
const MARCA_ASISTENTE = Buffer.from('"type":"assistant"')

/**
 * Recorre un fichero de líneas de atrás hacia delante, por bloques, sin cargarlo
 * entero, desde el final hasta el byte `desde`, y para en cuanto `fn(línea)`
 * devuelve algo. La última línea sin salto (a medio escribir) no cuenta.
 * Con `marca`, solo se convierten a texto las líneas que la contienen.
 * `inicioDeLinea` dice si `desde` cae al principio de una línea (si no, el trozo
 * de antes del primer salto se descarta). → { val, fin, size }: `fin` es el byte
 * justo después del último salto de línea (para seguir desde ahí la próxima vez).
 */
export async function buscaAtras(ruta, fn, { desde = 0, inicioDeLinea = desde === 0, bloque = BLOQUE_LOG, marca = null } = {}) {
  const fh = await fsp.open(ruta, 'r')
  try {
    const { size } = await fh.stat()
    const ini0 = Math.min(Math.max(0, desde), size)
    let pos = size
    let carry = null
    let fin = null
    const prueba = (data, a, b) => {
      if (b <= a) return null
      if (marca && !data.subarray(a, b).includes(marca)) return null
      return fn(data.toString('utf8', a, b)) || null
    }
    while (pos > ini0) {
      const ini = Math.max(ini0, pos - bloque)
      const buf = Buffer.alloc(pos - ini)
      await fh.read(buf, 0, buf.length, ini)
      pos = ini
      const data = carry?.length ? Buffer.concat([buf, carry]) : buf
      let end = data.length
      if (fin == null) {
        const k = data.lastIndexOf(0x0a)
        if (k < 0) { carry = data; continue }
        fin = ini + k + 1
        end = k
      }
      for (let i = end - 1; i >= 0; i--) {
        if (data[i] !== 0x0a) continue
        const v = prueba(data, i + 1, end)
        if (v) return { val: v, fin, size }
        end = i
      }
      carry = data.subarray(0, end)
    }
    if (fin != null && inicioDeLinea && carry?.length) {
      const v = prueba(carry, 0, carry.length)
      if (v) return { val: v, fin, size }
    }
    return { val: null, fin: fin ?? ini0, size }
  } finally { await fh.close() }
}

/**
 * Qué está haciendo una sesión: su último mensaje de la sesión principal, aunque
 * quede muy atrás (los subagentes escriben mucho). La primera vez se busca hacia
 * atrás por bloques; después solo se lee lo que el log ha crecido desde entonces.
 */
const pasoCache = new Map() // `${ruta}|${si}` → { fin, size, ino, paso }
export async function pasoDeSesion(ruta, { si = null } = {}) {
  const key = ruta + '|' + (si ? si.source : '')
  const st = await fsp.stat(ruta)
  let prev = pasoCache.get(key)
  if (prev && (st.ino !== prev.ino || st.size < prev.fin)) prev = null
  if (prev && st.size === prev.size) return prev.paso
  let otro = false
  const desde = prev ? prev.fin : Math.max(0, st.size - MAX_LOG_ATRAS)
  const { val, fin, size } = await buscaAtras(ruta, (l) => {
    const p = pasoDeLinea(l)
    if (!p) return null
    if (si && !si.test(p.texto)) { otro = true; return null }
    return p
  }, { desde, inicioDeLinea: Boolean(prev) || desde === 0, marca: MARCA_ASISTENTE })
  let paso
  if (val) paso = fmtPaso(val, otro)
  else if (prev) paso = otro ? { ...(prev.paso || { texto: null, cuando: null }), otro: true } : prev.paso
  else paso = otro ? { texto: null, cuando: null, otro: true } : null
  if (pasoCache.size > 50) pasoCache.clear()
  pasoCache.set(key, { fin, size, ino: st.ino, paso })
  return paso
}

let tmuxCache = { exp: 0, val: new Map() }
async function tmuxViva(nombre) {
  if (!nombre || !/^[\w.-]+$/.test(nombre)) return null
  if (tmuxCache.exp < Date.now()) tmuxCache = { exp: Date.now() + CACHE_MS, val: new Map() }
  if (tmuxCache.val.has(nombre)) return tmuxCache.val.get(nombre)
  const v = await ejecuta('tmux', ['has-session', '-t', `=${nombre}`], { timeout: 2000 })
    .then(() => true)
    .catch((e) => (e?.code === 'ENOENT' ? null : (e?.killed ? null : false)))
  tmuxCache.val.set(nombre, v)
  return v
}

async function estadoSesion(s, timers, ahora) {
  const st = s.log ? await statSeguro(s.log) : null
  const terminada = s.resultado ? Boolean(await statSeguro(s.resultado)) : false
  const viva = await tmuxViva(s.tmux)
  const reanudar = s.pausa?.timer_reanudar && timers?.get(s.pausa.timer_reanudar)?.next
  let estado
  if (terminada) estado = 'terminada'
  else if (reanudar && reanudar > ahora) estado = 'en_pausa'
  else if (viva === false) estado = 'parada'
  else if (st && ahora - st.mtimeMs < TRABAJANDO_MS) estado = 'trabajando'
  else estado = st ? 'esperando' : 'parada'
  let paso = null
  let si = null
  try { si = s.paso_si ? new RegExp(s.paso_si, 'i') : null } catch { si = null }
  if (st) {
    try { paso = await pasoDeSesion(s.log, { si }) } catch { paso = null }
  }
  return {
    estado,
    actividad: st ? new Date(st.mtimeMs).toISOString() : null,
    reanuda: estado === 'en_pausa' ? new Date(reanudar).toISOString() : null,
    paso,
  }
}

async function escaneaEdicion(ctx, cuenta, timers, interno) {
  const sesiones = []
  const trabajo = []
  let reels = 0
  const vistos = new Set()
  for (const s of cuenta.sesiones || []) {
    const e = await estadoSesion(s, timers, ctx.ahora)
    sesiones.push({ nombre: s.etiqueta, estado: e.estado, actividad: e.actividad, reanuda: e.reanuda, paso: interno ? e.paso : null })
    for (const t of s.trabajo || []) {
      const k = t.etiqueta + (t.glob || t.carpetas)
      if (vistos.has(k)) continue
      vistos.add(k)
      const items = t.carpetas ? await trabajoPorCarpetas(ctx, cuenta, t) : await trabajoPorGlob(ctx, t)
      reels += items.filter(r => r.estado !== 'en_cola').length
      trabajo.push({ etiqueta: t.etiqueta, sesion: s.etiqueta, reels: items })
    }
  }
  return { sesiones, trabajo, reels }
}

const ESTADO_TRABAJO = {
  por_montar: 'Por montar', en_edicion: 'Editándose', en_revision: 'En revisión', montado: 'Montado, falta revisarlo',
  midiendo: 'Revisándose', medido: 'Medido, falta la revisión visual', pendiente: 'Esperando revisión',
  aprobado: 'Aprobado', con_fallos: 'Con fallos: se está arreglando', en_cola: 'Aprobado y en la cola', nuevo: 'Recién montado',
}

/**
 * Los veredictos de revisión de unas variaciones → Map(id → { aprobado, fallos }).
 * Entiende los dos formatos: veredicto_*_r<n>.json con { videos: [{ id, aprobado }] }
 * (la ronda más alta manda) y un <nombre>.json por variación con «aprobada» (Hugo).
 */
export async function leeVeredictos(patron) {
  const veredictos = new Map()
  if (!patron) return veredictos
  const vdir = baseDeGlob(patron)
  const vre = globARegex(path.basename(patron))
  const fich = (await lista(vdir)).filter(f => vre.test(f)).sort((a, b) => ronda(a) - ronda(b) || ordena(a, b))
  for (const f of fich) { // la ronda más alta manda
    const j = await leeJson(path.join(vdir, f))
    if (!j || typeof j !== 'object') continue
    if (Array.isArray(j.videos)) { for (const v of j.videos) if (v?.id) veredictos.set(v.id, v) }
    else {
      // Un fichero por variación (Hugo): rev/<nombre>.json con «aprobada» y «fallos».
      const ok = j.aprobado ?? j.aprobada
      if (typeof ok !== 'boolean') continue
      const v = { ...j, aprobado: ok }
      veredictos.set(f.replace(/\.json$/i, ''), v)
      if (typeof j.nombre === 'string') veredictos.set(path.basename(j.nombre).replace(/\.(json|mp4|mov)$/i, ''), v)
    }
  }
  return veredictos
}

/** Variaciones (silvestre, DDC, Hugo): un .mp4 por variación en una carpeta. */
async function trabajoPorGlob(ctx, t) {
  const dir = baseDeGlob(t.glob)
  const re = globARegex(path.basename(t.glob))
  const nombres = (await lista(dir)).filter(f => re.test(f) && VIDEO_RE.test(f)).sort(ordena)
  const manifiesto = t.manifiesto ? await leeJson(t.manifiesto, 8 << 20) : null
  const filtro = t.manifiesto_filtro || {}
  const porMp4 = new Map((Array.isArray(manifiesto) ? manifiesto : [])
    .filter(m => Object.entries(filtro).every(([k, v]) => m?.[k] === v))
    .map(m => [m.mp4, m]))
  const encolados = new Set()
  if (t.encolados) for (const l of String(await leeTexto(t.encolados, 1 << 20) || '').split('\n')) { const id = l.split('\t')[0]?.trim(); if (id) encolados.add(id) }
  const veredictos = await leeVeredictos(t.veredictos)
  const primeras = t.primeras_lineas ? await leeJson(t.primeras_lineas) : null
  const definicion = t.definicion && !primeras ? await leeJson(t.definicion) : null
  const reNombre = t.nombre_regex ? new RegExp(t.nombre_regex) : null
  const out = []
  for (const f of nombres) {
    const abs = path.join(dir, f)
    const st = await statSeguro(abs)
    if (!st?.isFile() || ctx.ahora - st.mtimeMs < EN_ESCRITURA_MS) continue
    const base = f.replace(/\.[^.]+$/, '')
    let textos
    const m = reNombre?.exec(f)
    if (m) {
      const v = Number(m[2]) - 1
      const linea = primeras?.[m[1]]?.[v]
      const gancho = definicion?.[m[1]]?.v?.[v]?.[1]
      const t1 = linea || (gancho && typeof gancho === 'object' ? [gancho.l1, gancho.l2].filter(Boolean).join(' ') : '')
      if (t1) {
        const txt = await leeTexto(path.join(dir, base + '.txt'))
        textos = { titulo: corta(primeraLinea(t1), 90), caption: txt ? corta(txt, 2200) : '' }
      }
    }
    const r = await reelDe(ctx, dir, abs, { nombre: f, textos })
    let estado = 'nuevo'
    let fallos = null
    const man = porMp4.get(abs)
    const id = man?.id || base
    if (encolados.has(id)) estado = 'en_cola'
    else if (veredictos.has(id)) {
      const v = veredictos.get(id)
      estado = v.aprobado ? 'aprobado' : 'con_fallos'
      if (!v.aprobado) fallos = (v.fallos || []).map(x => corta(limpiaTexto(x), 200)).slice(0, 3)
    } else if (t.revision && !id.includes('/') && (await statSeguro(t.revision.replaceAll('{id}', id)))?.isDirectory()) {
      estado = 'en_revision' // ya tiene carpeta de revisión, pero aún no hay veredicto
    } else if (man?.rev) {
      if (await statSeguro(man.rev + '.lock')) estado = 'midiendo'
      else if (await statSeguro(path.join(man.rev, 'HECHO'))) estado = 'medido'
      else estado = 'pendiente'
    }
    out.push({ ...r, estado, estadoTexto: ESTADO_TRABAJO[estado], fallos })
  }
  return out
}
const ronda = (f) => Number(/_r(\d+)\./.exec(f)?.[1] || 0)

/** Elena: una carpeta por reel con <id>.mp4, <id>.txt, reel.json, _build y _rev. */
async function trabajoPorCarpetas(ctx, cuenta, t) {
  const dir = baseDeGlob(t.carpetas.replace(/\/?$/, '/x'))
  const ids = (await lista(dir)).filter(f => !f.startsWith('.') && !f.startsWith('_')).sort(ordena)
  const raiz = path.join(ctx.raices.ap)
  const colaNormal = await lista(path.join(raiz, 'reels-normales'))
  const colaPrueba = await lista(path.join(raiz, 'reels-prueba'))
  const out = []
  for (const id of ids) {
    const d = path.join(dir, id)
    const sd = await statSeguro(d)
    if (!sd?.isDirectory()) continue
    const mp4 = path.join(d, `${id}.mp4`)
    const st = await statSeguro(mp4)
    const txt = await leeTexto(path.join(d, `${id}.txt`))
    const textos = tituloDe({ txt, nombre: id })
    const mt = async (p) => (await statSeguro(p))?.mtimeMs || 0
    let estado
    const enCola = colaNormal.some(f => new RegExp(`^P\\d{2}_${escapa(id)}\\.mp4$`).test(f))
      || colaPrueba.some(f => new RegExp(`^T\\d{2}_${escapa(id)}_V`).test(f))
    const reciente = st && ctx.ahora - st.mtimeMs < EN_ESCRITURA_MS
    if (enCola) estado = 'en_cola'
    else if (!st || reciente) estado = st ? 'en_edicion' : 'por_montar'
    else {
      const revs = await lista(path.join(d, '_rev'))
      let ultRev = 0
      for (const r of revs) ultRev = Math.max(ultRev, await mt(path.join(d, '_rev', r)))
      const edit = Math.max(await mt(path.join(d, 'reel.json')), await mt(path.join(d, '_build')))
      if (edit > st.mtimeMs) estado = 'en_edicion'
      else if (ultRev > st.mtimeMs) estado = 'en_revision'
      else estado = 'montado'
    }
    const r = st && !reciente
      ? await reelDe(ctx, dir, mp4, { nombre: id, textos })
      : { id: idDe(mp4), nombre: id, codigo: codigoDe(id), titulo: textos.titulo, caption: textos.caption, video: null, miniatura: null, bytes: null, modificado: st ? new Date(st.mtimeMs).toISOString() : null }
    out.push({ ...r, estado, estadoTexto: ESTADO_TRABAJO[estado], fallos: null })
  }
  return out
}
const escapa = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// ── Avisos de los publicadores (últimas 48 h) ─────────────────────────────

const LOG_DONDE = {
  normal_ig: 'Instagram', prueba_ig: 'Instagram · prueba', redes: 'Otras redes', 'redes-tras-ig': 'Otras redes', 'redes-atrasados': 'Otras redes · anteriores', redes_tras_ig: 'Otras redes',
}
/**
 * Las líneas con ✗ o ⚠ de un log, con su hora (de España). Un «✗ No se pudo
 * publicar: motivo» sin hora se junta con la línea con hora que lo sigue.
 */
export function avisosDeLog(texto, { desde = 0 } = {}) {
  const out = []
  let motivo = null
  for (const linea of String(texto || '').split('\n')) {
    const l = linea.trim()
    if (!l) continue
    const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2}) · (.*)$/.exec(l)
    if (!m) {
      const sin = /^[✗⚠]\s*(?:No se pudo publicar:\s*)?(.+)$/.exec(l)
      if (sin) motivo = sin[1]
      continue
    }
    const cuerpo = m[7].trim()
    if (!/[✗⚠]/.test(cuerpo)) { if (/✓/.test(cuerpo)) motivo = null; continue }
    const cuando = madridAUtc(+m[1], +m[2], +m[3], +m[4], +m[5], +m[6])
    if (cuando >= desde) {
      const grave = /✗/.test(cuerpo) ? 'fallo' : 'dudoso'
      out.push({ cuando, nivel: grave, texto: textoAviso(cuerpo), motivo: motivo ? motivoAviso(motivo) : null })
    }
    motivo = null
  }
  return out
}

const mayuscula = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s)

/** Una línea de log para el panel: sin símbolos, con el título del vídeo en vez del fichero y en castellano llano. */
export function textoAviso(cuerpo) {
  let s = String(cuerpo || '').replace(/^[✗⚠✓]\s*/, '').trim()
  if (/^Upload-Post lo rechazó/i.test(s)) return 'El servicio que sube los vídeos a las redes lo rechazó.'
  if (/^no se pudo mandar/i.test(s)) return 'No se pudo mandar el vídeo a las redes (fallo de conexión).'
  const red = /^(tiktok|youtube|x|linkedin|instagram):\s*[✗⚠]\s*(.*)$/i.exec(s)
  if (red) return corta(`${REDES[red[1].toLowerCase()]}: no salió${red[2] ? `. ${motivoAviso(red[2])}` : '.'}`, 220)
  const titulo = (f) => `«${nombreLimpio(path.basename(f))}»`
  let m = /^no se publicó:\s*(\S+\.(?:mp4|mov))\b/i.exec(s)
  if (m) return corta(`No se publicó ${titulo(m[1])}: se queda en la cola para la próxima pasada.`, 220)
  m = /^NO SE SABE si salió:\s*(\S+\.(?:mp4|mov))\b/i.exec(s)
  if (m) return corta(`No se sabe si salió ${titulo(m[1])}: está en «Hay que mirarlo a mano».`, 220)
  m = /^revisar a mano:\s*(\S+\.(?:mp4|mov))\b/i.exec(s)
  if (m) return corta(`${titulo(m[1])} no salió en todas las redes: hay que mirarlo a mano.`, 220)
  s = s.replace(/\s*→.*$/, '')
  s = limpiaTexto(s).replace(/[^\s«»"']+\.(mp4|mov|json|txt)\b/gi, titulo)
    .replace(/\bUpload-Post\b/g, 'el servicio de subida')
  return corta(mayuscula(s), 220)
}

const MOTIVOS = [
  [/does not have permission|not authorized|permission/i, 'Instagram no deja publicar esto con los permisos que tiene ahora la cuenta (falta activar la función o reconectar Instagram en HELM).'],
  [/session has expired|access token|OAuth|token (is )?(invalid|expired)/i, 'La conexión con Instagram ha caducado: hay que volver a conectarla en HELM.'],
  [/rate limit|too many|limit reached|application request limit/i, 'Instagram ha frenado las publicaciones por hacer demasiadas seguidas; se vuelve a intentar más tarde.'],
  [/timed? ?out|timeout|ETIMEDOUT|ECONNRESET|network/i, 'La conexión falló a mitad de la subida; se vuelve a intentar en la próxima pasada.'],
  [/too short/i, 'El vídeo es demasiado corto para esa red.'],
  [/too long|duration/i, 'El vídeo es demasiado largo para esa red.'],
  [/media (id )?not (found|ready)|not finished processing|status_code.*ERROR|\(ERROR\)/i, 'Instagram no pudo procesar el vídeo.'],
]
/** El motivo de un fallo, traducido si viene en inglés. */
export function motivoAviso(motivo) {
  const s = limpiaTexto(motivo)
  const espanol = /[áéíóúñ¿¡]|\b(se|el|la|los|las|de|del|que|en|por|para|una?|está|ha|pudo)\b/i.test(s)
  if (espanol) return corta(mayuscula(s), 200)
  for (const [re, txt] of MOTIVOS) if (re.test(s)) return txt
  // Sin traducción conocida: se dice que es un error de la plataforma y se enseña tal cual.
  if (/\b(the|does|not|have|this|action|is|was|for|error|invalid|failed|cannot|unable|please|request|video|too)\b/i.test(s)) return corta(`Error de la plataforma (en inglés): «${s}»`, 200)
  return corta(mayuscula(s), 200)
}

async function leeAvisos(cuenta, ahora) {
  const vistos = new Set()
  const out = []
  for (const [clave, ruta] of Object.entries(cuenta.logs || {})) {
    if (clave === 'rutina' || typeof ruta !== 'string' || vistos.has(ruta)) continue
    vistos.add(ruta)
    const st = await statSeguro(ruta)
    if (!st?.isFile() || st.mtimeMs < ahora - 48 * 3600_000) continue
    let texto
    try { texto = await leeCola(ruta, 96 << 10) } catch { continue }
    for (const a of avisosDeLog(texto, { desde: ahora - 48 * 3600_000 })) out.push({ ...a, cuando: new Date(a.cuando).toISOString(), donde: LOG_DONDE[clave] || 'Publicador' })
  }
  return agrupaAvisos(out).slice(0, 25)
}

/** Los avisos repetidos (el mismo fallo cada hora) se juntan en uno con «veces». Lo último primero. */
export function agrupaAvisos(lista) {
  const por = new Map()
  for (const a of [...lista].sort((x, y) => String(y.cuando).localeCompare(String(x.cuando)))) {
    const k = `${a.donde}\0${a.nivel}\0${a.motivo || a.texto.replace(/\S+\.(mp4|mov|json)\b/gi, '')}`
    const v = por.get(k)
    if (v) { v.veces++; v.desde = a.cuando } else por.set(k, { ...a, veces: 1, desde: a.cuando })
  }
  return [...por.values()]
}

// ── Tareas de la Fábrica (solo para el equipo) ────────────────────────────

export function filtraTareas(filas, cfg, cuenta) {
  const f = cuenta.fabrica || {}
  const comun = cfg?.fabrica_comun || {}
  const re = (s) => { try { return s ? new RegExp(s, 'i') : null } catch { return null } }
  const reTitulo = re(f.titulo_regex)
  const reMenciona = re(f.menciona)
  const reReels = re(cfg?.fabrica_reels_regex || 'reel')
  const reComun = re(comun.titulo_regex)
  const fases = new Set((f.fases || []).map(x => x.toLowerCase()))
  const fasesComun = new Set((comun.fases || []).map(x => x.toLowerCase()))
  const ids = new Set(f.ids || [])
  const clientIds = new Set(f.client_ids || [])
  return (filas || []).filter(t => {
    if (!t || t.estado === 'hecho' || TAREAS_FUERA.has(String(t.id).slice(0, 8))) return false
    if (clientIds.size && !clientIds.has(t.client_id)) return false
    if (ids.has(t.id)) return true
    const titulo = String(t.titulo || '')
    const fase = String(t.fase || '').toLowerCase()
    const deReels = reReels?.test(titulo) || reReels?.test(fase)
    if ((fases.has(fase) || reTitulo?.test(titulo)) && deReels) return true
    // Las transversales (Autopublicador…) solo donde se menciona este perfil.
    if ((fasesComun.has(fase) || reComun?.test(titulo)) && reMenciona?.test(titulo)) return true
    return false
  })
}

async function tareasDe(db, cfg, cuenta) {
  const clientIds = cuenta.fabrica?.client_ids || []
  if (!clientIds.length) return []
  const { data, error } = await db.from('fabrica_tareas')
    .select('id, client_id, agente, estado, titulo, fase, notas, updated_at')
    .in('client_id', clientIds).neq('estado', 'hecho')
    .order('updated_at', { ascending: false }).limit(400)
  if (error) throw error
  return filtraTareas(data, cfg, cuenta).slice(0, 20).map(t => {
    const notas = Array.isArray(t.notas) ? t.notas : []
    const ult = notas.at(-1)
    return {
      id: t.id, titulo: corta(t.titulo, 160), estado: t.estado, estadoTexto: ESTADOS_FABRICA[t.estado] || t.estado,
      actualizado: t.updated_at,
      nota: ult ? { fecha: ult.fecha || null, texto: corta(limpiaTexto(ult.texto || ''), 280) } : null,
    }
  })
}

// ── Servir vídeo y miniatura ──────────────────────────────────────────────

/** Cabecera Range → { ini, fin }, 'mal' (416) o null (respuesta entera). */
export function rango(cabecera, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(cabecera || '').trim())
  if (!m) return null
  let ini, fin
  if (m[1] === '') {
    if (m[2] === '') return null
    const n = Number(m[2])
    if (!n) return 'mal'
    ini = Math.max(0, size - n); fin = size - 1
  } else {
    ini = Number(m[1]); fin = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
  }
  if (!Number.isSafeInteger(ini) || !Number.isSafeInteger(fin) || ini >= size || fin < ini) return 'mal'
  return { ini, fin }
}

const TIPOS = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }

function cabecerasComunes(res, tipo) {
  res.setHeader('Content-Type', tipo)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
  res.setHeader('Cache-Control', 'private, max-age=600')
}

/** Manda un fichero con soporte de Range (y HEAD). Espera al stream: api-server.mjs cierra al volver. */
export async function mandaFichero(req, res, real, st, tipo) {
  cabecerasComunes(res, tipo)
  res.setHeader('Accept-Ranges', 'bytes')
  res.setHeader('Content-Disposition', `inline; filename="${tipo.startsWith('image') ? 'miniatura.jpg' : 'reel.mp4'}"`)
  res.setHeader('ETag', `"${st.size}-${Math.floor(st.mtimeMs)}"`)
  const r = rango(req.headers?.range, st.size)
  if (r === 'mal') {
    res.setHeader('Content-Range', `bytes */${st.size}`)
    res.statusCode = 416
    return res.end()
  }
  const ini = r ? r.ini : 0
  const fin = r ? r.fin : st.size - 1
  res.statusCode = r ? 206 : 200
  if (r) res.setHeader('Content-Range', `bytes ${ini}-${fin}/${st.size}`)
  res.setHeader('Content-Length', String(st.size ? fin - ini + 1 : 0))
  if (req.method === 'HEAD' || !st.size) return res.end()
  try {
    await pipeline(fs.createReadStream(real, { start: ini, end: fin }), res)
  } catch {
    if (!res.headersSent) { res.statusCode = 500; return res.end() }
    res.destroy()
  }
}

// Miniaturas: un fotograma a 1 s, 360 px de ancho, con nice 19 y de una en una
// (el minipc tiene los 4 núcleos con renders). Se guardan en ~/.cache/helm-taller.
const FFMPEG = () => process.env.HELM_FFMPEG || 'ffmpeg'
const enCurso = new Map()
const esperando = []
let activos = 0
const MAX_COLA_MINIS = 300

export const claveMiniatura = (real, st) => crypto.createHash('sha1').update(`${real}\0${st.size}\0${Math.floor(st.mtimeMs)}`).digest('hex')

function siguienteMini() {
  while (activos < 1 && esperando.length) {
    const job = esperando.shift()
    activos++
    job().finally(() => { activos--; siguienteMini() })
  }
}

/** La miniatura de un vídeo: la de caché o una nueva (en cola). → ruta del JPG. */
export function miniatura(real, st) {
  const clave = claveMiniatura(real, st)
  const final = path.join(dirMiniaturas(), `${clave}.jpg`)
  if (fs.existsSync(final)) return Promise.resolve(final)
  if (enCurso.has(clave)) return enCurso.get(clave)
  if (esperando.length >= MAX_COLA_MINIS) return Promise.reject(Object.assign(new Error('ocupado'), { ocupado: true }))
  const p = new Promise((resolve, reject) => {
    esperando.push(async () => {
      try {
        await fsp.mkdir(dirMiniaturas(), { recursive: true })
        const tmp = `${final}.${process.pid}.${Date.now()}.tmp.jpg`
        const args = (ss) => ['-n', '19', FFMPEG(), '-hide_banner', '-loglevel', 'error', '-ss', ss, '-i', real, '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '6', '-y', tmp]
        await ejecuta('nice', args('1'), { timeout: 30_000 }).catch(() => null)
        if (!(await fsp.stat(tmp).catch(() => null))?.size) await ejecuta('nice', args('0'), { timeout: 30_000 }).catch(() => null)
        if (!(await fsp.stat(tmp).catch(() => null))?.size) { await fsp.rm(tmp, { force: true }); throw new Error('sin fotograma') }
        await fsp.rename(tmp, final)
        resolve(final)
      } catch (e) { reject(e) } finally { enCurso.delete(clave) }
    })
    siguienteMini()
  })
  enCurso.set(clave, p)
  p.catch(() => {})
  return p
}

/**
 * GET|HEAD ?action=taller-media&t=<token>[&tipo=mini]: el vídeo (con Range) o
 * su miniatura. El token lo firma el taller (kind 'reels-taller', 1 h) y lleva
 * el perfil, la raíz y la ruta relativa; la raíz se vuelve a calcular aquí con
 * el perfil del token, así que un token no sirve para otra cuenta.
 * @param {{ verifica: (t:string)=>Promise<object>, carpetaBd?: (clientId:string)=>Promise<string|null> }} deps
 */
export async function sirveMedia(req, res, { verifica, carpetaBd }) {
  const noEsta = () => { res.setHeader('Cache-Control', 'no-store'); return res.status(404).json({ error: 'Ese vídeo ya no está' }) }
  let t
  try {
    t = await verifica(String(req.query.t || ''))
    if (t?.kind !== TOKEN_KIND || typeof t.clientId !== 'string' || typeof t.r !== 'string' || typeof t.p !== 'string') throw new Error()
  } catch {
    return res.status(401).json({ error: 'Enlace caducado: recarga la página' })
  }
  const cfg = await leeConfig()
  const cuenta = cuentaDe(cfg, t.clientId, carpetaBd ? await carpetaBd(t.clientId).catch(() => null) : null)
  if (!cuenta) return noEsta()
  const raiz = raicesDe(cfg, cuenta)[t.r]
  if (!raiz) return noEsta()
  const hallado = await rutaSegura(raiz, t.p)
  if (!hallado) return noEsta()
  const { real, st } = hallado
  const ext = path.extname(real).toLowerCase()
  if (req.query.tipo === 'mini' && ext !== '.jpg' && ext !== '.jpeg') {
    let jpg
    try {
      // Se espera poco: si no está a tiempo, el panel enseña un marcador y la vuelve a pedir en un rato.
      jpg = await Promise.race([miniatura(real, st), new Promise(r => setTimeout(() => r(null), 2500))])
    } catch (e) { jpg = e?.ocupado ? null : undefined }
    if (!jpg) {
      res.setHeader('Retry-After', '20')
      res.setHeader('Cache-Control', 'no-store')
      return res.status(jpg === null ? 503 : 404).json({ error: jpg === null ? 'La miniatura se está preparando' : 'Sin miniatura' })
    }
    const sj = await fsp.stat(jpg)
    return mandaFichero(req, res, jpg, sj, 'image/jpeg')
  }
  return mandaFichero(req, res, real, st, TIPOS[ext] || 'application/octet-stream')
}
