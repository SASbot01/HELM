// HELM — capa de datos. Lee/escribe directo a Supabase (RLS "allow all" + anon key).
import { supabase } from '../utils/supabase'
import { esDeEsteProducto, productoActual } from './producto'
import { SLUG_RE, slugify, RUTAS_DE_LA_WEB, filaPerfilNuevo, pipelineInicial } from './perfilNuevo'
import { tipoDeArchivo, NO_ADMITIDO } from '../../api/_lib/almacen.js'
import { tras401 } from './sesion'

export { supabase }

export const money = (n) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(Number(n) || 0)

export const fmtDate = (d) => {
  if (!d) return '—'
  try {
    // Una fecha sola (AAAA-MM-DD) se lee como medianoche UTC: en una zona con
    // desfase negativo (Latinoamérica) saldría el día anterior.
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
      return new Date(`${d}T12:00:00Z`).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', timeZone: 'UTC' })
    }
    return new Date(d).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })
  } catch { return d }
}

export const todayISO = () => new Date().toISOString().slice(0, 10)

// Lista de clientes (perfiles). El primero activo es el seleccionado por defecto.
export async function listClients() {
  const { data, error } = await supabase
    .from('clients')
    // logo_url / brand_name / brand_subtitle son la marca blanca: con ellos el
    // panel se pinta con la identidad del negocio en vez de con la de HELM.
    .select('id, slug, name, client_type, primary_color, logo_url, brand_name, brand_subtitle, agencia_id')
    .eq('active', true)
    .order('created_at', { ascending: true })
  if (error) { console.warn('[helm] listClients', error.message); return [] }
  // Cada dominio enseña solo los perfiles de SU producto: en HELM no aparecen
  // los despachos y en el vertical de consultoría no aparecen los
  // infoproductores. Se filtra aquí, que es por donde pasan todas las listas.
  return (data || []).filter(c => esDeEsteProducto(c))
}

// ── Perfiles (clientes) ────────────────────────────────────────────────────

// La URL, la fila y el pipeline de un perfil nuevo salen de perfilNuevo.js,
// lo mismo que cuando lo crea el servidor (api/perfiles.js, al convertir un
// alta pública).
export { slugify }

// Crea un perfil de negocio (fila en clients) + su pipeline por defecto y,
// opcionalmente, un usuario de acceso (team admin). Todo scoped a Supabase
// con anon key (RLS allow-all). Devuelve el cliente creado.
export async function createProfile({ name, slug, client_type = 'growth', primary_color, admin } = {}) {
  const cleanName = String(name || '').trim()
  if (!cleanName) throw new Error('El nombre del perfil es obligatorio')
  const cleanSlug = slugify(slug || cleanName)
  if (!SLUG_RE.test(cleanSlug)) throw new Error('URL inválida: usa a-z, 0-9 y guiones (3-40)')
  if (RUTAS_DE_LA_WEB.has(cleanSlug)) throw new Error(`La URL "${cleanSlug}" es de la propia web: elige otra.`)

  // Unicidad de slug.
  const { data: dup } = await supabase.from('clients').select('id').eq('slug', cleanSlug).maybeSingle()
  if (dup) throw new Error(`Ya existe un perfil con la URL "${cleanSlug}"`)

  // 1) Cliente
  const { data: client, error } = await supabase
    .from('clients').insert(filaPerfilNuevo({ slug: cleanSlug, name: cleanName, clientType: client_type, primaryColor: primary_color }))
    .select('id, slug, name, client_type, primary_color').single()
  if (error) {
    console.warn('[helm] createProfile', error.message)
    // La URL es única en toda la plataforma, pero la comprobación de arriba
    // solo ve los perfiles de tu agencia: si la tiene otra, choca aquí.
    if (error.code === '23505') throw new Error(`La URL "${cleanSlug}" ya está cogida. Prueba con otra.`)
    throw error
  }

  // 2) Pipeline por defecto (best-effort)
  try {
    // Las mismas etapas que usa el CRM, no una copia aparte: cuando eran dos
    // listas distintas, los perfiles nuevos nacían con claves en inglés y sin
    // la etapa de seguimiento.
    await supabase.from('crm_pipelines').insert(pipelineInicial(client.id))
  } catch (e) { console.warn('[helm] createProfile pipeline', e?.message) }

  // 3) Usuario de acceso opcional (login del cliente)
  if (admin?.email && admin?.password) {
    try {
      // Por el servidor (api/equipo.js), que hashea la contraseña: el navegador
      // ya no puede escribir en `team`, que guarda las credenciales.
      await apiFetch('/api/equipo?action=grant', {
        method: 'POST',
        body: {
          clientId: client.id,
          name: (admin.name || cleanName).trim(),
          email: String(admin.email).trim().toLowerCase(),
          password: String(admin.password),
          level: 'propietario',
        },
      })
    } catch (e) { console.warn('[helm] createProfile admin', e?.message); throw new Error('Perfil creado, pero falló crear el acceso: ' + (e?.message || e)) }
  }

  return client
}

// Helpers CRUD genéricos scoped a un cliente.
export async function fetchRows(table, clientId, { order = 'created_at', asc = false, limit = 500 } = {}) {
  let q = supabase.from(table).select('*').eq('client_id', clientId).order(order, { ascending: asc }).limit(limit)
  const { data, error } = await q
  if (error) { console.warn(`[helm] fetch ${table}`, error.message); return [] }
  return data || []
}

// Trae TODAS las filas del cliente, paginando en bloques. `fetchRows` corta a
// 500 (y PostgREST puede topar por petición), así que un perfil con muchos
// contactos perdía sus leads más viejos en el CRM: el tablero cargaba solo los
// 500 más recientes y las columnas trabajadas (interesado, contactado…) salían
// vacías aunque los datos siguieran en la base. Esto los trae todos.
export async function fetchAllRows(table, clientId, { order = 'created_at', asc = false, page = 1000 } = {}) {
  const out = []
  for (let from = 0; ; from += page) {
    const { data, error } = await supabase.from(table).select('*')
      .eq('client_id', clientId).order(order, { ascending: asc }).range(from, from + page - 1)
    if (error) { console.warn(`[helm] fetchAll ${table}`, error.message); break }
    if (!data || !data.length) break
    out.push(...data)
    if (data.length < page) break
  }
  return out
}

// Igual que fetchRows pero devolviendo el error en vez de tragárselo. Lo usan
// las secciones cuyas tablas llegan en una migración aparte (Servicios,
// Equipo): si la migración no está aplicada, la vista lo dice en vez de
// quedarse vacía sin explicar por qué.
export async function fetchRowsOrError(table, clientId, { order = 'created_at', asc = false, limit = 500 } = {}) {
  const { data, error } = await supabase
    .from(table).select('*').eq('client_id', clientId).order(order, { ascending: asc }).limit(limit)
  if (error) {
    console.warn(`[helm] fetch ${table}`, error.message)
    // 42P01 = la tabla no existe todavía.
    const missing = error.code === '42P01' || /does not exist|schema cache/i.test(error.message || '')
    return { rows: [], error: missing ? MISSING_TABLE : error.message }
  }
  return { rows: data || [], error: null }
}

export const MISSING_TABLE = 'MISSING_TABLE'

export async function insertRow(table, row) {
  const { data, error } = await supabase.from(table).insert(row).select().single()
  if (error) { console.warn(`[helm] insert ${table}`, error.message); throw error }
  return data
}

export async function updateRow(table, id, patch) {
  const { data, error } = await supabase.from(table).update(patch).eq('id', id).select().single()
  if (error) { console.warn(`[helm] update ${table}`, error.message); throw error }
  return data
}

export async function deleteRow(table, id) {
  const { error } = await supabase.from(table).delete().eq('id', id)
  if (error) { console.warn(`[helm] delete ${table}`, error.message); throw error }
}

// ── Ventas canceladas ──────────────────────────────────────────────────────
// Borrar una venta de verdad es una mala idea: se pierde el histórico y, si
// vino de Stripe, la siguiente importación la vuelve a crear. En su lugar se
// marca como cancelada y deja de contar en Informe, Finanzas y en los totales
// de Ventas, pero sigue consultable en su propio apartado.
//
// Se usa la columna `status`, que ya existía, para no depender de ninguna
// migración: los valores vivos son 'won' (alta manual) y 'Completada' (Stripe).
export const SALE_CANCELLED = 'cancelada'
export const isSaleCancelled = (row) =>
  String(row?.status || '').toLowerCase().trim() === SALE_CANCELLED
export const activeSales = (rows) => (rows || []).filter(r => !isSaleCancelled(r))

export const cancelSale = (id) => updateRow('sales', id, { status: SALE_CANCELLED })
export const restoreSale = (id) => updateRow('sales', id, { status: 'won' })

// Cuotas que quedan por cobrar de un pago fraccionado. null si es pago único.
// Lo usan Ventas (columna "Cobro") e Informe (KPI de cobro pendiente).
export const cuotasPendientes = (v) => {
  const total = Number(v?.installments_total) || 0
  if (!total) return null
  return Math.max(0, total - (Number(v.installments_paid) || 0))
}

// ── Archivos ───────────────────────────────────────────────────────────────
// Un único bucket público ('helm') para adjuntos de contenido, documentos de la
// biblioteca y contratos. Las rutas van namespaced por perfil, así todo lo de
// un cliente cuelga del mismo prefijo.

export const MAX_UPLOAD_MB = 25

