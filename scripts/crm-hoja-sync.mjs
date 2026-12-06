// HELM — copia en el CRM la hoja de Google donde un perfil lleva sus leads.
//
// La lógica (qué fila es qué contacto, qué cambia, qué no se toca) está en
// api/_lib/crm-hoja.js; aquí solo se lee la hoja, se lee el CRM y se escribe.
// Qué hace y cómo se apaga: docs/crm-hoja.md.
//
//   node --env-file=.env.server scripts/crm-hoja-sync.mjs                  → pasada normal
//   node --env-file=.env.server scripts/crm-hoja-sync.mjs --perfil enformaconhugo --prueba
//   node --env-file=.env.server scripts/crm-hoja-sync.mjs --perfil enformaconhugo --estructura
//
//   --perfil <slug>   solo ese perfil (si no, todos los que tienen crm_hoja.activo)
//   --prueba          no escribe nada: cuenta lo que haría
//   --forzar          pasa aunque la hoja no haya cambiado desde la última vez
//   --estructura      títulos y tipos de las columnas, sin enseñar ningún dato
//   --conf <json>     config de prueba en vez de la guardada (solo con --prueba o --estructura)
//
// La lee el cron cada 2 minutos en la máquina que sirve HELM (si-principal).
// Mirar si la hoja cambió es una sola petición pequeña a Drive (modifiedTime);
// la hoja solo se baja cuando cambia. Sin cambios no escribe ni una línea de log.
//
// Se lee con la cuenta de Google que el perfil tiene enlazada en HELM
// (user_integrations, service='google', con drive.readonly). Esa cuenta tiene
// que poder ver la hoja: basta con compartírsela como lectora. O con la de otro
// perfil (crm_hoja.cuentaGoogle), si el servidor lo permite: ver idDeLaCuenta.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { supabase } from '../api/lib/supabase.js'
import { getAccessToken, getDriveFile } from '../api/_lib/google.js'
import { todasLasFilas } from '../api/_lib/filas.js'
import { leerCSV, tablaDe, planificar, hoyMadrid, emailDe, telDe, fechaDe, importeDe } from '../api/_lib/crm-hoja.js'

const args = process.argv.slice(2)
const valor = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null }
const PERFIL = valor('--perfil')
const PRUEBA = args.includes('--prueba')
const ESTRUCTURA = args.includes('--estructura')
const FORZAR = args.includes('--forzar') || PRUEBA || ESTRUCTURA
const CONF_PRUEBA = valor('--conf')
const DIR_ESTADO = process.env.HELM_CRM_HOJA_ESTADO || path.join(os.homedir(), 'helm-data', 'crm-hoja')
const LOTE = 50

if (CONF_PRUEBA && !PRUEBA && !ESTRUCTURA) {
  console.error('--conf solo vale con --prueba o --estructura: la config de verdad vive en clients.config.crm_hoja.')
  process.exit(1)
}

const ahoraTxt = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'short' }).format(new Date())
const log = (slug, texto) => console.log(`${ahoraTxt()} [${slug}] ${texto}`)

// ── Estado entre pasadas (solo para no bajar la hoja si no ha cambiado) ─────
// Si se pierde (cambio de máquina, borrado), la siguiente pasada baja la hoja
// entera y no escribe nada que ya esté igual: las huellas viven en la base.
const archivoEstado = (slug) => path.join(DIR_ESTADO, `${slug}.json`)
function leerEstado(slug) {
  try { return JSON.parse(fs.readFileSync(archivoEstado(slug), 'utf8')) } catch { return {} }
}
function guardarEstado(slug, estado) {
  if (PRUEBA || ESTRUCTURA) return
  fs.mkdirSync(DIR_ESTADO, { recursive: true })
  const tmp = archivoEstado(slug) + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(estado, null, 2))
  fs.renameSync(tmp, archivoEstado(slug))
}

// ── La hoja ─────────────────────────────────────────────────────────────────

/**
 * Una pestaña concreta de la hoja, como CSV.
 *
 * Por el enlace de exportación de docs.google.com y no por files.export de la
 * API de Drive: ese último solo da la PRIMERA pestaña, y el CRM de un cliente
 * no tiene por qué estar en la primera. El enlace acepta el mismo token de
 * Drive (drive.readonly), así que no hace falta pedir otro permiso.
 */
