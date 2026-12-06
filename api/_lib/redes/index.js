// HELM — las cuatro redes juntas: registro, estado para el panel, publicar en
// una red con la misma forma que publicaReel, y el publicador de la tabla
// helm_redes_publicaciones (lo llama scripts/redes-publica.mjs).
import { REDES, RedError, getRedConfig, saveRedConfig, borraRedConfig } from './comun.js'
import { X } from './x.js'
import { YOUTUBE } from './youtube.js'
import { TIKTOK } from './tiktok.js'
import { LINKEDIN, conOrganizaciones } from './linkedin.js'
import { adaptaTexto } from './texto.js'

export { REDES, RedError }
export const REGISTRO = { x: X, youtube: YOUTUBE, tiktok: TIKTOK, linkedin: LINKEDIN }
export const TABLA = 'helm_redes_publicaciones'

export const redValida = (red) => REDES.includes(red)

// Topes por día. Los de YouTube son de TODO el proyecto de Google (cuota de
// 10.000 unidades; una subida gasta 1.600), no de cada perfil. Se pueden cambiar
// con REDES_TOPE_<RED> cuando lleguen las ampliaciones.
const TOPES = { x: 15, youtube: 6, tiktok: 15, linkedin: 10 }
export const topeDia = (red) => Number(process.env[`REDES_TOPE_${red.toUpperCase()}`]) || TOPES[red]
export const topeGlobal = (red) => red === 'youtube'

/** Lo que enseña el apartado Redes de cada red, sin un solo token. */
export async function estadoRedes(supabase, clientId) {
  const out = []
  for (const red of REDES) {
    const def = REGISTRO[red]
    const row = await getRedConfig(supabase, clientId, red)
    const cfg = row?.config || {}
    const conectada = Boolean(row?.enabled && cfg.accessToken)
    const caduca = Number(cfg.expiresAt) || null
    const avisos = []
    // LinkedIn sin refresh token: a los 60 días hay que reconectar.
    if (conectada && red === 'linkedin' && !cfg.refreshToken && caduca && caduca - Date.now() < 7 * 86_400_000) {
      avisos.push(`El permiso caduca el ${new Date(caduca).toLocaleDateString('es-ES')}: vuelve a conectar antes.`)
    }
    if (conectada && red === 'tiktok' && cfg.refreshExpiresAt && cfg.refreshExpiresAt - Date.now() < 14 * 86_400_000) {
      avisos.push('El permiso de TikTok caduca pronto: vuelve a conectar.')
    }
    out.push({
      red,
      nombre: def.nombre,
      appConfigurada: !def.credsMissing(),
      conectada,
      cuenta: conectada ? (cfg.cuenta || null) : null,
      conectadaEn: cfg.conectadaEn || null,
      caduca: red === 'linkedin' && !cfg.refreshToken ? caduca : null,
      avisos,
      ...(red === 'linkedin' ? { organizaciones: cfg.organizaciones || [], autor: cfg.autor || null, paginas: conOrganizaciones() } : {}),
      ...(red === 'youtube' ? { privacidad: cfg.privacidad || 'public' } : {}),
    })
  }
  return out
}

/**
 * Publica en una red. Misma forma que publicaReel de Instagram:
 *   publicaEnRed(supabase, clientId, 'x', { video, caption, texto, titulo, opciones, onEstado })
 * → { postId, permalink, ... }
 */
export async function publicaEnRed(supabase, clientId, red, args = {}) {
  if (!redValida(red)) throw new RedError(`Red desconocida: ${red}`, 400)
  const def = REGISTRO[red]
  if (def.credsMissing()) throw new RedError(`Al servidor le faltan las claves de la app de ${def.nombre}`, 400)
  if (red === 'youtube') {
    return def.publica(supabase, clientId, { ...args, descripcion: args.texto || undefined, privacidad: args.opciones?.privacidad })
  }
  if (red === 'tiktok') {
    const texto = args.texto ?? adaptaTexto('tiktok', args.caption || '').texto
    return def.publica(supabase, clientId, { video: args.video, texto, opciones: args.opciones || {}, onEstado: args.onEstado })
  }
  return def.publica(supabase, clientId, args)
}