// Nombre de archivo seguro: sin acentos, espacios ni caracteres raros, y con
// un sufijo aleatorio para que dos "guion.pdf" no se pisen.
function safeName(name) {
  const clean = String(name || 'archivo')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(-80)
  return `${Math.random().toString(36).slice(2, 8)}-${clean || 'archivo'}`
}

export async function uploadFile(clientId, folder, file) {
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
    throw new Error(`El archivo pesa más de ${MAX_UPLOAD_MB} MB`)
  }
  const path = `${clientId}/${folder}/${safeName(file.name)}`
  // La misma lista que mira la pasarela (api/_lib/almacen.js), y sobre el
  // mismo nombre que verá ella: lo que no va a entrar se avisa aquí, antes de
  // mandar sus megas para nada.
  if (!tipoDeArchivo(path)) throw new Error(NO_ADMITIDO)
  const { error } = await supabase.storage.from('helm').upload(path, file, {
    cacheControl: '3600', upsert: false, contentType: file.type || undefined,
  })
  if (error) {
    console.warn('[helm] upload', error.message)
    // Sin bucket, el mensaje de Supabase ("Bucket not found") no le dice nada a
    // quien está usando la app: se traduce a lo que hay que hacer.
    if (/bucket/i.test(error.message)) {
      throw new Error('Falta el almacén de archivos. Aplica migrations/helm_operativa.sql en Supabase.')
    }
    throw error
  }
  const { data } = supabase.storage.from('helm').getPublicUrl(path)
  return { name: file.name, url: data.publicUrl, path, type: file.type || '', size: file.size }
}

// URL pública a partir de la ruta en el bucket.
//
// Hace falta porque no todo lo que hay en el almacén lo sube el navegador: el
// chat y el onboarding escriben archivos desde el servidor, y allí Supabase se
// llama a sí mismo por su dirección interna (127.0.0.1). Esa URL guardada no
// abre desde fuera. Con la ruta, que sí es estable, el enlace se reconstruye
// aquí para el origen desde el que se esté mirando el panel.
export function publicUrl(path) {
  if (!path) return ''
  return supabase.storage.from('helm').getPublicUrl(path).data.publicUrl
}

export async function deleteFile(path) {
  if (!path) return
  const { error } = await supabase.storage.from('helm').remove([path])
  if (error) console.warn('[helm] deleteFile', error.message)
}

// ── Marca blanca ───────────────────────────────────────────────────────────
// Cada perfil pone su logo, su nombre y su subtítulo, y el panel entero se ve
// como software suyo. Los valores viven en la fila de `clients`; si faltan, se
// cae al nombre del perfil y a la marca HELM.

export const DEFAULT_SUBTITLE = 'OPERATING LAYER'
export const MAX_LOGO_MB = 2

export const brandOf = (client) => ({
  name: (client?.brand_name || client?.name || productoActual().nombre).trim(),
  subtitle: (client?.brand_subtitle ?? DEFAULT_SUBTITLE),
  logo: client?.logo_url || '',
  // Vacío = este perfil no ha elegido color y se queda con el acento del tema.
  // Ver acentoDe() en theme.js: de aquí sale el color de TODO su panel.
  color: (client?.primary_color || '').trim(),
})

// Sube el logo al bucket público. Se usa desde Ajustes (con perfil ya creado)
// y desde el registro público, donde todavía no hay id: en ese caso cuelga de
// `registro/` y se queda ahí, que es una carpeta y no un problema.
//
// SVG no: es XML, puede llevar script y el bucket se sirve desde nuestro
// dominio. La pasarela (api/_lib/almacen.js) tampoco lo deja subir.
export async function uploadLogo(file, clientId) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type || '')) throw new Error('El logo tiene que ser PNG, JPG o WebP (SVG no)')
  if (file.size > MAX_LOGO_MB * 1024 * 1024) throw new Error(`El logo pesa más de ${MAX_LOGO_MB} MB`)
  const { url } = await uploadFile(clientId || 'registro', 'marca', file)
  return url
}

// Guarda la marca del perfil. Devuelve la fila para refrescar la cabecera sin
// recargar la página.
export async function saveBrand(clientId, { brand_name, brand_subtitle, logo_url, primary_color }) {
  const { data, error } = await supabase.from('clients')
    .update({
      brand_name: brand_name?.trim() || null,
      brand_subtitle: brand_subtitle?.trim() || null,
      logo_url: logo_url || null,
      // Null y no cadena vacía: es lo que lee `brandOf` como "sin color propio",
      // y así vaciar el campo devuelve el perfil al acento del tema.
      primary_color: primary_color?.trim() || null,
    })
    .eq('id', clientId)
    .select('id, slug, name, client_type, primary_color, logo_url, brand_name, brand_subtitle')
    .single()
  if (error) {
    console.warn('[helm] saveBrand', error.message)
    // 42703 = la columna no existe: falta aplicar migrations/helm_marca.sql.
    if (error.code === '42703' || /column .* does not exist|schema cache/i.test(error.message)) {
      throw new Error('Falta aplicar migrations/helm_marca.sql en Supabase.')
    }
    throw error
  }
  return data
}