async function bajarPestana(token, hoja, pestana) {
  const params = new URLSearchParams({ format: 'csv' })
  if (pestana !== '' && pestana != null) params.set('gid', String(pestana))
  const res = await fetch(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(hoja)}/export?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(60_000),
  })
  const tipo = res.headers.get('content-type') || ''
  if (!res.ok || !/text\/csv/i.test(tipo)) {
    const e = new Error(`Google respondió ${res.status} (${tipo.split(';')[0] || 'sin tipo'}) al bajar la pestaña ${pestana}`)
    e.statusCode = res.status
    throw e
  }
  return res.text()
}

/** Cuándo se creó la hoja en Drive (ISO). Para las filas sin fecha de la primera carga. */
async function creadaEl(token, hoja) {
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(hoja)}?fields=createdTime&supportsAllDrives=true`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30_000),
  })
  const j = res.ok ? await res.json().catch(() => ({})) : {}
  if (!j.createdTime) throw new Error(`Google respondió ${res.status} al pedir la fecha de creación de la hoja: sin ella no se hace la primera carga.`)
  return j.createdTime
}

// ── Lo que se enseña sin enseñar datos ──────────────────────────────────────

function tipoDeColumna(vals) {
  if (!vals.length) return 'vacía'
  const todos = (f) => vals.every(f)
  if (todos(v => emailDe(v))) return 'correo'
  if (todos(v => telDe(v) && /^[+\d\s().-]+$/.test(v))) return 'teléfono'
  if (todos(v => fechaDe(v))) return 'fecha'
  if (todos(v => importeDe(v) != null)) return 'número'
  if (todos(v => /^(true|false|verdadero|falso|s[ií]|no|x)$/i.test(v))) return 'casilla'
  return 'texto'
}

/** Títulos, tipo, cuántas llenas y, en columnas de pocas opciones, las opciones que se repiten. */
function describirTabla(tabla) {
  const parecenDato = (v) => /@/.test(v) || /\d{6,}/.test(v.replace(/[\s+().-]/g, ''))
  const lineas = [`${tabla.registros.length} filas con algo, ${tabla.titulos.length} columnas:`]
  tabla.titulos.forEach((t, j) => {
    const vals = tabla.registros.map(r => r.valores[t]).filter(Boolean)
    const cuenta = new Map(); for (const v of vals) cuenta.set(v, (cuenta.get(v) || 0) + 1)
    const tipo = tipoDeColumna(vals)
    const repes = [...cuenta].filter(([v, n]) => n >= 2 && !parecenDato(v)).sort((a, b) => b[1] - a[1])
    const opciones = cuenta.size <= 15 && vals.length >= 5 && tipo !== 'correo' && tipo !== 'teléfono' && repes.length
      ? ` · opciones: ${repes.slice(0, 15).map(([v, n]) => `«${v.slice(0, 30)}»×${n}`).join(', ')}`
      : ''
    lineas.push(`  ${j + 1}. «${t}» — ${tipo}, ${vals.length}/${tabla.registros.length} llenas, ${cuenta.size} distintas${opciones}`)
  })
  return lineas.join('\n')
}

function describirPlan(plan, contactos) {
  const r = plan.resumen
  const lineas = [
    `${r.filas} filas · ${r.conClave} con correo o teléfono · ${r.nuevos} contactos nuevos · ${r.actualizados} a actualizar (${r.enlazadosAhora} ya estaban en HELM y se enlazan ahora) · ${r.iguales} iguales · ${r.fuera} ya no están en la hoja`,
  ]
  if (r.excluidas) lineas.push(`  ${r.excluidas} filas excluidas por la config (crm_hoja.excluir)`)
  const conFecha = plan.crear.filter(c => c.historico && !c.sinFecha).length
  const ahora = plan.crear.length - conFecha - r.sinFecha
  if (plan.crear.length) lineas.push(`  nuevos: ${conFecha} con su fecha de la hoja, ${r.sinFecha} sin ninguna fecha (entran con la de creación de la hoja, marcados sinFecha), ${ahora} con la hora de ahora (cuentan y avisan como leads de hoy)`)
  const porEtapa = new Map(); for (const c of plan.crear) porEtapa.set(c.datos.status, (porEtapa.get(c.datos.status) || 0) + 1)
  if (porEtapa.size) lineas.push(`  etapa de los nuevos: ${[...porEtapa].map(([k, n]) => `${k}:${n}`).join(' ')}`)
  const campos = new Map(); for (const a of plan.actualizar) for (const c of a.campos) campos.set(c, (campos.get(c) || 0) + 1)
  if (campos.size) lineas.push(`  campos que cambian en los existentes: ${[...campos].map(([k, n]) => `${k}:${n}`).join(' ')}`)
  const pasos = new Map(); for (const a of plan.actualizar) if (a.etapa) { const k = `${a.etapa.de}→${a.etapa.a}`; pasos.set(k, (pasos.get(k) || 0) + 1) }
  if (pasos.size) lineas.push(`  cambios de etapa: ${[...pasos].map(([k, n]) => `${k}:${n}`).join(' ')}`)
  const origenes = new Map()
  const porId = new Map(contactos.map(c => [c.id, c]))
  for (const a of plan.actualizar.filter(x => x.enlazaAhora)) { const s = porId.get(a.id)?.source || '(vacío)'; origenes.set(s, (origenes.get(s) || 0) + 1) }
  if (origenes.size) lineas.push(`  origen de los que ya estaban: ${[...origenes].map(([k, n]) => `${k}:${n}`).join(' | ')}`)
  for (const a of plan.avisos) lineas.push(`  ⚠ ${a}`)
  return lineas.join('\n')
}

// ── El informe del día ──────────────────────────────────────────────────────
// El disparador helm_report_crm_event (migración 130) apunta en el reporte de
// HOY cada contacto que entra o se mueve a contactado / interesado / venta. En
// la primera carga eso no es verdad: esos leads ya estaban así en la hoja. Así
// que en la primera carga se quitan del reporte de hoy los eventos que haya
// generado la propia carga. Después, un cambio de etapa en la hoja sí es un
// movimiento de hoy y se queda.
async function reportesDeHoy(clientId) {
  const { data, error } = await supabase.from('reports')
    .select('id, events, closes').eq('client_id', clientId).eq('date', hoyMadrid()).eq('source', 'evento')
  if (error) throw error
  return data || []
}

async function quitarEventosDeLaCarga(clientId, antes, ids) {
  const previos = new Set(antes.map(r => r.id))
  let quitados = 0
  for (const r of await reportesDeHoy(clientId)) {
    const eventos = Array.isArray(r.events) ? r.events : []
    const quedan = eventos.filter(e => !ids.has(String(e.contact_id)))
    const fuera = eventos.length - quedan.length
    if (!fuera) continue
    quitados += fuera
    if (!previos.has(r.id) && !quedan.length) {
      const { error } = await supabase.from('reports').delete().eq('id', r.id).eq('source', 'evento')
      if (error) throw error
      continue
    }
    const ventas = eventos.filter(e => ids.has(String(e.contact_id)) && e.tipo === 'venta').length
    const { error } = await supabase.from('reports')
      .update({ events: quedan, closes: Math.max(0, (Number(r.closes) || 0) - ventas) }).eq('id', r.id)
    if (error) throw error
  }
  return quitados
}

// ── El historial de movimientos ─────────────────────────────────────────────
// El disparador helm_crm_movimiento (migración 133) apunta en crm_movimientos
// cada alta y cada cambio de etapa con la hora de ahora, y lo lee
// Administración comercial (api/comercial.js). En la primera carga tampoco es
// verdad: saldrían hoy cientos de altas y de ventas que no son de hoy. Se quitan
// los que haya dejado la carga. Después, los cambios de la hoja sí cuentan.
async function quitarMovimientosDeLaCarga(clientId, desde, ids) {
  const lista = [...ids]
  let quitados = 0
  for (let i = 0; i < lista.length; i += 100) {
    const { data, error } = await supabase.from('crm_movimientos').delete()
      .eq('client_id', clientId).eq('origen', 'trigger').gte('at', desde)
      .in('contact_id', lista.slice(i, i + 100)).select('id')
    if (error) throw error
    quitados += (data || []).length
  }
  return quitados
}

// ── La cuenta de Google con la que se lee ───────────────────────────────────
// Por defecto, la del propio perfil. Se puede leer con la de OTRO perfil (la de
// la agencia, que ya ve la hoja) solo si el servidor lo permite para ESA hoja
// exacta, en HELM_CRM_HOJA_PRESTADAS («perfil:cuenta:hoja», separadas por
// comas). clients.config lo cambia el administrador de cualquier agencia en sus
// perfiles: si bastara con la config, cualquiera podría apuntar su perfil al
// Google de otro y bajarse ficheros de su Drive.
async function idDeLaCuenta(cliente, conf) {
  const cuenta = String(conf.cuentaGoogle || '').trim()
  if (!cuenta || cuenta === cliente.slug) return cliente.id
  const permitidas = String(process.env.HELM_CRM_HOJA_PRESTADAS || '').split(',').map(s => s.trim()).filter(Boolean)
  if (!permitidas.includes(`${cliente.slug}:${cuenta}:${conf.hoja}`)) {
    throw new Error(`crm_hoja.cuentaGoogle es «${cuenta}», pero HELM_CRM_HOJA_PRESTADAS no lo permite para esta hoja: no se lee nada.`)
  }
  const { data, error } = await supabase.from('clients').select('id').eq('slug', cuenta).maybeSingle()
  if (error) throw error
  if (!data) throw new Error(`crm_hoja.cuentaGoogle es «${cuenta}» y ese perfil no existe.`)
  return data.id
}

// ── Una pasada por perfil ───────────────────────────────────────────────────

async function pasada(cliente) {
  const slug = cliente.slug
  const conf = CONF_PRUEBA ? JSON.parse(CONF_PRUEBA) : (cliente.config?.crm_hoja || {})
  if (!conf.hoja) throw new Error('Falta crm_hoja.hoja (el id de la hoja, el trozo largo de su enlace).')
  const estado = leerEstado(slug)
  // Si cambia la config (otra columna, otra etapa), toca pasada entera aunque
  // la hoja no se haya movido.
  const firmaConf = JSON.stringify(conf)
  // Y una vez al día aunque no haya cambiado nada: hay columnas que la hoja
  // calcula con la fecha (en la de Hugo, «Le toca a») y cambian solas sin que
  // Drive marque la hoja como modificada.
  const repasadaHoy = Boolean(estado.pasada) && hoyMadrid(new Date(estado.pasada)) === hoyMadrid()

  const { token } = await getAccessToken(supabase, await idDeLaCuenta(cliente, conf))
  const meta = await getDriveFile(token, conf.hoja)
  if (!FORZAR && estado.ok && estado.modificada === meta.modifiedTime && estado.conf === firmaConf && repasadaHoy) return null

  const tabla = tablaDe(leerCSV(await bajarPestana(token, conf.hoja, conf.pestana)), { cabecera: Number(conf.cabecera) || 1 })
  if (ESTRUCTURA) { console.log(`[${slug}] «${meta.name}», modificada ${meta.modifiedTime}\n${describirTabla(tabla)}`); return null }
  if (!tabla.registros.length) throw new Error('La pestaña vino sin filas: no se toca nada (¿pestaña equivocada o la hoja a medio editar?).')

  const contactos = await todasLasFilas(() => supabase.from('crm_contacts').select('*').eq('client_id', cliente.id).order('id'))
  const { data: pipes, error: ep } = await supabase.from('crm_pipelines')
    .select('stages, is_default, created_at').eq('client_id', cliente.id)
    .order('is_default', { ascending: false }).order('created_at', { ascending: true }).limit(1)
  if (ep) throw ep
  const stages = Array.isArray(pipes?.[0]?.stages) ? pipes[0].stages : []
  if (!stages.length) throw new Error('El perfil no tiene pipeline con etapas.')

  // Primera carga: aún no hay ningún contacto de esta hoja, o la anterior se
  // cortó a medias (`cargando` en el estado). En ella, lo que ya estaba en la
  // hoja no es de hoy: las filas sin fecha entran con la de creación de la hoja
  // y los eventos que genere la carga se quitan del reporte de hoy.
  const deEstaHoja = (c) => String(c.custom_fields?.hoja?.hoja || '') === String(conf.hoja)
  const primeraCarga = estado.cargando === true || !contactos.some(deEstaHoja)
  const sinFecha = primeraCarga ? await creadaEl(token, conf.hoja) : null

  const plan = planificar({ tabla, contactos, conf, stages, clientId: cliente.id, sinFecha })
  if (PRUEBA) { console.log(`[${slug}] PRUEBA${primeraCarga ? ' de la PRIMERA CARGA' : ''} (no se escribe nada)\n${describirPlan(plan, contactos)}`); return plan.resumen }

  const antes = primeraCarga ? await reportesDeHoy(cliente.id) : []
  // Desde cuándo cuenta como «de la carga» en el historial: con un minuto de
  // margen por si el reloj de la base va por detrás, y el de la carga cortada
  // si esta es su segunda vuelta.
  const desde = estado.cargandoDesde || new Date(Date.now() - 60_000).toISOString()
  if (primeraCarga) guardarEstado(slug, { ...estado, cargando: true, cargandoDesde: desde })
  // Si una primera carga anterior se cortó, lo que ya metió también es «de la carga».
  const tocados = new Set(primeraCarga ? contactos.filter(deEstaHoja).map(c => String(c.id)) : [])

  for (let i = 0; i < plan.crear.length; i += LOTE) {
    const { data, error } = await supabase.from('crm_contacts').insert(plan.crear.slice(i, i + LOTE).map(c => c.datos)).select('id')
    if (error) throw error
    for (const x of data || []) tocados.add(String(x.id))
  }
  for (const a of [...plan.actualizar, ...plan.marcarFuera]) {
    const { error } = await supabase.from('crm_contacts').update(a.patch).eq('id', a.id).eq('client_id', cliente.id)
    if (error) throw error
    tocados.add(String(a.id))
  }
  const quitados = primeraCarga && tocados.size ? await quitarEventosDeLaCarga(cliente.id, antes, tocados) : 0
  const movQuitados = primeraCarga && tocados.size ? await quitarMovimientosDeLaCarga(cliente.id, desde, tocados) : 0

  const r = plan.resumen
  const huboAlgo = r.nuevos || r.actualizados || r.fuera
  const avisosNuevos = JSON.stringify(plan.avisos) !== JSON.stringify(estado.avisos || [])
  if (huboAlgo || avisosNuevos || !estado.ok) {
    log(slug, `${primeraCarga ? 'PRIMERA CARGA · ' : ''}${r.filas} filas · ${r.nuevos} nuevos · ${r.actualizados} actualizados · ${r.iguales} iguales · ${r.fuera} fuera de la hoja${quitados ? ` · ${quitados} eventos de la carga quitados del reporte de hoy` : ''}${movQuitados ? ` · ${movQuitados} movimientos de la carga quitados del historial` : ''}`)
    for (const a of plan.avisos) log(slug, `⚠ ${a}`)
  }
  guardarEstado(slug, { ok: true, modificada: meta.modifiedTime, conf: firmaConf, pasada: new Date().toISOString(), resumen: r, avisos: plan.avisos })
  return r
}

async function main() {
  let q = supabase.from('clients').select('id, slug, config')
  q = PERFIL ? q.eq('slug', PERFIL) : q.eq('config->crm_hoja->>activo', 'true')
  const { data: clientes, error } = await q
  if (error) throw error
  if (PERFIL && !clientes?.length) { console.error(`No existe el perfil «${PERFIL}».`); process.exit(1) }

  let fallos = 0
  for (const c of clientes || []) {
    if (!PRUEBA && !ESTRUCTURA && c.config?.crm_hoja?.activo !== true) {
      console.error(`[${c.slug}] crm_hoja no está activo: no se escribe nada (usa --prueba para ver qué haría).`)
      continue
    }
    try {
      await pasada(c)
    } catch (err) {
      fallos++
      // El mismo error cada 2 minutos no aporta nada: se apunta cuando cambia
      // o, si sigue igual, una vez por hora.
      const estado = leerEstado(c.slug)
      const msg = err?.message || String(err)
      const hace = Date.now() - Date.parse(estado.errorDesde || 0)
      if (PRUEBA || ESTRUCTURA || estado.error !== msg || !(hace < 3_600_000)) {
        log(c.slug, `ERROR: ${msg}`)
        guardarEstado(c.slug, { ...estado, ok: false, error: msg, errorDesde: new Date().toISOString() })
      }
    }
  }
  process.exit(fallos ? 1 : 0)
}

main().catch((err) => { console.error(`${ahoraTxt()} ERROR: ${err?.message || err}`); process.exit(1) })