/** Borrador de una red a partir del caption de Instagram. */
export function borrador(red, caption, { titulo } = {}) {
  const a = adaptaTexto(red, caption, { titulo })
  if (red === 'youtube') return { titulo: a.titulo, texto: a.descripcion }
  return { titulo: null, texto: a.texto }
}

export async function guardaAutor(supabase, clientId, autor) {
  const row = await getRedConfig(supabase, clientId, 'linkedin')
  const cfg = row?.config || {}
  const validos = [cfg.cuenta?.id, ...(cfg.organizaciones || []).map(o => o.urn)].filter(Boolean)
  if (!validos.includes(autor)) throw new RedError('Esa página no es de esta cuenta de LinkedIn', 400)
  await saveRedConfig(supabase, clientId, 'linkedin', { ...cfg, autor })
}

// ── El publicador ────────────────────────────────────────────────────────────

async function publicadasHoy(supabase, red, clientId) {
  const desde = new Date(); desde.setHours(0, 0, 0, 0)
  let q = supabase.from(TABLA).select('id', { count: 'exact', head: true })
    .eq('red', red).eq('estado', 'publicado').gte('publicado_en', desde.toISOString())
  if (!topeGlobal(red)) q = q.eq('client_id', clientId)
  const { count } = await q
  return count || 0
}

async function videoDe(supabase, fila) {
  if (fila.cola_id) {
    const { data } = await supabase.from('helm_reels_cola').select('video').eq('id', fila.cola_id).maybeSingle()
    if (data?.video) return data.video
  }
  return fila.video
}

/**
 * Publica las filas aprobadas cuya hora ha llegado. Una a una (subir vídeos en
 * paralelo no gana nada y multiplica la memoria). Un fallo sin respuesta de la
 * red queda «dudoso» y NO se reintenta solo: hay que mirarlo en la red.
 */
export async function procesaPendientes(supabase, { limite = 5, log = () => {} } = {}) {
  const { data: filas, error } = await supabase.from(TABLA)
    .select('*').eq('estado', 'aprobado').lte('publicar_en', new Date().toISOString())
    .order('publicar_en', { ascending: true }).limit(limite)
  if (error) throw error
  const hechos = []
  for (const fila of filas || []) {
    if (await publicadasHoy(supabase, fila.red, fila.client_id) >= topeDia(fila.red)) {
      log(`tope diario de ${fila.red} alcanzado; ${fila.id} espera a mañana`)
      continue
    }
    // Cerrojo: solo la coge quien la pasa de aprobado a publicando.
    const { data: cogida } = await supabase.from(TABLA)
      .update({ estado: 'publicando', intentos: (fila.intentos || 0) + 1 })
      .eq('id', fila.id).eq('estado', 'aprobado').select('id').maybeSingle()
    if (!cogida) continue
    try {
      const video = await videoDe(supabase, fila)
      const r = await publicaEnRed(supabase, fila.client_id, fila.red, {
        video, caption: fila.caption, texto: fila.texto, titulo: fila.titulo || undefined, opciones: fila.opciones || {},
        onEstado: (e, i) => log(`${fila.red} ${fila.id.slice(0, 8)}: ${e} (${i + 1})`),
      })
      await supabase.from(TABLA).update({
        estado: 'publicado', post_id: r.postId || null, permalink: r.permalink || null,
        resultado: r, error: null, publicado_en: new Date().toISOString(),
      }).eq('id', fila.id)
      hechos.push({ id: fila.id, red: fila.red, ok: true, permalink: r.permalink })
      log(`✓ ${fila.red} ${fila.id.slice(0, 8)} → ${r.permalink || r.postId}`)
    } catch (e) {
      const dudoso = Boolean(e?.dudoso || e?.sinRespuesta)
      // La red ya no acepta el permiso: fuera los tokens (política de privacidad)
      // y el panel pedirá reconectar.
      if (e?.statusCode === 401) await borraRedConfig(supabase, fila.client_id, fila.red).catch(() => {})
      await supabase.from(TABLA).update({ estado: dudoso ? 'dudoso' : 'fallo', error: String(e?.message || e).slice(0, 1000) }).eq('id', fila.id)
      hechos.push({ id: fila.id, red: fila.red, ok: false, dudoso, error: e?.message })
      log(`✗ ${fila.red} ${fila.id.slice(0, 8)}: ${e?.message}`)
    }
  }
  return hechos
}