// ── Exportar a CSV ─────────────────────────────────────────────────────────
// `;` como separador y BOM al principio: es lo que Excel en español espera
// para no descuadrar columnas ni mostrar acentos rotos.
export function exportCSV(filename, columns, rows) {
  const esc = (v) => {
    const s = String(v ?? '')
    return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
  }
  const head = columns.map(c => esc(c.label)).join(';')
  const body = rows.map(r => columns.map(c => esc(typeof c.value === 'function' ? c.value(r) : r[c.value])).join(';')).join('\n')
  const blob = new Blob(['﻿' + head + '\n' + body], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = filename
  document.body.appendChild(a); a.click(); document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export const humanSize = (bytes) => {
  const n = Number(bytes) || 0
  if (n < 1024) return n + ' B'
  if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB'
  return (n / 1024 / 1024).toFixed(1) + ' MB'
}

// ── Endpoints del servidor ─────────────────────────────────────────────────
// Lo que no puede ir directo a Supabase desde el navegador: el chat (habla con
// el modelo local del servidor) y Stripe (la clave secreta nunca sale del
// backend). Ambos exigen el JWT de superadmin que guardó el login.
async function apiFetch(path, { method = 'GET', body } = {}) {
  const token = localStorage.getItem('bw_admin_jwt')
  const r = await fetch(path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const data = await r.json().catch(() => ({}))
  // Sesión sin JWT válido (o caducado): no tiene arreglo desde aquí, hay que
  // volver a entrar. Pero un 401 también puede ser de Instagram, Google o Meta
  // Ads con el permiso caducado: entonces la sesión sigue y la vista enseña el
  // mensaje (ver ./sesion.js).
  if (r.status === 401 && await tras401(token)) {
    throw new Error('Tu sesión ha caducado. Vuelve a iniciar sesión.')
  }
  // Sin créditos: el panel abre la recarga esté donde esté (AvisoSinSaldo, en
  // Creditos.jsx). El error sigue su camino para que la vista lo pinte también.
  if (r.status === 402 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('helm:sin-saldo', { detail: data?.error || null }))
  }
  if (!r.ok) {
    // Dejamos el código de estado (y el `codigo` que mande el servidor) en el
    // error para que la vista decida el mensaje sin adivinar por el texto.
    const err = new Error(data?.error || `Error ${r.status}`)
    err.status = r.status
    if (data?.codigo) err.codigo = data.codigo
    // El resto de la respuesta, por si trae cifras (Email marketing: el número
    // nuevo de personas cuando la audiencia cambia antes de lanzar).
    err.datos = data
    throw err
  }
  return data
}

// Panel de usuarios (superadmin) + marca de guía vista (usuario).
export const usersApi = {
  list: () => apiFetch('/api/users?action=list'),
  setActive: (type, id, active) => apiFetch('/api/users?action=set-active', { method: 'POST', body: { type, id, active } }),
  guideDone: () => apiFetch('/api/users?action=guide-done', { method: 'POST' }),
  changePassword: (password) => apiFetch('/api/users?action=change-password', { method: 'POST', body: { password } }),
}

export const chatApi = {
  history: (clientId) => apiFetch(`/api/chat?action=history&clientId=${clientId}`),
  knowledge: (clientId) => apiFetch(`/api/chat?action=knowledge&clientId=${clientId}`),
  send: (clientId, message) => apiFetch('/api/chat?action=send', { method: 'POST', body: { clientId, message } }),
  clearHistory: (clientId) => apiFetch(`/api/chat?action=history&clientId=${clientId}`, { method: 'DELETE' }),
  forget: (clientId, id) => apiFetch(`/api/chat?action=knowledge&id=${id}&clientId=${clientId}`, { method: 'DELETE' }),
  // Con perfil: dice qué modelo atiende a ESE perfil (Claude o el local).
  health: (clientId) => apiFetch(`/api/chat?action=health${clientId ? `&clientId=${clientId}` : ''}`),
}

// IA por perfil. Cada cliente elige si su IA corre en el modelo local del
// servidor o en Claude con su propia clave de Anthropic y su propio modelo.
// La clave se manda una vez y no vuelve: `status` solo devuelve los 4 últimos.
export const MODELO_CLAUDE_DEFECTO = 'claude-opus-5'

export const iaApi = {
  status: (clientId) => apiFetch(`/api/ia?action=status&clientId=${clientId}`),
  link: (clientId, apiKey, model) => apiFetch('/api/ia?action=link', { method: 'POST', body: { clientId, apiKey, model } }),
  modelo: (clientId, model) => apiFetch('/api/ia?action=modelo', { method: 'POST', body: { clientId, model } }),
  unlink: (clientId) => apiFetch(`/api/ia?action=unlink&clientId=${clientId}`, { method: 'DELETE' }),
  // `forzar` repite la prueba aunque haya una de hace menos de 10 minutos.
  test: (clientId, forzar = false) => apiFetch(`/api/ia?action=test&clientId=${clientId}${forzar ? '&forzar=1' : ''}`),
}

// Accesos al panel para la gente del equipo. Pasa por el servidor porque la
// contraseña hay que hashearla allí, no en el navegador.
export const equipoApi = {
  grant: (clientId, personId, { email, password, level }) =>
    apiFetch('/api/equipo?action=grant', { method: 'POST', body: { clientId, personId, email, password, level } }),
  revoke: (clientId, personId) =>
    apiFetch('/api/equipo?action=revoke', { method: 'POST', body: { clientId, personId } }),
  // Vincular una cuenta que YA existe (de otro perfil) para que esta persona
  // entre también a este perfil con una sola cuenta. No toca su contraseña.
  vincular: (clientId, personId, email) =>
    apiFetch('/api/equipo?action=vincular', { method: 'POST', body: { clientId, personId, email } }),
  desvincular: (clientId, personId) =>
    apiFetch('/api/equipo?action=desvincular', { method: 'POST', body: { clientId, personId } }),
  // Cuentas que ya existen en la agencia y no están en este perfil, y añadir una.
  disponibles: (clientId) =>
    apiFetch(`/api/equipo?action=disponibles&clientId=${encodeURIComponent(clientId)}`),
  agregarExistente: (clientId, { loginId, role, name }) =>
    apiFetch('/api/equipo?action=agregar-existente', { method: 'POST', body: { clientId, loginId, role, name } }),
}

// Administración comercial: la actividad del CRM de cada comercial. Solo para
// quien manda en el perfil (api/comercial.js lo exige con mandaEnPerfil).
export const comercialApi = {
  actividad: (clientId, { desde, hasta } = {}) => apiFetch(`/api/comercial?clientId=${encodeURIComponent(clientId)}`
    + (desde ? `&desde=${desde}` : '') + (hasta ? `&hasta=${hasta}` : '')),
}

// Perfiles de una cuenta de equipo con acceso a varios: la lista (para el
// selector) y el cambio de perfil activo (reemite el token con el nuevo).
export const perfilApi = {
  mios: () => apiFetch('/api/admin?action=mis-perfiles'),
  cambiar: (clientId) => apiFetch('/api/admin?action=cambiar-perfil', { method: 'POST', body: { clientId } }),
}

// Niveles de acceso al panel. Es distinto del ROL de la persona (closer,
// setter, CSM): el rol dice lo que hace, el nivel cuánto puede tocar.
export const NIVELES_ACCESO = [
  { key: 'propietario', label: 'Propietario', desc: 'Manda sobre todo el perfil. No le afectan los permisos por rol.' },
  { key: 'admin', label: 'Administrador', desc: 'Puede editarlo todo salvo la configuración de accesos.' },
  { key: 'miembro', label: 'Miembro', desc: 'Solo edita lo que permita la matriz de permisos de su rol.' },
]

// WooCommerce por perfil. Mismo contrato que stripeApi: las claves se quedan
// en el servidor y solo vuelven enmascaradas.
export const wooApi = {
  status: (clientId) => apiFetch(`/api/woo?action=status&clientId=${clientId}`),
  link: (clientId, body) => apiFetch('/api/woo?action=link', { method: 'POST', body: { clientId, ...body } }),
  unlink: (clientId) => apiFetch(`/api/woo?action=unlink&clientId=${clientId}`, { method: 'DELETE' }),
  sync: (clientId, days = 60) =>
    apiFetch('/api/woo?action=sync', { method: 'POST', body: { clientId, days } }),
}

// Stripe por perfil. La clave nunca vuelve al navegador: el backend la
// devuelve enmascarada.
export const stripeApi = {
  status: (clientId) => apiFetch(`/api/stripe?action=status&clientId=${clientId}`),
  link: (clientId, apiKey, webhookSecret) =>
    apiFetch('/api/stripe?action=link', { method: 'POST', body: { clientId, apiKey, webhookSecret } }),
  unlink: (clientId) => apiFetch(`/api/stripe?action=unlink&clientId=${clientId}`, { method: 'DELETE' }),
  sync: (clientId, days = 30) =>
    apiFetch('/api/stripe?action=sync', { method: 'POST', body: { clientId, days } }),
}

// Ads (anuncios) por perfil, con test de 5 días por conversiones UTM. Viven en
// la sección Roadmap, junto al contenido orgánico.
export const adsApi = {
  list: (clientId) => apiFetch(`/api/ads?action=list&clientId=${clientId}`),
  create: (clientId, ad) => apiFetch('/api/ads?action=create', { method: 'POST', body: { clientId, ...ad } }),
  publicar: (clientId, id) => apiFetch('/api/ads?action=publicar', { method: 'POST', body: { clientId, id } }),
  estado: (clientId, id, estado) => apiFetch('/api/ads?action=estado', { method: 'POST', body: { clientId, id, estado } }),
  gasto: (clientId, id, gasto) => apiFetch('/api/ads?action=gasto', { method: 'POST', body: { clientId, id, gasto } }),
  borrar: (clientId, id) => apiFetch(`/api/ads?action=borrar&clientId=${clientId}&id=${id}`, { method: 'DELETE' }),
}

// Reels (api/reels.js): publicar desde HELM, los reels con sus métricas, pasar
// a prueba los que superan la mediana y la cola de prueba y variantes. El vídeo
// se sube con la subida por trozos de Trial reels (trialReelsApi.fuente +
// urlTrozo) y después se manda publicar con su fuenteId.
export const reelsApi = {
  lista: (clientId) => apiFetch(`/api/reels?action=lista&clientId=${clientId}`),
  // Taller: lo que se edita, lo que va a salir, las colas, lo publicado y los
  // avisos del autopublicador del minipc (solo lectura). Los vídeos vienen con
  // su enlace firmado (sirve en <video>/<img> sin cabecera de sesión).
  taller: (clientId) => apiFetch(`/api/reels?action=taller&clientId=${encodeURIComponent(clientId)}`),
  publicar: (clientId, { fuenteId, caption, trial }) =>
    apiFetch('/api/reels?action=publicar', { method: 'POST', body: { clientId, fuenteId, caption, trial } }),
  aPrueba: (clientId, mediaId) => apiFetch('/api/reels?action=a-prueba', { method: 'POST', body: { clientId, mediaId } }),
  config: (clientId, cambios) => apiFetch('/api/reels?action=config', { method: 'POST', body: { clientId, ...cambios } }),
  cancelar: (clientId, id) => apiFetch('/api/reels?action=cancelar', { method: 'POST', body: { clientId, id } }),
  reintentar: (clientId, id) => apiFetch('/api/reels?action=reintentar', { method: 'POST', body: { clientId, id } }),
  descarga: (clientId, mediaId) => apiBlob(`/api/reels?action=descarga&clientId=${clientId}&mediaId=${encodeURIComponent(mediaId)}`),
  // Recursos: el encargo se crea con la lista de archivos y cada archivo va por
  // trozos a urlRecurso (subePorTrozos de ./subida.js).
  recursoCrear: (clientId, { enlace, nota, archivos }) =>
    apiFetch('/api/reels?action=recurso-crear', { method: 'POST', body: { clientId, enlace, nota, archivos } }),
  urlRecurso: (clientId, id, i) => `/api/reels?action=recurso-trozo&clientId=${encodeURIComponent(clientId)}&id=${encodeURIComponent(id)}&i=${i}`,
}

// Estudio de Ads Library (api/ads-library.js): pegas el enlace de un anuncio,
// HELM lo carga y lo estudia. Cada estudio es de un cliente (el perfil abierto).
export const adsLibraryApi = {
  lista: (clientId) => apiFetch(`/api/ads-library?action=lista&clientId=${clientId}`),
  estudiar: (clientId, { url, texto }) => apiFetch('/api/ads-library?action=estudiar', { method: 'POST', body: { clientId, url, texto } }),
  borrar: (clientId, id) => apiFetch('/api/ads-library?action=borrar', { method: 'POST', body: { clientId, id } }),
}

// Contenido: marcar un guion como grabado (solo lo marca: el vídeo ya no se
// busca solo en Drive) y leer en qué fase de Drive está cada guion (Roadmap).
export const contenidoApi = {
  grabar: (clientId, guionId, grabado = true) =>
    apiFetch(`/api/agentes-perfil?action=grabar&clientId=${clientId}`, { method: 'POST', body: { guionId, grabado } }),
  fases: (clientId) => apiFetch(`/api/agentes-perfil?action=fases&clientId=${clientId}`),
}

// Instagram por perfil (sección Contenido). El token vive en el servidor y solo
// vuelve enmascarado; las métricas se leen luego de helm_ig_media, no de Meta.
export const instagramApi = {
  status: (clientId) => apiFetch(`/api/instagram?action=status&clientId=${clientId}`),
  authUrl: (clientId, { publicar = false } = {}) =>
    apiFetch(`/api/instagram?action=auth-url&clientId=${clientId}${publicar ? '&publicar=1' : ''}`),
  link: (clientId, token) =>
    apiFetch('/api/instagram?action=link', { method: 'POST', body: { clientId, token } }),
  unlink: (clientId) => apiFetch(`/api/instagram?action=unlink&clientId=${clientId}`, { method: 'DELETE' }),
  sync: (clientId, limite = 60) =>
    apiFetch('/api/instagram?action=sync', { method: 'POST', body: { clientId, limite } }),
  // Repasar TODAS las publicaciones guardadas: lo hace el worker por detrás
  // (son minutos); aquí solo se encarga. → { encolada, piezas }
  syncTodo: (clientId) =>
    apiFetch('/api/instagram?action=sync', { method: 'POST', body: { clientId, completa: true } }),
  informe: (clientId, dias) =>
    apiFetch(`/api/instagram?action=informe&clientId=${clientId}${dias ? `&dias=${dias}` : ''}`),
}

// Redes (api/redes.js): conectar X, YouTube, TikTok y LinkedIn y publicar en
// ellas los reels de la cola.
export const redesApi = {
  status: (clientId) => apiFetch(`/api/redes?action=status&clientId=${clientId}`),
  authUrl: (clientId, red) => apiFetch(`/api/redes?action=auth-url&clientId=${clientId}&red=${red}`),
  unlink: (clientId, red) => apiFetch(`/api/redes?action=unlink&clientId=${clientId}&red=${red}`, { method: 'DELETE' }),
  config: (clientId, red, cambios) => apiFetch('/api/redes?action=config', { method: 'POST', body: { clientId, red, ...cambios } }),
  tiktokCreator: (clientId) => apiFetch(`/api/redes?action=tiktok-creator&clientId=${clientId}`),
  reels: (clientId) => apiFetch(`/api/redes?action=reels&clientId=${clientId}`),
  publicaciones: (clientId) => apiFetch(`/api/redes?action=publicaciones&clientId=${clientId}`),
  preparar: (clientId, redes, items) => apiFetch('/api/redes?action=preparar', { method: 'POST', body: { clientId, redes, items } }),
  aprobar: (clientId, items) => apiFetch('/api/redes?action=aprobar', { method: 'POST', body: { clientId, items } }),
  cancelar: (clientId, id) => apiFetch('/api/redes?action=cancelar', { method: 'POST', body: { clientId, id } }),
  reintentar: (clientId, id) => apiFetch('/api/redes?action=reintentar', { method: 'POST', body: { clientId, id } }),
}

// Estudio de contenido (api/estudio-contenido.js): el estudio de verdad del
// Informe —diagnóstico, objetivos por etapas, plan, avatar de contenido y lo
// aprendido de una semana a otra—. El cálculo de los datos y el trabajo de la
// IA corren en el servidor; desde aquí solo se pide el último (con su historial
// y la base del algoritmo), se encola uno nuevo y se abre uno viejo. `ahora`
// puede devolver 402 (sin saldo, lo coge también el aviso global), 429 (más de
// 3 al día), 409 (ya hay uno en curso) o 400 (sin Instagram): apiFetch deja el
// status y el `codigo` del servidor en el error, y la vista decide el mensaje
// por ellos (nunca por el texto).
export const estudioContenidoApi = {
  de: (clientId) => apiFetch(`/api/estudio-contenido?clientId=${clientId}`),
  ahora: (clientId) => apiFetch(`/api/estudio-contenido?action=ahora&clientId=${clientId}`, { method: 'POST' }),
  ver: (clientId, id) =>
    apiFetch(`/api/estudio-contenido?action=ver&clientId=${clientId}&id=${encodeURIComponent(id)}`),
}

// El Media buyer (api/meta-ads.js): la conexión con Meta, las cuentas que
// lleva, sus topes (solo quien administra la agencia), el parte, parar y el registro.
const qMeta = (clientId) => `clientId=${encodeURIComponent(clientId)}`
export const metaAdsApi = {
  estado: (clientId) => apiFetch(`/api/meta-ads?action=estado&${qMeta(clientId)}`),
  disponibles: (clientId) => apiFetch(`/api/meta-ads?action=disponibles&${qMeta(clientId)}`),
  parte: (clientId) => apiFetch(`/api/meta-ads?action=parte&${qMeta(clientId)}`),
  registro: (clientId) => apiFetch(`/api/meta-ads?action=registro&limite=30&${qMeta(clientId)}`),
  conectar: (clientId, token) => apiFetch(`/api/meta-ads?action=conectar&${qMeta(clientId)}`, { method: 'POST', body: { token } }),
  desconectar: (clientId) => apiFetch(`/api/meta-ads?action=desconectar&${qMeta(clientId)}`, { method: 'POST', body: {} }),
  cuentas: (clientId, cuentas) => apiFetch(`/api/meta-ads?action=cuentas&${qMeta(clientId)}`, { method: 'POST', body: { cuentas } }),
  topes: (clientId, topes) => apiFetch(`/api/meta-ads?action=topes&${qMeta(clientId)}`, { method: 'POST', body: topes }),
  parar: (clientId, cuenta) => apiFetch(`/api/meta-ads?action=parar&${qMeta(clientId)}`, { method: 'POST', body: cuenta ? { cuenta } : {} }),
  reanudar: (clientId, cuenta) => apiFetch(`/api/meta-ads?action=reanudar&${qMeta(clientId)}`, { method: 'POST', body: { cuenta } }),
}

// Email marketing (api/email-marketing.js): campañas al CRM por la cuenta de
// Resend del perfil. La clave se manda una vez y no vuelve: `estado` solo trae
// los cuatro últimos. Cambiar o lanzar algo, solo quien manda en el perfil.
const qEmail = (clientId, extra = '') => `/api/email-marketing?clientId=${encodeURIComponent(clientId)}${extra}`
export const emailMarketingApi = {
  estado: (clientId) => apiFetch(qEmail(clientId, '&action=estado')),
  ajustes: (clientId, datos) => apiFetch(qEmail(clientId, '&action=ajustes'), { method: 'POST', body: datos }),
  quitarClave: (clientId) => apiFetch(qEmail(clientId, '&action=clave'), { method: 'DELETE' }),
  audiencia: (clientId, audiencia) => apiFetch(qEmail(clientId, '&action=audiencia'), { method: 'POST', body: audiencia }),
  campanas: (clientId) => apiFetch(qEmail(clientId, '&action=campanas')),
  campana: (clientId, id) => apiFetch(qEmail(clientId, `&action=campana&id=${encodeURIComponent(id)}`)),
  guardar: (clientId, campana) => apiFetch(qEmail(clientId, '&action=guardar'), { method: 'POST', body: campana }),
  duplicar: (clientId, id) => apiFetch(qEmail(clientId, '&action=duplicar'), { method: 'POST', body: { id } }),
  borrar: (clientId, id) => apiFetch(qEmail(clientId, `&action=campana&id=${encodeURIComponent(id)}`), { method: 'DELETE' }),
  prueba: (clientId, id) => apiFetch(qEmail(clientId, '&action=prueba'), { method: 'POST', body: { id } }),
  lanzar: (clientId, id, confirmar) => apiFetch(qEmail(clientId, '&action=lanzar'), { method: 'POST', body: { id, confirmar } }),
  pausar: (clientId, id) => apiFetch(qEmail(clientId, '&action=pausar'), { method: 'POST', body: { id } }),
  reanudar: (clientId, id) => apiFetch(qEmail(clientId, '&action=reanudar'), { method: 'POST', body: { id } }),
  bajas: (clientId) => apiFetch(qEmail(clientId, '&action=bajas')),
  apuntarBaja: (clientId, email, nota) => apiFetch(qEmail(clientId, '&action=baja'), { method: 'POST', body: { email, nota } }),
  quitarBaja: (clientId, email, nota) => apiFetch(qEmail(clientId, '&action=quitar-baja'), { method: 'POST', body: { email, nota, pedido: true } }),
}

// La bandeja de los agentes de departamento (api/propuestas.js): lo que
// proponen y espera tu aprobación, sus ajustes y lanzarlos a mano.
export const propuestasApi = {
  lista: (clientId) => apiFetch(`/api/propuestas?action=lista&clientId=${encodeURIComponent(clientId)}`),
  decidir: (clientId, id, aprobar) => apiFetch(`/api/propuestas?action=decidir&clientId=${encodeURIComponent(clientId)}`, { method: 'POST', body: { id, aprobar: aprobar === true } }),
  ajustes: (clientId) => apiFetch(`/api/propuestas?action=ajustes&clientId=${encodeURIComponent(clientId)}`),
  ajuste: (clientId, agente, cambios) => apiFetch(`/api/propuestas?action=ajuste&clientId=${encodeURIComponent(clientId)}`, { method: 'POST', body: { ...cambios, agente } }),
  correr: (clientId, agentes) => apiFetch(`/api/propuestas?action=correr&clientId=${encodeURIComponent(clientId)}`, { method: 'POST', body: agentes ? { agentes } : {} }),
}

// Google (Calendar + Drive) por perfil. El refresh token se queda en el
// servidor; aquí solo se pide la URL de autorización y se disparan las
// sincronizaciones.
// El enlace personal donde un cliente de una asesoría sube su documentación.
// Se pide al vuelo y no se guarda: un token guardado es un token que hay que
// rotar el día que alguien lo filtra.
export const docsApi = {
  enlace: (clientId, contactId) =>
    apiFetch(`/api/documentos?action=enlace&clientId=${clientId}&contactId=${contactId}`),
}

// Captura inteligente de facturas de compra: Tesseract + el modelo local
// sugieren los campos, nunca los guardan solos (ver api/gastos.js).
export const gastosApi = {
  ocr: (clientId, ruta) => apiFetch('/api/gastos?action=ocr', { method: 'POST', body: { clientId, ruta } }),
}

// Calendly por perfil. El token nunca vuelve al navegador: el backend lo
// valida y guarda; aquí solo se ve si está enlazado y el enlace público.
export const calendlyApi = {
  status: (clientId) => apiFetch(`/api/calendly?action=status&clientId=${clientId}`),
  link: (clientId, token) => apiFetch('/api/calendly?action=link', { method: 'POST', body: { clientId, token } }),
  unlink: (clientId) => apiFetch(`/api/calendly?action=unlink&clientId=${clientId}`, { method: 'DELETE' }),
  eventos: (clientId) => apiFetch(`/api/calendly?action=eventos&clientId=${clientId}`),
}

// Fathom por perfil (Llamadas → Estudio de llamadas): una cuenta por usuario de
// Fathom, cada una con su webhook. La clave nunca vuelve al navegador (solo
// last4). Las transcripciones y su análisis van por api/fathom.js, no por la
// pasarela: la tabla no está en PANEL.
export const fathomApi = {
  status: (clientId) => apiFetch(`/api/fathom?action=status&clientId=${clientId}`),
  link: (clientId, apiKey, etiqueta) => apiFetch('/api/fathom?action=link', { method: 'POST', body: { clientId, apiKey, etiqueta } }),
  unlink: (clientId, cuenta) => apiFetch(`/api/fathom?action=unlink&clientId=${clientId}&cuenta=${cuenta}`, { method: 'DELETE' }),
  // extra: { cuenta } para una sola cuenta, { cursores } para seguir una importación cortada.
  importar: (clientId, dias = 30, extra = {}) => apiFetch('/api/fathom?action=importar', { method: 'POST', body: { clientId, dias, ...extra } }),
  lista: (clientId, tipo) => apiFetch(`/api/fathom?action=lista&clientId=${clientId}${tipo ? `&tipo=${tipo}` : ''}`),
  detalle: (clientId, id) => apiFetch(`/api/fathom?action=detalle&clientId=${clientId}&id=${id}`),
  tipo: (clientId, id, tipo) => apiFetch('/api/fathom?action=tipo', { method: 'POST', body: { clientId, id, tipo } }),
  analizar: (clientId, id) => apiFetch('/api/fathom?action=analizar', { method: 'POST', body: id ? { clientId, id } : { clientId } }),
  estudio: (clientId) => apiFetch(`/api/fathom?action=estudio&clientId=${clientId}`),
}

// Telegram por perfil: hablar con la IA del perfil desde el móvil. El token
// del bot nunca vuelve al navegador (solo @usuario y los cuatro últimos
// caracteres); los chats autorizados y el código de /vincular sí, que es lo
// que la tarjeta de Ajustes enseña.
export const telegramApi = {
  status: (clientId) => apiFetch(`/api/telegram?action=status&clientId=${clientId}`),
  link: (clientId, token) => apiFetch('/api/telegram?action=link', { method: 'POST', body: { clientId, token } }),
  unlink: (clientId) => apiFetch(`/api/telegram?action=unlink&clientId=${clientId}`, { method: 'DELETE' }),
  codigo: (clientId) => apiFetch('/api/telegram?action=codigo', { method: 'POST', body: { clientId } }),
  quitarChat: (clientId, chatId) => apiFetch(`/api/telegram?action=chat&clientId=${clientId}&chatId=${encodeURIComponent(chatId)}`, { method: 'DELETE' }),
}

// Avisos de leads por WhatsApp (solo Silvestre AI, api/whatsapp-avisos.js): el
// QR para vincular el WhatsApp de la agencia, el grupo al que van los avisos y
// qué perfiles avisan. El secreto del servicio y las credenciales de WhatsApp
// se quedan en el servidor.
export const whatsappAvisosApi = {
  estado: (clientId) => apiFetch(`/api/whatsapp-avisos?action=estado&clientId=${clientId}`),
  grupos: (clientId) => apiFetch(`/api/whatsapp-avisos?action=grupos&clientId=${clientId}`),
  guardar: (clientId, datos) => apiFetch('/api/whatsapp-avisos?action=guardar', { method: 'POST', body: { clientId, ...datos } }),
  prueba: (clientId, grupo) => apiFetch('/api/whatsapp-avisos?action=prueba', { method: 'POST', body: { clientId, grupo } }),
  desconectar: (clientId) => apiFetch('/api/whatsapp-avisos?action=desconectar', { method: 'POST', body: { clientId } }),
}

// Scraper: leads de cinco fuentes al pipeline. Todo pasa por el servidor —las
// claves de API no pueden acabar en el navegador y la importación deduplica
// contra el CRM antes de escribir. `fuente` es la única diferencia entre una
// búsqueda de Google Maps, una del BORME y una lista pegada a mano.
export const prospeccionApi = {
  status: (clientId) => apiFetch(`/api/prospeccion?action=status&clientId=${clientId}`),
  guardarClave: (clientId, apiKey, fuente = 'maps') => apiFetch('/api/prospeccion?action=clave', { method: 'POST', body: { clientId, apiKey, fuente } }),
  borrarClave: (clientId, fuente = 'maps') => apiFetch(`/api/prospeccion?action=clave&clientId=${clientId}&fuente=${fuente}`, { method: 'DELETE' }),
  buscar: (clientId, body) => apiFetch('/api/prospeccion?action=buscar', { method: 'POST', body: { clientId, ...body } }),
  lista: (clientId, estado = 'nuevo', fuente = 'todas') => apiFetch(`/api/prospeccion?action=lista&clientId=${clientId}&estado=${estado}&fuente=${fuente}`),
  busquedas: (clientId, fuente = 'todas') => apiFetch(`/api/prospeccion?action=busquedas&clientId=${clientId}&fuente=${fuente}`),
  importar: (clientId, body) => apiFetch('/api/prospeccion?action=importar', { method: 'POST', body: { clientId, ...body } }),
  descartar: (clientId, ids) => apiFetch('/api/prospeccion?action=descartar', { method: 'POST', body: { clientId, ids } }),
  // Segunda pasada sobre la web de cada negocio. En tandas: son webs de
  // terceros y se leen de una en una.
  enriquecer: (clientId, ids) => apiFetch('/api/prospeccion?action=enriquecer', { method: 'POST', body: { clientId, ids } }),
}

export const googleApi = {
  status: (clientId) => apiFetch(`/api/google?action=status&clientId=${clientId}`),
  authUrl: (clientId) => apiFetch(`/api/google?action=auth-url&clientId=${clientId}`),
  unlink: (clientId) => apiFetch(`/api/google?action=unlink&clientId=${clientId}`, { method: 'DELETE' }),
  config: (clientId, body) => apiFetch('/api/google?action=config', { method: 'POST', body: { clientId, ...body } }),
  calendars: (clientId) => apiFetch(`/api/google?action=calendars&clientId=${clientId}`),
  syncCalls: (clientId, body = {}) =>
    apiFetch('/api/google?action=sync-calls', { method: 'POST', body: { clientId, ...body } }),
  drive: (clientId, { q, folderId, pageToken } = {}) => apiFetch(
    `/api/google?action=drive&clientId=${clientId}`
    + (q ? `&q=${encodeURIComponent(q)}` : '')
    + (folderId ? `&folderId=${encodeURIComponent(folderId)}` : '')
    + (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''),
  ),
  driveImport: (clientId, fileId, contactId) =>
    apiFetch('/api/google?action=drive-import', { method: 'POST', body: { clientId, fileId, contactId } }),
}

// ── Onboarding ─────────────────────────────────────────────────────────────
// Las respuestas viven en helm_onboarding (un documento por perfil y formulario).
// Al completarlo, se regeneran los bloques de helm_knowledge con source
// 'onboarding:<form>' para que el chat los use en su system prompt.

// Documento de onboarding de un perfil (o null si aún no existe).
export async function getOnboarding(clientId, form = 'contenido') {
  const { data, error } = await supabase
    .from('helm_onboarding').select('*')
    .eq('client_id', clientId).eq('form', form).maybeSingle()
  if (error) { console.warn('[helm] getOnboarding', error.message); return null }
  return data || null
}

// Guarda (o crea) el borrador. Upsert por (client_id, form). Con
// conservarEstado no toca el estado: una fila nueva nace en 'draft' (lo pone la
// tabla) y una completada sigue completada. Lo usa el alta, que el cliente
// también guarda desde su enlace sin tocar el estado (api/onboarding.js,
// action=alta): retocarla aquí no puede devolverla a borrador.
export async function saveOnboardingDraft(clientId, answers, form = 'contenido', { conservarEstado = false } = {}) {
  const fila = { client_id: clientId, form, answers, updated_at: new Date().toISOString() }
  if (!conservarEstado) fila.status = 'draft'
  const { data, error } = await supabase.from('helm_onboarding')
    .upsert(fila, { onConflict: 'client_id,form' }).select().single()
  if (error) { console.warn('[helm] saveOnboardingDraft', error.message); throw error }
  return data
}

// Generación y gestión de la Biblia (pasa por el servidor: el modelo local solo
// escucha en el backend). El onboarding se marca completado al generar.
// enlaceAlta firma el enlace público del alta (/alta/<token>, 30 días) para
// mandárselo al cliente: { url, caduca }. La página del enlace no pasa por
// aquí, que no tiene sesión (ver src/pages/AltaHelm.jsx).
export const onboardingApi = {
  biblia: (clientId) => apiFetch(`/api/onboarding?action=biblia&clientId=${clientId}`),
  // `form`: de qué formulario sale el dossier. Solo el de contenido (o sin
  // decir, como antes) lo da por completado el servidor.
  generate: (clientId, kind, dossier, { form } = {}) =>
    apiFetch('/api/onboarding?action=generate', { method: 'POST', body: { clientId, kind, dossier, ...(form ? { form } : {}) } }),
  saveBiblia: (clientId, kind, content) =>
    apiFetch('/api/onboarding?action=save', { method: 'POST', body: { clientId, kind, content } }),
  enlaceAlta: (clientId) => apiFetch('/api/onboarding?action=enlace', { method: 'POST', body: { clientId } }),
  // Lo que la IA propone para una pregunta de tipo 'ia' de Onboarding › Formularios
  // (onboarding/formularios.js), con lo ya contestado. → { texto }
  sugerir: (clientId, form, campo, respuestas) =>
    apiFetch('/api/onboarding?action=sugerir', { method: 'POST', body: { clientId, form, campo, respuestas } }),
}

// Business Scaling (api/scaling.js): la formación de Laurent Behot, clase a
// clase con Laurent A.I. El progreso va en helm_onboarding (form 'scaling').
// subirAudio manda el archivo tal cual (no JSON): solo la plataforma.
export const scalingApi = {
  material: () => apiFetch('/api/scaling?action=material'),
  guardarMaterial: (clase, cambios) => apiFetch('/api/scaling?action=material', { method: 'POST', body: { clase, ...cambios } }),
  subirAudio: async (clase, archivo) => {
    const token = localStorage.getItem('bw_admin_jwt')
    const r = await fetch(`/api/scaling?action=audio&clase=${encodeURIComponent(clase)}&nombre=${encodeURIComponent(archivo.name || '')}`, {
      method: 'POST',
      headers: { 'Content-Type': archivo.type || 'audio/mpeg', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: archivo,
    })
    const data = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(data?.error || `Error ${r.status}`)
    return data
  },
  chat: (clientId, clase, mensajes, alumno, calc) => apiFetch('/api/scaling?action=chat', { method: 'POST', body: { clientId, clase, mensajes, alumno, calc } }),
  entregable: (clientId, clase, mensajes, alumno, calc) => apiFetch('/api/scaling?action=entregable', { method: 'POST', body: { clientId, clase, mensajes, alumno, calc } }),
  guardar: (clientId, clase, titulo, texto) => apiFetch('/api/scaling?action=guardar', { method: 'POST', body: { clientId, clase, titulo, texto } }),
  dudas: (clientId, mensajes, alumno) => apiFetch('/api/scaling?action=dudas', { method: 'POST', body: { clientId, mensajes, alumno } }),
  pedirRevision: (clientId, clase, mensaje) => apiFetch('/api/scaling?action=revision', { method: 'POST', body: { clientId, clase, mensaje } }),
  revisiones: (clientId) => apiFetch(`/api/scaling?action=revisiones&clientId=${clientId}`),
  alumnos: () => apiFetch('/api/scaling?action=alumnos'),
  revisar: (id, estado, comentario) => apiFetch('/api/scaling?action=revisar', { method: 'POST', body: { id, estado, comentario } }),
}

// ── Altas recibidas: el alta pública sin perfil (helmm.app/alta) ───────
// Un negocio que aún no tiene perfil rellena las 40 preguntas en /alta (sin
// sesión: src/pages/AltaHelm.jsx). Le llegan a la agencia de ?a=<slug> —sin
// él, a la de la casa—, que las ve en el tablero de Perfiles y desde ahí le
// crea el perfil con las respuestas ya dentro (api/onboarding.js).
//   lista()           → { altas: [{ id, agencia: { id, nombre, slug }, nombre, email,
//                         telefono, negocio, estado, enviado_at, created_at, client_id, answers }] }
//   convertir(altaId) → { clientId, slug }: crea el perfil (si ya lo tenía, el mismo)
//   descartar(altaId) → deja de salir en la bandeja
export const altasApi = {
  lista: () => apiFetch('/api/onboarding?action=altas'),
  convertir: (altaId) => apiFetch('/api/onboarding?action=alta-convertir', { method: 'POST', body: { altaId } }),
  descartar: (altaId) => apiFetch('/api/onboarding?action=alta-descartar', { method: 'POST', body: { altaId } }),
}

// Accesos con aprobación (AI para todo): las solicitudes pendientes y su visto
// bueno. Solo superadmin (api/accesos.js lo exige). Al aprobar, la persona entra
// en la web con su mismo correo; si hay correo saliente, además se le avisa.
// La parte de las ventas de otros perfiles que se lleva este (api/participaciones.js).
export const participacionesApi = {
  de: (clientId) => apiFetch(`/api/participaciones?clientId=${encodeURIComponent(clientId)}`),
}

export const accesosApi = {
  pendientes: (comunidad = 'aiparatodo') => apiFetch(`/api/accesos?action=pendientes&comunidad=${comunidad}`),
  aprobar: (id, comunidad = 'aiparatodo') => apiFetch(`/api/accesos?action=aprobar&comunidad=${comunidad}`, { method: 'POST', body: { id } }),
  rechazar: (id, comunidad = 'aiparatodo') => apiFetch(`/api/accesos?action=rechazar&comunidad=${comunidad}`, { method: 'POST', body: { id } }),
}

// El enlace público del alta de una agencia. Siempre con su slug: sin él, lo
// que se rellene le llega a la agencia de la casa, no a la que lo mandó.
const ALTA_PUBLICA = 'https://helmm.app/alta'
export const enlaceAltaPublica = (agenciaSlug) =>
  agenciaSlug ? `${ALTA_PUBLICA}?a=${encodeURIComponent(agenciaSlug)}` : ALTA_PUBLICA

// El de la agencia a la que pertenece un perfil (para Onboarding). La
// plataforma puede estar mirando un perfil de otra agencia: por eso se pregunta
// por la del perfil y no por la de quien mira. null si no se sabe: un enlace
// sin slug mandaría el alta a otra agencia.
export async function enlaceAltaPublicaDelPerfil(clientId) {
  const { data, error } = await supabase.from('clients').select('agencia_id').eq('id', clientId).maybeSingle()
  if (error) throw error
  const r = await creditosApi.saldo(data?.agencia_id || undefined)
  return r?.agencia?.slug ? enlaceAltaPublica(r.agencia.slug) : null
}

// Sección Agentes: los creadores de referencia de este perfil (api/agentes-perfil.js).
// Solo lectura; elegirlos y editarlos es del superadmin, con src/agents/api.js.
export const creadoresApi = {
  lista: (clientId) => apiFetch(`/api/agentes-perfil?action=creadores&clientId=${clientId}`),
  ficha: (clientId, slug) =>
    apiFetch(`/api/agentes-perfil?action=ficha&clientId=${clientId}&slug=${encodeURIComponent(slug)}`),
}

// La oficina de un agente: su estado vivo y el chat con él.
export const oficinaApi = {
  estado: (clientId, agente) =>
    apiFetch(`/api/agente-oficina?action=estado&clientId=${clientId}&agente=${encodeURIComponent(agente)}`),
  historial: (clientId, agente) =>
    apiFetch(`/api/agente-oficina?action=historial&clientId=${clientId}&agente=${encodeURIComponent(agente)}`),
  hablar: (clientId, agente, texto, recordar = false) =>
    apiFetch('/api/agente-oficina?action=hablar', { method: 'POST', body: { clientId, agente, texto, recordar } }),
  instruir: (clientId, agente, texto) =>
    apiFetch('/api/agente-oficina?action=instruir', { method: 'POST', body: { clientId, agente, texto } }),
}

// Equipos IA — equipo de Contenido: Agente Persona (base) + Agente 1 (ideas diarias).
export const agentesApi = {
  base: (clientId) => apiFetch(`/api/agentes-contenido?action=base&clientId=${clientId}`),
  generarBase: (clientId) =>
    apiFetch('/api/agentes-contenido?action=generar-base', { method: 'POST', body: { clientId } }),
  saveBase: (clientId, content) =>
    apiFetch('/api/agentes-contenido?action=save-base', { method: 'POST', body: { clientId, content } }),
  ideas: (clientId, fecha) =>
    apiFetch(`/api/agentes-contenido?action=ideas&clientId=${clientId}${fecha ? `&fecha=${fecha}` : ''}`),
  historial: (clientId, limit = 14) =>
    apiFetch(`/api/agentes-contenido?action=historial&clientId=${clientId}&limit=${limit}`),
  investigar: (clientId, fecha) =>
    apiFetch('/api/agentes-contenido?action=investigar', { method: 'POST', body: { clientId, fecha } }),
}

// Actividades de un contacto (timeline del CRM), más recientes primero.
export async function fetchActivities(contactId) {
  const { data, error } = await supabase
    .from('crm_activities').select('*')
    .eq('contact_id', contactId)
    .order('performed_at', { ascending: false })
    .limit(100)
  if (error) { console.warn('[helm] fetchActivities', error.message); return [] }
  return data || []
}

// ── Notificaciones (la campana) ────────────────────────────────────────────
export const notificacionesApi = {
  lista: (clientId) => apiFetch(`/api/notificaciones?action=lista&clientId=${clientId}`),
  leer: (clientId, ids) => apiFetch(`/api/notificaciones?action=leer&clientId=${clientId}`, { method: 'POST', body: { ids } }),
  resumen: () => apiFetch('/api/notificaciones?action=resumen'),
}

// ── Perfiles: desactivar, reactivar y borrar (solo superadmin) ─────────────
export const perfilesApi = {
  inactivos: () => apiFetch('/api/perfiles?action=inactivos'),
  activar: (clientId, activo) => apiFetch('/api/perfiles?action=activar', { method: 'POST', body: { clientId, activo } }),
  borrar: (clientId, confirma) => apiFetch('/api/perfiles?action=borrar', { method: 'POST', body: { clientId, confirma } }),
}

// ── Créditos de la agencia (api/creditos.js) ───────────────────────────────
export const creditosApi = {
  saldo: (agenciaId) => apiFetch(`/api/creditos?action=saldo${agenciaId ? `&agenciaId=${agenciaId}` : ''}`),
  comprar: (pack) => apiFetch('/api/creditos?action=comprar', { method: 'POST', body: { pack } }),
  confirmar: (sessionId) => apiFetch('/api/creditos?action=confirmar', { method: 'POST', body: { sessionId } }),
  bienvenida: () => apiFetch('/api/creditos?action=bienvenida', { method: 'POST', body: {} }),
  agencias: () => apiFetch('/api/creditos?action=agencias'),
  ajuste: (agenciaId, euros, nota) => apiFetch('/api/creditos?action=ajuste', { method: 'POST', body: { agenciaId, euros, nota } }),
  // Lo que cuesta cada trabajo a precio fijo y si este perfil paga:
  // { paga, saldo (€ o null), precios: PRECIOS_FIJOS (€) }. La cuenta del
  // Editor por duración, con precioEditor de ./precios.js.
  precios: (clientId) => apiFetch(`/api/creditos?action=precios&clientId=${encodeURIComponent(clientId)}`),
  // El enlace del conector de Claude de la agencia entera (sin perfil).
  enlaceMcp: () => apiFetch('/api/agents?action=mcp-enlace'),
  nuevoEnlaceMcp: () => apiFetch('/api/agents?action=mcp-enlace', { method: 'POST', body: {} }),
}

// ── El bot de Telegram de la agencia (api/telegram-agencia.js) ─────────────
// Un solo bot para la agencia y todos sus perfiles. Cada superadmin vincula su
// propio Telegram con un código de un solo uso; la plataforma registra el
// webhook. El token del bot no llega nunca al navegador. `vinculo` es el estado
// ligero (si estás vinculado y si tu agencia tiene el bot, sin preguntar a
// Telegram): para el botón del tablero y para esperar al código.
export const telegramAgenciaApi = {
  estado: () => apiFetch('/api/telegram-agencia?action=estado'),
  vinculo: () => apiFetch('/api/telegram-agencia?action=estado&solo=vinculo'),
  codigo: () => apiFetch('/api/telegram-agencia?action=codigo', { method: 'POST', body: {} }),
  desvincular: () => apiFetch('/api/telegram-agencia?action=vinculo', { method: 'DELETE' }),
  registrar: () => apiFetch('/api/telegram-agencia?action=registrar', { method: 'POST', body: {} }),
}

// ── Plataforma: las agencias de HELM (solo superadmins de plataforma) ──────
export const plataformaApi = {
  resumen: () => apiFetch('/api/plataforma?action=resumen'),
  agencia: (id) => apiFetch(`/api/plataforma?action=agencia&id=${encodeURIComponent(id)}`),
  borrar: (id, confirma) => apiFetch('/api/plataforma?action=borrar-agencia', { method: 'POST', body: { id, confirma } }),
}

// ── Mi día: los rituales diarios con la IA ─────────────────────────────────
export const diaApi = {
  resumen: (clientId) => apiFetch(`/api/dia?action=resumen&clientId=${clientId}`),
  hacer: (clientId, body) => apiFetch(`/api/dia?action=hacer&clientId=${clientId}`, { method: 'POST', body }),
  borrar: (clientId, id) => apiFetch(`/api/dia?action=borrar&clientId=${clientId}`, { method: 'POST', body: { id } }),
}

// ── Noticias: las tres del día de IA y ciberseguridad ──────────────────────
export const noticiasApi = {
  lista: (clientId) => apiFetch(`/api/noticias?action=lista&clientId=${clientId}`),
  ahora: (clientId) => apiFetch(`/api/noticias?action=ahora&clientId=${clientId}`, { method: 'POST' }),
}

export const avatarApi = {
  lista: (clientId) => apiFetch(`/api/avatar?action=lista&clientId=${clientId}`),
  ahora: (clientId) => apiFetch(`/api/avatar?action=ahora&clientId=${clientId}`, { method: 'POST' }),
}

export const radarApi = {
  lista: (clientId) => apiFetch(`/api/radar?action=lista&clientId=${clientId}`),
  ahora: (clientId) => apiFetch(`/api/radar?action=ahora&clientId=${clientId}`, { method: 'POST' }),
}

// La Fábrica: los procesos internos que la plataforma lleva sobre cada perfil
// (api/fabrica.js, solo plataforma). Separado del CRM del cliente a propósito.
// El ejército de agentes: estado en vivo de las 15 unidades (api/ejercito.js,
// solo la plataforma).
export const ejercitoApi = {
  estado: () => apiFetch('/api/ejercito'),
}

// Biblioteca: sacar el texto de un PDF subido (api/biblioteca-texto.js).
export const bibliotecaApi = {
  textoPdf: (clientId, url) => apiFetch(`/api/biblioteca-texto?clientId=${clientId}`, { method: 'POST', body: { url } }),
}

export const fabricaApi = {
  lista: (clientId) => apiFetch(`/api/fabrica?action=lista&clientId=${clientId}`),
  crear: (clientId, t) => apiFetch(`/api/fabrica?action=crear&clientId=${clientId}`, { method: 'POST', body: t }),
  mover: (clientId, id, cambios) => apiFetch(`/api/fabrica?action=mover&clientId=${clientId}`, { method: 'POST', body: { id, ...cambios } }),
  anotar: (clientId, id, nota) => apiFetch(`/api/fabrica?action=anotar&clientId=${clientId}`, { method: 'POST', body: { id, nota } }),
  editar: (clientId, id, cambios) => apiFetch(`/api/fabrica?action=editar&clientId=${clientId}`, { method: 'POST', body: { id, ...cambios } }),
  borrar: (clientId, id) => apiFetch(`/api/fabrica?action=borrar&clientId=${clientId}`, { method: 'POST', body: { id } }),
}

// Portadas de reels (api/portadas.js). El vídeo y la portada llegan como
// archivo, no como JSON: van por apiBlob, con la misma sesión que apiFetch.
async function apiBlob(path) {
  const token = localStorage.getItem('bw_admin_jwt')
  const r = await fetch(path, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
  if (!r.ok) {
    const d = await r.json().catch(() => ({}))
    throw new Error(d?.error || `Error ${r.status}`)
  }
  return r.blob()
}

export const portadasApi = {
  marca: (clientId) => apiFetch(`/api/portadas?action=marca&clientId=${clientId}`),
  guardarMarca: (clientId, marca) =>
    apiFetch('/api/portadas?action=marca', { method: 'POST', body: { clientId, marca } }),
  textos: (clientId, mediaId) =>
    apiFetch('/api/portadas?action=textos', { method: 'POST', body: { clientId, mediaId } }),
  video: (clientId, mediaId) => apiBlob(`/api/portadas?action=video&clientId=${clientId}&mediaId=${encodeURIComponent(mediaId)}`),
  imagen: (clientId, mediaId) => apiBlob(`/api/portadas?action=imagen&clientId=${clientId}&mediaId=${encodeURIComponent(mediaId)}`),
  capacidad: (clientId) => apiFetch(`/api/portadas?action=capacidad&clientId=${clientId}`),
  fondoPrompt: (clientId, mediaId, tema) =>
    apiFetch('/api/portadas?action=fondo-prompt', { method: 'POST', body: { clientId, mediaId, tema } }),
  fondoIa: (clientId, prompt) =>
    apiFetch('/api/portadas?action=fondo-ia', { method: 'POST', body: { clientId, prompt } }),
  // Portada entera con IA en un estilo (estilos de src/agents/portadas/estilosIa.js
  // o «ej:<id>» para un ejemplo subido). `fotograma`: data URL de la imagen real.
  // fondoIa y portadaIa cuestan PRECIOS_FIJOS['portada-ia'] por imagen (402 si
  // no llega) y devuelven { imagen, ia, cobrado (€), saldo (€ o null) }.
  portadaIa: (clientId, { fotograma, titulo, estilo, detalle, mediaId }) =>
    apiFetch('/api/portadas?action=portada-ia', { method: 'POST', body: { clientId, fotograma, titulo, estilo, detalle, mediaId } }),
  ejemplos: (clientId) => apiFetch(`/api/portadas?action=ejemplos&clientId=${clientId}`),
  subirEjemplo: (clientId, nombre, imagen) =>
    apiFetch('/api/portadas?action=ejemplo', { method: 'POST', body: { clientId, nombre, imagen } }),
  borrarEjemplo: (clientId, id) =>
    apiFetch('/api/portadas?action=ejemplo-borrar', { method: 'POST', body: { clientId, id } }),
}

// Trial reels (api/trial-reels.js): variantes editadas de un reel propio para
// probarlas como «Reel de prueba». El MP4 llega como archivo, por apiBlob.
// El vídeo de partida es un reel (mediaId) o uno subido ({ fuenteId }): la
// subida empieza con fuente() y los trozos van a urlTrozo() con subePorTrozos
// (./subida.js); recibidos() dice cuánto tiene ya el servidor, para seguir una
// subida cortada con el mismo fuenteId. lista → { trabajos, fuentes }.
export const trialReelsApi = {
  lista: (clientId) => apiFetch(`/api/trial-reels?action=lista&clientId=${clientId}`),
  // Sin reel (un vídeo subido), `texto` cuenta de qué va el vídeo.
  ganchos: (clientId, mediaId, texto) =>
    apiFetch('/api/trial-reels?action=ganchos', { method: 'POST', body: { clientId, ...(mediaId ? { mediaId } : { texto }) } }),
  crear: (clientId, origen, variantes) =>
    apiFetch('/api/trial-reels?action=crear', {
      method: 'POST',
      body: { clientId, ...(origen && typeof origen === 'object' ? { fuenteId: origen.fuenteId } : { mediaId: origen }), variantes },
    }),
  fuente: (clientId, { nombre, bytes, tipo, duracion }) =>
    apiFetch('/api/trial-reels?action=fuente', { method: 'POST', body: { clientId, nombre, bytes, tipo, duracion } }),
  urlTrozo: (clientId, id) => `/api/trial-reels?action=trozo&clientId=${encodeURIComponent(clientId)}&id=${encodeURIComponent(id)}`,
  recibidos: (clientId, id) => apiFetch(`/api/trial-reels?action=trozo&clientId=${encodeURIComponent(clientId)}&id=${encodeURIComponent(id)}`),
  videoFuente: (clientId, id) => apiBlob(`/api/trial-reels?action=fuente-video&clientId=${clientId}&id=${encodeURIComponent(id)}`),
  borrarFuente: (clientId, id) => apiFetch('/api/trial-reels?action=borrar-fuente', { method: 'POST', body: { clientId, id } }),
  estado: (clientId, id) => apiFetch(`/api/trial-reels?action=estado&clientId=${clientId}&id=${encodeURIComponent(id)}`),
  descarga: (clientId, id) => apiBlob(`/api/trial-reels?action=descarga&clientId=${clientId}&id=${encodeURIComponent(id)}`),
  borrar: (clientId, id) => apiFetch('/api/trial-reels?action=borrar', { method: 'POST', body: { clientId, id } }),
}

// Editor de reels (api/editor.js): subes el vídeo en bruto (y, si quieres,
// recursos: imágenes y clips de apoyo, el logo y la música) y HELM lo devuelve
// editado, cobrando su precio fijo al terminar bien (src/helm/precios.js).
// El vídeo va por trozos y cada recurso en una sola petición, los dos en crudo
// (el archivo es el cuerpo, no JSON) con subePorTrozos / mandaTrozo de
// ./subida.js; aquí van las urls y lo que es JSON. El flujo:
//   const { edicion } = await editorApi.crear(clientId, { nombre, bytes, tipo, duracion, estilo_ref, params })
//   await subePorTrozos({ url: editorApi.urlTrozo(clientId, edicion.id), archivo, alProgreso, senal })
//   const { recurso } = await mandaTrozo({ url: editorApi.urlRecurso(clientId, edicion.id, 'broll', archivo.name), cuerpo: archivo })
//   await editorApi.lanzar(clientId, edicion.id, [{ id: recurso.id, palabra: 'factura' }])
// Sin saldo, crear y lanzar contestan 402 con el mensaje para enseñar (y se
// abre la recarga). `recibidos` dice cuánto tiene ya el servidor, para seguir
// una subida cortada.
//
// Lo JSON del editor va por pideEditor, que es apiFetch con una cosa más: el
// error lleva `status` y `datos` (el JSON de la respuesta). El taller tiene
// que saber QUÉ ha fallado al lanzar: un 409 con `recibidos` es que al vídeo
// le falta un trozo (se sigue subiendo); un 410 o un 422, que ya no tiene
// arreglo (se empieza otra vez); y un 404 al borrar, que ya no estaba.
async function pideEditor(path, { method = 'GET', body } = {}) {
  const token = localStorage.getItem('bw_admin_jwt')
  const r = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const data = await r.json().catch(() => ({}))
  // La sesión caducada y el sin saldo, igual que en apiFetch.
  if (r.status === 401 && await tras401(token)) {
    throw Object.assign(new Error('Tu sesión ha caducado. Vuelve a iniciar sesión.'), { status: 401, datos: data })
  }
  if (r.status === 402 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('helm:sin-saldo', { detail: data?.error || null }))
  }
  if (!r.ok) throw Object.assign(new Error(data?.error || `Error ${r.status}`), { status: r.status, datos: data })
  return data
}

const enEditor = (clientId, id) => `clientId=${encodeURIComponent(clientId)}&id=${encodeURIComponent(id)}`
export const editorApi = {
  crear: (clientId, datos) => pideEditor('/api/editor?action=crear', { method: 'POST', body: { clientId, ...datos } }),
  urlTrozo: (clientId, id) => `/api/editor?action=trozo&${enEditor(clientId, id)}`,
  recibidos: (clientId, id) => pideEditor(`/api/editor?action=trozo&${enEditor(clientId, id)}`),
  urlRecurso: (clientId, id, tipo, nombre) =>
    `/api/editor?action=recurso&${enEditor(clientId, id)}&tipo=${encodeURIComponent(tipo)}&nombre=${encodeURIComponent(nombre || '')}`,
  quitarRecurso: (clientId, id, recurso) =>
    pideEditor('/api/editor?action=quitar-recurso', { method: 'POST', body: { clientId, id, recurso } }),
  lanzar: (clientId, id, recursos = []) => pideEditor('/api/editor?action=lanzar', { method: 'POST', body: { clientId, id, recursos } }),
  lista: (clientId) => pideEditor(`/api/editor?action=lista&clientId=${clientId}`),
  estado: (clientId, id) => pideEditor(`/api/editor?action=estado&clientId=${clientId}&id=${encodeURIComponent(id)}`),
  descarga: (clientId, id) => apiBlob(`/api/editor?action=descarga&clientId=${clientId}&id=${encodeURIComponent(id)}`),
  estilos: (clientId) => pideEditor(`/api/editor?action=estilos&clientId=${clientId}`),
  guardarEstilo: (clientId, params) => pideEditor('/api/editor?action=estilo', { method: 'POST', body: { clientId, params } }),
  borrar: (clientId, id) => pideEditor('/api/editor?action=borrar', { method: 'POST', body: { clientId, id } }),
}

// Web Creator (api/web-creator.js): las webs de los clientes en fabricación.
export const webCreatorApi = {
  lista: (clientId) => apiFetch(`/api/web-creator?action=lista&clientId=${clientId}`),
  ficha: (clientId, id) => apiFetch(`/api/web-creator?action=ficha&clientId=${clientId}&id=${encodeURIComponent(id)}`),
  estudiar: (clientId, id) => apiFetch('/api/web-creator?action=estudiar', { method: 'POST', body: { clientId, id } }),
  publicacion: (clientId, id, datos) =>
    apiFetch('/api/web-creator?action=publicacion', { method: 'POST', body: { clientId, id, ...datos } }),
}

// El setter de Instagram (api/setter-ig.js).
export const setterIgApi = {
  estado: (clientId) => apiFetch(`/api/setter-ig?action=estado&clientId=${clientId}`),
  guardar: (clientId, config) => apiFetch('/api/setter-ig?action=config', { method: 'POST', body: { clientId, config } }),
  ejemplos: (clientId, ejemplos) => apiFetch('/api/setter-ig?action=ejemplos', { method: 'POST', body: { clientId, ejemplos } }),
  conectar: (clientId) => apiFetch(`/api/setter-ig?action=conectar&clientId=${clientId}`),
  conversaciones: (clientId) => apiFetch(`/api/setter-ig?action=conversaciones&clientId=${clientId}`),
  hilo: (clientId, id) => apiFetch(`/api/setter-ig?action=hilo&clientId=${clientId}&id=${encodeURIComponent(id)}`),
  aprobar: (clientId, conversacionId, textos) =>
    apiFetch('/api/setter-ig?action=aprobar', { method: 'POST', body: { clientId, conversacionId, textos } }),
  descartar: (clientId, conversacionId) =>
    apiFetch('/api/setter-ig?action=descartar', { method: 'POST', body: { clientId, conversacionId } }),
  enviar: (clientId, conversacionId, texto) =>
    apiFetch('/api/setter-ig?action=enviar', { method: 'POST', body: { clientId, conversacionId, texto } }),
  control: (clientId, conversacionId, estado) =>
    apiFetch('/api/setter-ig?action=control', { method: 'POST', body: { clientId, conversacionId, estado } }),
  responder: (clientId, conversacionId) =>
    apiFetch('/api/setter-ig?action=responder', { method: 'POST', body: { clientId, conversacionId } }),
  probar: (clientId, mensajes, config) =>
    apiFetch('/api/setter-ig?action=probar', { method: 'POST', body: { clientId, mensajes, config } }),
}
