// HELM — los leads de las landings propias (las que viven dentro de esta web).
//
//   POST ?action=masterclass   apuntarse a la masterclass de la página de inicio
//   GET  ?action=apuntados     cuántos hay apuntados a una sesión (solo el número)
//   POST ?action=socio         el formulario de cualificación de Socio IA
//   POST ?action=miembro       el alta de una comunidad (AI para todo, Filmmaking…)
//   POST ?action=puerta        primer paso del diagnóstico / formulario de valor
//   POST ?action=completar     último paso del diagnóstico / formulario de valor
//   POST ?action=nota          una línea fija en la ficha («entró en el Discord»…)
//   POST ?action=alumno        la iniciación de un alumno (desde academy.helmm.app,
//                              con la clave compartida con la academia)
//
// Antes estas páginas escribían en el CRM directamente con la clave pública de
// Supabase, y eso obligaba a dejar las tablas abiertas a cualquiera que la
// copiara del HTML. Ahora la clave pública no toca ninguna tabla: pasan por
// aquí, que habla con la base con la clave de servicio.
//
// Es público a propósito (lo llama gente de la calle), así que la defensa es
// que solo se puede hacer lo que hacían esas páginas y nada más:
//
//   · Un único perfil, fijo aquí: las landings propias solo escriben en él.
//     Las comunidades (miembro, nota) escriben en el suyo, que sale de la
//     lista cerrada de api/_lib/comunidades.js: el navegador dice de qué
//     comunidad viene, nunca qué perfil.
//   · Los campos se eligen aquí, uno a uno y con tope de tamaño. Nada de lo que
//     manda el navegador llega a la base tal cual.
//   · Nunca se devuelve nada de un contacto. Lo que recibe el navegador como
//     «id» es una ficha firmada por HELM con el id del contacto dentro: sirve
//     para los pasos siguientes (completar, anotar) y solo para ese contacto.
//     Como va firmada, no se puede cambiar por la de otro: nadie escribe en
//     una ficha ajena probando ids.
//   · Límite por IP.
import crypto from 'node:crypto'
import { supabase } from './lib/supabase.js'
import { applyCors, rateLimit, getClientIp, signJwt, verifyJwt } from './_lib/auth.js'
import { comunidadPorClave } from './_lib/comunidades.js'
import { notificar } from './_lib/notificar.js'
import { CONTACTO, guiaDe, tituloGuia } from '../src/pages/helmAcademy/entrega.js'

// El perfil de todas las landings propias (silvestre). Si mañana hay otra
// landing de otro perfil, se añade a mano: que el slug venga del navegador
// convertiría esto en una puerta a cualquier CRM de HELM.
const PERFIL_SLUG = 'silvestre'

const PIPELINE_INICIO = 'Página de inicio'
const PIPELINE_LEAD_MAGNET = 'Lead magnet'
// El embudo de HELM Academy se llamaba «School» y desde el 6-dic-2026 se llama
// «Lead magnet» (Alex). Se busca por los dos nombres, en este orden, para que
// el cambio de nombre no deje a nadie sin embudo, ni antes ni después de hacerlo.
const PIPELINE_SCHOOL = [PIPELINE_LEAD_MAGNET, 'School']
// La etapa de School de quien pidió acceso a una comunidad (migración 111), y
// la de quien ya lo tiene.
const ETAPA_PIDIO_ACCESO = 'pidio_acceso'
const ETAPA_ACCESO_DADO = 'acceso_dado'
const ETAPA_ENTRADA = 'lead_nuevo'
// Por dónde entra un lead nuevo en un embudo. Desde el 6-dic-2026 los
// pipelines de Silvestre AI llevan las etapas del de HELM Academy, donde la
// entrada de los lead magnets es «Lead magnet» (clave `lead`): la primera etapa
// es «Acceso dado Skool» y no vale para ellos. `lead_nuevo` es la de antes.
const ETAPAS_ENTRADA = ['lead', ETAPA_ENTRADA]
const etapaEntrada = (etapas) =>
  ETAPAS_ENTRADA.find(k => etapas.some(s => s.key === k)) || etapas[0]?.key

// Lo que vale de entrada, en euros, cada lead nuevo de HELM Academy: el «Valor
// potencial (€)» de su ficha (crm_contacts.deal_value), que el tablero suma por
// columna. La cifra la fijó Alex (29-nov-2026) y se cambia aquí, en este único
// sitio. Solo se pone al crear el contacto: a quien ya estaba no se le toca el
// valor que tenga, porque el equipo puede haberlo cambiado a mano.
const VALOR_LEAD_SCHOOL = 1500

// Las líneas que el navegador puede pedir que se añadan a la ficha. Son fijas:
// si el texto viniera libre, cualquiera con su ficha podría escribir lo que
// quisiera en las notas que lee el comercial.
const NOTAS = {
  'Entró en la comunidad de Discord': {},
  // Vuelve de Cal.com con la llamada reservada: además pasa a esa etapa.
  'Socio IA: reservó la auditoría en el calendario': { status: 'llamada_agendada' },
  'AI para todo · descargó la guía Mis 8 no negociables (PDF)': {},
  'AI para todo · descargó la guía Los Mods de Claude (PDF)': {},
}

// Los dos formularios de dos pasos (puerta y completar): qué clave ocupan en
// custom_fields, qué formulario de HELM recibe la respuesta y quién firma la
// actividad. El formulario tiene que existir en el perfil: si no, la respuesta
// no se guarda en Formularios, pero el lead sí.
const DOS_PASOS = {
  primermapa: {
    clave: 'primermapa',
    form: /^primermap$/,
    por: 'Diagnóstico operativo',
    estados: ['lead', 'contactado'],
  },
  silvestreai: {
    clave: 'silvestreai_valor',
    form: /^valor-[a-z0-9_]{1,30}$/,
    por: 'Formulario de valor · Silvestre IA',
    estados: ['lead', 'contactado'],
  },
}

// Las etapas de Socio IA (ver src/pages/inicio/socio/crm.js para el porqué).
const ETAPA_ENCAJA = 'cualificado'
const ETAPA_NO_ENCAJA = 'nurturing'
// Las que un envío que encaja SÍ puede adelantar. Quien ya está en "Llamada
// agendada" o es "Cliente" no retrocede por rellenar otra vez el formulario.
const ADELANTABLES = new Set(['lead_nuevo', 'lead', 'recurso_entregado', 'nurturing', 'descartado', null, ''])

const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const txt = (v, max = 300) => String(v == null ? '' : v).trim().slice(0, max)
const ahora = () => new Date().toISOString()

function fallo(status, mensaje) {
  const e = new Error(mensaje); e.statusCode = status; return e
}

// El correo, normalizado y seguro para buscarlo con ilike: `%` y `*` son
// comodines (y no hay forma de buscarlos literales), y `_` casa con cualquier
// letra. Sin esto, un correo con comodines encontraría la ficha de otra persona.
function correoDe(v) {
  const correo = txt(v, 200).toLowerCase()
  if (!correo) throw fallo(400, 'Falta el email')
  if (/[%*\\]/.test(correo) || !RE_EMAIL.test(correo)) throw fallo(400, 'Revisa el email')
  return correo
}

// De dónde vino, solo con las claves conocidas y cortas.
function origenDe(o) {
  const e = o && typeof o === 'object' ? o : {}
  const r = {}
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'k']) {
    const v = txt(e[k], 200)
    if (v) r[k] = v
  }
  const ref = txt(e.referrer, 300)
  if (ref) r.referrer = ref
  return r
}

// Para guardar un objeto que viene del navegador (las respuestas de un
// cuestionario) sin dejar que nadie meta megas de basura en una ficha.
function jsonAcotado(v, max = 60_000) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const s = JSON.stringify(v)
  if (s.length > max) throw fallo(413, 'Demasiados datos')
  return JSON.parse(s)
}

async function perfil(slug = PERFIL_SLUG) {
  const { data } = await supabase
    .from('clients').select('id, active').eq('slug', slug).maybeSingle()
  if (!data || data.active === false) throw fallo(503, 'No he podido conectar con el CRM. Prueba en un minuto.')
  return data.id
}

// `nombre` puede ser una lista: vale el primero que exista (ver PIPELINE_SCHOOL).
async function embudo(clientId, nombre) {
  for (const n of [].concat(nombre)) {
    const { data } = await supabase
      .from('crm_pipelines').select('id, stages')
      .eq('client_id', clientId).eq('name', n).maybeSingle()
    if (data) return { id: data.id, etapas: Array.isArray(data.stages) ? data.stages : [] }
  }
  return { id: null, etapas: [] }
}

async function buscar(clientId, correo, columnas = 'id') {
  const { data } = await supabase
    .from('crm_contacts').select(columnas)
    .eq('client_id', clientId).ilike('email', correo.replace(/_/g, '\\_')).limit(1)
  return data?.[0] || null
}

async function crear(fila) {
  const { data, error } = await supabase.from('crm_contacts').insert(fila).select('id').single()
  if (error) { console.warn('[leads] alta', error.message); throw fallo(500, 'No he podido guardarte. Prueba en un minuto.') }
  return data.id
}

async function actualizar(id, cambios) {
  const { error } = await supabase.from('crm_contacts').update(cambios).eq('id', id)
  if (error) { console.warn('[leads] actualizar', error.message); throw fallo(500, 'No he podido guardarte. Prueba en un minuto.') }
}

// La ficha que se lleva el navegador. Noventa días: de sobra para terminar un
// cuestionario o volver de Cal.com, y no vale para siempre.
const ficha = (clientId, contactId) =>
  signJwt({ kind: 'lead', clientId, sub: contactId }, { expiresIn: 60 * 60 * 24 * 90 })

async function contactoDeLaFicha(token, clientId, columnas = 'id') {
  let p
  try { p = await verifyJwt(String(token || '')) } catch { throw fallo(401, 'Ficha no válida') }
  if (p.kind !== 'lead' || p.clientId !== clientId) throw fallo(403, 'Ficha no válida')
  const { data } = await supabase
    .from('crm_contacts').select(columnas).eq('id', p.sub).eq('client_id', clientId).maybeSingle()
  if (!data) throw fallo(404, 'Contacto no encontrado')
  return data
}

// Suma una línea a las notas sin repetirla.
const sumaNota = (previas, linea) => {
  const p = String(previas || '')
  if (!linea) return p || null
  return p.includes(linea) ? p : [p, linea].filter(Boolean).join('\n')
}

// ── La masterclass de la página de inicio ───────────────────────────────────
// Si el email ya existe se actualiza (sin moverle de etapa ni de embudo), y si
// el embudo no existe todavía el lead entra igual, sin embudo: perder un lead
// por una fila de configuración sería el peor intercambio posible.
async function masterclass(b) {
  const correo = correoDe(b.email)
  const clientId = await perfil()
  const pipeline = await embudo(clientId, PIPELINE_INICIO)
  const etapa = etapaEntrada(pipeline.etapas) || 'lead'
  const o = origenDe(b.origen)
  const evento = txt(b.evento, 200)

  const fila = {
    client_id: clientId,
    name: txt(b.nombre, 80) || correo.split('@')[0],
    email: correo,
    source: 'Página de inicio',
    // A qué sesión se apuntó. Va en las notas y no en `source`: `source` dice
    // de dónde vino, y pisarlo con cada directo partiría la atribución.
    notes: evento ? `Se apuntó a: ${evento}` : null,
    pipeline_id: pipeline.id,
    status: etapa,
    utm_source: o.utm_source || 'pagina-inicio',
    utm_medium: o.utm_medium || 'bio',
    utm_campaign: o.utm_campaign || null,
    utm_content: o.utm_content || null,
    last_activity_at: ahora(),
    updated_at: ahora(),
  }

  const previo = await buscar(clientId, correo, 'id, notes')
  if (previo) {
    const { pipeline_id: _p, status: _s, ...sinMover } = fila
    // Las notas se SUMAN: quien vuelve para otra sesión tiene las dos.
    sinMover.notes = sumaNota(previo.notes, fila.notes)
    await actualizar(previo.id, sinMover)
    return { id: await ficha(clientId, previo.id), repetido: true }
  }
  return { id: await ficha(clientId, await crear(fila)), repetido: false }
}

// Solo el número: los nombres de otros leads no se enseñan a un desconocido.
async function apuntados(q) {
  const evento = txt(q.evento, 200)
  if (!evento || /[%*\\]/.test(evento)) throw fallo(400, 'Falta la sesión')
  const clientId = await perfil()
  const { count } = await supabase
    .from('crm_contacts').select('id', { count: 'exact', head: true })
    .eq('client_id', clientId).ilike('notes', `%${evento.replace(/_/g, '\\_')}%`)
  return { count: typeof count === 'number' ? count : null }
}

// ── Socio IA ─────────────────────────────────────────────────────────────────
// Se guardan TODOS los envíos, encajen o no.
async function socio(b) {
  const r = b.respuestas && typeof b.respuestas === 'object' ? b.respuestas : {}
  const correo = correoDe(r.email)
  const encaja = b.encaja === true
  const clientId = await perfil()
  const pipeline = await embudo(clientId, PIPELINE_INICIO)
  const claves = new Set(pipeline.etapas.map(s => s.key))
  const quiero = encaja ? ETAPA_ENCAJA : ETAPA_NO_ENCAJA
  const etapa = claves.size === 0 || claves.has(quiero) ? quiero : etapaEntrada(pipeline.etapas)

  const o = origenDe(b.origen)
  const res = {
    que_vende: txt(r.que_vende, 300),
    precio: txt(r.precio, 60),
    facturacion: txt(r.facturacion, 60),
    resultados: txt(r.resultados, 300),
  }
  const momento = ahora()
  const datos = {
    ...res,
    encaja,
    // Qué porcentaje le tocaría: 35 % si empieza de cero, 15 % si ya factura.
    modalidad: res.facturacion === '0' ? '35% (desde cero)' : '15% (ya factura)',
    palabra_clave: o.k || null,
    utm_term: o.utm_term || null,
    titular: txt(b.titular, 200) || null,
    enviado: momento,
    // La prueba del consentimiento: qué casilla marcó, con qué texto y cuándo.
    // La fecha la pone el servidor.
    consentimiento: { aceptado: r.rgpd === true, texto: 'Acepto la política de privacidad', fecha: momento },
  }
  const nota = `Socio IA: ${encaja ? 'ENCAJA' : 'no encaja'} · vende "${res.que_vende}" · precio ${res.precio} · factura ${res.facturacion}/mes · resultados: ${res.resultados}${o.k ? ` · palabra: ${o.k}` : ''}`

  const fila = {
    client_id: clientId,
    name: txt(r.nombre, 80) || correo.split('@')[0],
    email: correo,
    instagram: txt(r.instagram, 80).replace(/^@/, '') || null,
    source: 'Socio IA · formulario',
    producto_interes: 'Socio IA',
    notes: nota,
    pipeline_id: pipeline.id,
    status: etapa,
    utm_source: o.utm_source || 'pagina-inicio',
    utm_medium: o.utm_medium || 'bio',
    utm_campaign: o.utm_campaign || null,
    utm_content: o.utm_content || null,
    custom_fields: { socio_ia: datos },
    last_activity_at: momento,
    updated_at: momento,
  }

  const previo = await buscar(clientId, correo, 'id, notes, status, custom_fields')
  if (previo) {
    const { pipeline_id: _p, status: _s, source: _src, ...cambios } = fila
    cambios.notes = [previo.notes, nota].filter(Boolean).join('\n')
    cambios.custom_fields = { ...(previo.custom_fields || {}), socio_ia: datos }
    // Solo se adelanta de etapa si encaja y venía de una etapa "fría".
    if (encaja && ADELANTABLES.has(previo.status ?? null)) {
      cambios.status = etapa
      if (pipeline.id) cambios.pipeline_id = pipeline.id
    }
    await actualizar(previo.id, cambios)
    return { id: await ficha(clientId, previo.id) }
  }
  return { id: await ficha(clientId, await crear(fila)) }
}

// ── Las comunidades (AI para todo, Filmmaking para todo…) ──────────────────
// Cada una escribe en su perfil, de la lista cerrada (api/_lib/comunidades.js);
// sin `comunidad`, AI para todo, como siempre. Quien entra por una guía en PDF
// va al embudo «Lead magnet»; el resto, a «Página de inicio». Al volver NUNCA
// se le cambia de embudo ni de etapa.
function comunidadDe(b) {
  const c = comunidadPorClave(b.comunidad ?? 'aiparatodo')
  if (!c) throw fallo(400, 'Comunidad desconocida')
  return c
}

// La nota del alta la pone la propia página (por dónde entró, qué leyó, qué
// guía pidió). Lo que no tenga esa forma no entra: esas notas las leen el
// equipo y los agentes, y no son sitio para texto libre de internet.
const NOTA_DE_ALTA = /^(entró por [a-z0-9-]+\/[a-z0-9-]+|leyó news\/[a-z0-9-]+|pidió la guía( [^\n]{1,60})?)$/

// Un tope de altas por hora y comunidad, además del de cada IP: frena que
// alguien rotando IPs llene el CRM de un cliente. En memoria, por proceso.
// Solo cuentan las altas NUEVAS: quien ya está en el CRM y vuelve (una puerta
// por cada «Copiar prompt», cada guía…) no llena nada, y si contara, cualquiera
// podría agotar el tope repitiendo su propio correo y dejar fuera a los demás.
// Las nuevas tienen además su tope por IP y comunidad.
const ALTAS_POR_HORA = Number(process.env.HELM_ALTAS_COMUNIDAD_HORA || 200)
const ALTAS_POR_IP_HORA = Number(process.env.HELM_ALTAS_COMUNIDAD_IP_HORA || 10)
const altasRecientes = new Map()   // clave de la comunidad → [instantes]
function cuentaAlta(clave) {
  const ahoraMs = Date.now()
  const lista = (altasRecientes.get(clave) || []).filter(t => ahoraMs - t < 3_600_000)
  if (lista.length >= ALTAS_POR_HORA) throw fallo(429, 'Ahora mismo hay muchas altas. Prueba en un rato.')
  lista.push(ahoraMs)
  altasRecientes.set(clave, lista)
}

async function miembro(b, { ip } = {}) {
  const c = comunidadDe(b)
  // El campo trampa: oculto en la página, solo lo rellena un bot.
  if (txt(b.website, 200)) throw fallo(400, 'No se ha podido enviar')
  const correo = correoDe(b.email)
  // Los ingresos, solo en las comunidades que los piden (c.ingresos); en las
  // demás no se guardan aunque lleguen.
  const ingresos = c.ingresos ? txt(b.ingresos, 40) : null
  if (c.ingresos && !Object.hasOwn(c.ingresos, ingresos)) throw fallo(400, 'Elige tus ingresos')
  // La profesión: texto libre, o una de las opciones de la comunidad si las da.
  const oficio = c.profesiones ? c.profesiones[Object.hasOwn(c.profesiones, String(b.profesion)) ? b.profesion : ''] : txt(b.profesion, 120)
  if (c.profesiones && !oficio) throw fallo(400, 'Elige a qué te dedicas')
  const nombreEmbudo = b.pipeline === PIPELINE_LEAD_MAGNET ? PIPELINE_LEAD_MAGNET : PIPELINE_INICIO

  const clientId = await perfil(c.perfil)
  const pipeline = await embudo(clientId, nombreEmbudo)
  const etapa = etapaEntrada(pipeline.etapas) || ETAPA_ENTRADA

  const o = origenDe(b.origen)
  const nota = NOTA_DE_ALTA.test(txt(b.nota, 120)) ? txt(b.nota, 120) : ''
  // Las UTM de ESTA entrada quedan también aquí: si la persona ya estaba en el
  // CRM, sus columnas de UTM no se tocan (son las de su primera llegada).
  const utm = Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'].filter(k => o[k]).map(k => [k, o[k]]))
  const datos = { profesion: oficio, ...(ingresos ? { ingresos } : {}), entrada: nota, enviado: ahora(), ...(Object.keys(utm).length ? { utm } : {}) }
  const linea = [c.nombre, nota, `profesión: ${oficio || '—'}`, ingresos && `ingresos: ${c.ingresos[ingresos]}`].filter(Boolean).join(' · ')

  const fila = {
    client_id: clientId,
    name: txt(b.nombre, 80) || correo.split('@')[0],
    email: correo,
    source: c.nombre,
    notes: linea,
    pipeline_id: pipeline.id,
    status: etapa,
    utm_source: o.utm_source || c.clave,
    utm_medium: o.utm_medium || 'comunidad',
    utm_campaign: o.utm_campaign || null,
    utm_content: o.utm_content || null,
    custom_fields: { [c.clave]: datos },
    last_activity_at: ahora(),
    updated_at: ahora(),
  }

  const previo = await buscar(clientId, correo, 'id, name, notes, custom_fields, utm_source, utm_medium, utm_campaign, utm_content')
  if (previo) {
    // Quien ya estaba (un lead del lanzamiento, un formulario…) no pierde nada:
    // como en formularios.js, solo se rellenan los huecos. Su nombre y sus UTM
    // son los de su primera llegada, y de esas UTM cuelga la atribución de los
    // anuncios (api/_lib/ads.js).
    const cambios = {
      notes: sumaNota(previo.notes, linea),
      // Lo que dejó en otra visita (p. ej. los ingresos de cuando se pedían)
      // se queda; lo de esta entrada lo pisa.
      custom_fields: { ...(previo.custom_fields || {}), [c.clave]: { ...(previo.custom_fields?.[c.clave] || {}), ...datos } },
      last_activity_at: ahora(), updated_at: ahora(),
    }
    if (!previo.name) cambios.name = fila.name
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) {
      if (!previo[k] && fila[k]) cambios[k] = fila[k]
    }
    await actualizar(previo.id, cambios)
    return { id: await ficha(clientId, previo.id) }
  }
  if (!rateLimit({ key: `alta:${c.clave}:${ip || 'anon'}`, max: ALTAS_POR_IP_HORA, windowMs: 3_600_000 }).ok) {
    throw fallo(429, 'Ahora mismo hay muchas altas. Prueba en un rato.')
  }
  cuentaAlta(c.clave)
  return { id: await ficha(clientId, await crear(fila)) }
}

// ── HELM Academy: las altas del quiz de la academia ─────────────────────────
// La gente llega de un vídeo de YouTube a la landing (/helm-academy) y de ahí al
// quiz de la academia (academy.helmm.app), donde deja sus datos: nombre, correo,
// teléfono, edad, dónde vive, a qué se dedica y las preguntas de cualificación.
// La academia crea su cuenta gratis y manda el alta aquí desde su servidor, con
// los mismos campos que tenía el formulario de la landing y, si los hay, la guía
// por la que entró (`guia`) y la campaña de la que vino (`origen`). Se guarda en
// el CRM de silvestre, en el embudo «School».
//
// Sigue siendo una acción pública, como cuando la llamaba el navegador: sin
// clave, con la trampa y con sus topes.
//
// A la persona se le dice (en la landing, en el quiz y en su «Tu plan») que
// alguien del equipo le escribe en menos de 24 horas. Esa promesa hay que
// cumplirla, así que aquí queda para el equipo: en la ficha, hasta cuándo hay
// que escribirle (custom_fields.school.contactar_antes y una línea en las
// notas), y un aviso (campana + Telegram) con lo que contó.

// Para qué se le escribe, dicho de él para el equipo: «para ayudarte…» → «para ayudarle…».
const PARA_EL = CONTACTO.para.replace('ayudarte', 'ayudarle')
const LINEA_PROMESA = `HELM Academy · se le dijo que le escribimos en menos de ${CONTACTO.plazo} ${PARA_EL}`

// «viernes, 27 nov, 14:30», en hora de Madrid, que es donde está el equipo.
const cuandoMadrid = (iso) => new Intl.DateTimeFormat('es-ES', {
  timeZone: 'Europe/Madrid', weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
}).format(new Date(iso))

async function avisaContacto(clientId, { nombre, correo, extra }) {
  await notificar(supabase, clientId, {
    tipo: 'lead', nivel: 'info',
    titulo: `HELM Academy: escribe a ${nombre} antes de ${CONTACTO.horas} h`,
    cuerpo: [
      `${nombre}${extra.empresa ? ` (${extra.empresa})` : ''} · ${extra.telefono || 'sin teléfono'} · ${correo}`,
      `Quiere: ${extra.quiero || '—'} · meta: ${extra.ingreso || '—'} · IA: ${extra.usa_ia || '—'}`,
      extra.guia && `Entró por la guía: ${tituloGuia(extra.guia) || extra.guia}`,
      `Se le ha dicho que le escribimos por ${CONTACTO.canal} ${PARA_EL}. Límite: ${cuandoMadrid(extra.contactar_antes)}.`,
    ].filter(Boolean).join('\n'),
    destino: 'crm',
    clave: 'school:contactar',
  })
}

async function school(b, { ip } = {}) {
  if (txt(b.website, 200)) throw fallo(400, 'No se ha podido enviar')
  const correo = correoDe(b.email)
  const nombre = txt(b.nombre, 80)
  if (!nombre) throw fallo(400, 'Dinos cómo te llamas')
  // La guía del vídeo del que viene (?guia= en la landing), si tiene forma de
  // guía. Queda en la ficha: quien le escribe sabe por dónde entró.
  const guia = guiaDe(b.guia)
  // Y la campaña: la landing se la pasa a la academia en el enlace y la academia
  // la manda con el alta. Solo las claves conocidas, recortadas.
  const o = origenDe(b.origen)
  const utm = Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].filter(k => o[k]).map(k => [k, o[k]]))
  // La empresa es opcional en el quiz: si viene, va también a la columna
  // «Empresa» de la ficha.
  const empresa = txt(b.empresa, 120)
  const extra = {
    ...(empresa ? { empresa } : {}),
    dedico: txt(b.dedico, 120),
    quiero: txt(b.quiero, 120),
    ingreso: txt(b.ingreso, 40),
    usa_ia: txt(b.usa_ia, 40),
    edad: txt(b.edad, 12),
    residencia: txt(b.residencia, 120),
    telefono: txt(b.telefono, 40),
    ...(guia ? { guia } : {}),
    ...(Object.keys(utm).length ? { utm } : {}),
    apuntado: ahora(),
  }
  const c = comunidadPorClave('aiparatodo')
  const clientId = await perfil(c.perfil)
  const linea = ['HELM Academy · se apuntó', empresa && `empresa: ${empresa}`, guia && `guía: ${guia}`, extra.dedico && `dedica: ${extra.dedico}`, extra.quiero && `quiere: ${extra.quiero}`, extra.ingreso && `meta: ${extra.ingreso}`, extra.usa_ia && `IA: ${extra.usa_ia}`, extra.residencia && `de ${extra.residencia}`, extra.edad && `${extra.edad} años`].filter(Boolean).join(' · ')
  const previo = await buscar(clientId, correo, 'id, name, company, notes, phone, custom_fields, pipeline_id, status, utm_source, utm_medium, utm_campaign, utm_content')
  // Hasta cuándo hay que escribirle. Si ya se le dio un plazo y no ha vencido,
  // la promesa sigue viva: quien repite el quiz (o un reintento de la academia)
  // no reinicia el reloj ni vuelve a avisar al equipo. Vencido (volvió otro
  // día), plazo y aviso nuevos.
  const antes = previo?.custom_fields?.school?.contactar_antes
  const promesaViva = Boolean(antes && Date.parse(antes) > Date.now())
  extra.contactar_antes = promesaViva ? antes : new Date(Date.now() + CONTACTO.horas * 3_600_000).toISOString()
  // Apuntarse a HELM Academy da el acceso a AI para todo al momento (Alex,
  // 27-oct): para entrar basta con poner este mismo correo. Sin solicitud ni
  // aprobación.
  const acceso = (antes) => ({ ...(antes || {}), acceso: 'aprobado', aprobado_at: antes?.aprobado_at || ahora(), via: antes?.via || 'helm-academy' })
  const [school, inicio] = await Promise.all([embudo(clientId, PIPELINE_SCHOOL), embudo(clientId, PIPELINE_INICIO)])
  const etapa = school.etapas.some(s => s.key === ETAPA_ACCESO_DADO) ? ETAPA_ACCESO_DADO : school.etapas[0]?.key || 'apuntado'

  if (previo) {
    // A School · «Acceso dado» si venía de School, de la página de inicio o de
    // ningún embudo; uno de otro embudo (un cliente) se queda donde está.
    const mover = school.id && (!previo.pipeline_id || previo.pipeline_id === inicio.id || previo.pipeline_id === school.id)
    await actualizar(previo.id, {
      ...(previo.name ? {} : { name: nombre }),
      ...(previo.phone || !extra.telefono ? {} : { phone: extra.telefono }),
      ...(previo.company || !empresa ? {} : { company: empresa }),
      notes: sumaNota(sumaNota(previo.notes, linea), LINEA_PROMESA),
      custom_fields: {
        ...(previo.custom_fields || {}),
        school: { ...(previo.custom_fields?.school || {}), ...extra },
        [c.clave]: acceso(previo.custom_fields?.[c.clave]),
      },
      ...(mover ? { pipeline_id: school.id, status: etapa } : {}),
      // Sus UTM son las de su primera llegada (de ellas cuelga la atribución de
      // los anuncios): solo se rellenan los huecos. Las de esta entrada quedan
      // en custom_fields.school.utm.
      ...Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'].filter(k => !previo[k] && o[k]).map(k => [k, o[k]])),
      last_activity_at: ahora(), updated_at: ahora(),
    })
    if (!promesaViva) await avisaContacto(clientId, { nombre, correo, extra })
    return { ok: true, id: await ficha(clientId, previo.id) }
  }
  if (!rateLimit({ key: `school:${ip || 'anon'}`, max: ALTAS_POR_IP_HORA, windowMs: 3_600_000 }).ok) {
    throw fallo(429, 'Ahora mismo hay muchas altas. Prueba en un rato.')
  }
  cuentaAlta('school')
  const id = await crear({
    client_id: clientId, name: nombre, email: correo,
    ...(extra.telefono ? { phone: extra.telefono } : {}),
    ...(empresa ? { company: empresa } : {}),
    source: 'HELM Academy', notes: `${linea}\n${LINEA_PROMESA}`,
    pipeline_id: school.id, status: etapa,
    deal_value: VALOR_LEAD_SCHOOL,
    // Con campaña, la suya; sin ella, lo de siempre.
    utm_source: o.utm_source || 'helm-academy',
    utm_medium: o.utm_medium || (o.utm_source ? null : 'skool'),
    ...(o.utm_campaign ? { utm_campaign: o.utm_campaign } : {}),
    ...(o.utm_content ? { utm_content: o.utm_content } : {}),
    custom_fields: { school: extra, [c.clave]: acceso(null) },
    last_activity_at: ahora(), updated_at: ahora(),
  })
  await avisaContacto(clientId, { nombre, correo, extra })
  return { ok: true, id: await ficha(clientId, id) }
}

// ── HELM Academy: la iniciación de los alumnos ──────────────────────────────
// Quien compra la formación de HELM rellena antes de su primera sesión uno a uno
// el formulario de iniciación de la academia (academy.helmm.app/iniciacion). La
// academia lo guarda y lo manda aquí desde su servidor. Aquí:
//   · el contacto va al embudo «Alumnos» de silvestre, etapa «Iniciación
//     rellenada» (si ya estaba en Alumnos y más adelante, no retrocede);
//   · las respuestas van al formulario «iniciacion» de Formularios, que es la
//     pestaña que el equipo lee en la ficha;
//   · una actividad en su historial y un aviso (campana + Telegram).
//
// No es pública como las demás: la llama solo la academia, con la clave que
// comparten (ACADEMY_ALUMNOS_SECRETO aquí, ALUMNOS_SECRETO allí). Sin la clave
// no entra nadie en el embudo de los alumnos.
//
// Las preguntas las manda la academia con cada envío (`campos`), y aquí se deja
// el formulario igual que ellas: si allí cambia una pregunta, la ficha la
// enseña sin tocar HELM. El formulario está apagado (active = false): no se
// puede rellenar desde el enlace público de Formularios, solo desde la academia.
//
// La academia reintenta hasta que HELM contesta. Para que un reintento no deje
// dos respuestas iguales, cada envío trae su id (`iniciacion_id`), que queda en
// meta de la respuesta.
const PIPELINE_ALUMNOS = 'Alumnos'
const ETAPA_INICIACION = 'iniciacion'
const FORM_INICIACION = 'iniciacion'
const TIPOS_CAMPO = new Set(['select', 'multi', 'text', 'long'])
const RE_CLAVE_CAMPO = /^[a-z][a-z0-9_]{0,40}$/
const RE_INICIACION_ID = /^[a-f0-9]{16}$/

function claveAcademiaValida(dada) {
  const buena = String(process.env.ACADEMY_ALUMNOS_SECRETO || '')
  if (buena.length < 32) throw fallo(503, 'La entrada de alumnos no está configurada')
  const h = (v) => crypto.createHash('sha256').update(String(v)).digest()
  return crypto.timingSafeEqual(h(dada || ''), h(buena))
}

// Las preguntas tal como las manda la academia, acotadas: forma de campo de
// Formularios (key, type, label, options), sin nada más.
function camposDe(v) {
  if (!Array.isArray(v) || !v.length || v.length > 150) throw fallo(400, 'Faltan las preguntas')
  const vistas = new Set()
  return v.map((c) => {
    const key = txt(c?.key, 41)
    if (!RE_CLAVE_CAMPO.test(key) || vistas.has(key)) throw fallo(400, 'Pregunta no válida')
    vistas.add(key)
    const type = TIPOS_CAMPO.has(c?.type) ? c.type : 'text'
    const options = Array.isArray(c?.options) ? c.options.slice(0, 40).map(o => txt(o, 160)).filter(Boolean) : []
    return { key, type, label: txt(c?.label, 240) || key, ...(options.length ? { options } : {}), required: false }
  })
}

// Las respuestas, solo de las preguntas declaradas; las de opciones, solo con
// opciones que existen.
function respuestasDe(v, campos) {
  const r = v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  const answers = {}
  for (const c of campos) {
    const x = r[c.key]
    if (c.type === 'multi') {
      const lista = (Array.isArray(x) ? x : []).slice(0, 40).map(o => txt(o, 160)).filter(o => o && (!c.options || c.options.includes(o)))
      if (lista.length) answers[c.key] = [...new Set(lista)]
    } else if (c.type === 'select') {
      const o = txt(x, 160)
      if (o && (!c.options || c.options.includes(o))) answers[c.key] = o
    } else {
      const t = txt(x, c.type === 'long' ? 2000 : 600)
      if (t) answers[c.key] = t
    }
  }
  return answers
}

// Para comparar preguntas sin depender del orden de las claves (jsonb lo cambia).
const firmaCampos = (cs) => JSON.stringify((Array.isArray(cs) ? cs : []).map(c => [c?.key, c?.type, c?.label, c?.options || [], Boolean(c?.required)]))

async function formularioIniciacion(clientId, campos, pipelineId) {
  const { data: f } = await supabase.from('helm_forms').select('id, fields')
    .eq('client_id', clientId).eq('slug', FORM_INICIACION).maybeSingle()
  if (f) {
    if (firmaCampos(f.fields) !== firmaCampos(campos)) {
      const { error } = await supabase.from('helm_forms').update({ fields: campos, updated_at: ahora() }).eq('id', f.id)
      if (error) console.warn('[leads] formulario de iniciación', error.message)
    }
    return f.id
  }
  const { data, error } = await supabase.from('helm_forms').insert({
    client_id: clientId, slug: FORM_INICIACION, title: 'Iniciación de alumnos',
    description: 'Lo rellena quien compra la formación, en academy.helmm.app/iniciacion. Aquí solo se leen las respuestas.',
    fields: campos, active: false, pipeline_id: pipelineId, stage_key: ETAPA_INICIACION,
  }).select('id').single()
  if (error) { console.warn('[leads] formulario de iniciación', error.message); return null }
  return data.id
}

// Lo primero que mira el equipo, en una línea (notas, historial y aviso).
const resumenIniciacion = (a) => [
  a.tipo_negocio, a.facturacion && `factura ${a.facturacion}`, a.horas_dia && `${a.horas_dia} al día`,
  a.prioridad && `empieza por ${a.prioridad}`, a.objetivo_2_semanas && `a las 2 semanas: ${a.objetivo_2_semanas}`,
].filter(Boolean).join(' · ')

async function alumno(b, { req } = {}) {
  if (!claveAcademiaValida(req?.headers?.['x-academia-secreto'])) throw fallo(403, 'No permitido')
  const correo = correoDe(b.email)
  const nombre = txt(b.nombre, 80)
  if (!nombre) throw fallo(400, 'Falta el nombre')
  const iniciacionId = RE_INICIACION_ID.test(String(b.iniciacion_id || '')) ? String(b.iniciacion_id) : null
  if (!iniciacionId) throw fallo(400, 'Falta el id del envío')
  const campos = camposDe(b.campos)
  const answers = respuestasDe(b.respuestas, campos)
  const telefono = txt(b.telefono, 40)
  const negocio = txt(b.negocio, 120)
  const redes = txt(b.redes, 200)

  const clientId = await perfil()
  const alumnos = await embudo(clientId, PIPELINE_ALUMNOS)
  if (!alumnos.id) console.warn('[leads] falta el embudo', PIPELINE_ALUMNOS)
  const claves = alumnos.etapas.map(s => s.key)
  const etapa = claves.includes(ETAPA_INICIACION) ? ETAPA_INICIACION : claves[0] || ETAPA_INICIACION
  const resumen = resumenIniciacion(answers)
  const linea = ['HELM Academy · rellenó la iniciación', negocio && `negocio: ${negocio}`, resumen].filter(Boolean).join(' · ')
  const extra = { enviado: ahora(), id: iniciacionId, ...(negocio ? { negocio } : {}), ...(redes ? { redes } : {}), ...(resumen ? { resumen } : {}) }

  const previo = await buscar(clientId, correo, 'id, name, company, notes, phone, custom_fields, pipeline_id, status')
  let id
  if (previo) {
    // A Alumnos, en «Iniciación rellenada». Quien ya está en Alumnos y más
    // adelante (en sus sesiones, en la formación) no retrocede.
    const yaAlumno = alumnos.id && previo.pipeline_id === alumnos.id
    const atras = yaAlumno && claves.indexOf(previo.status) > claves.indexOf(etapa)
    await actualizar(previo.id, {
      ...(previo.name ? {} : { name: nombre }),
      ...(previo.phone || !telefono ? {} : { phone: telefono }),
      ...(previo.company || !negocio ? {} : { company: negocio }),
      notes: sumaNota(previo.notes, linea),
      custom_fields: { ...(previo.custom_fields || {}), iniciacion: extra },
      ...(alumnos.id && !atras ? { pipeline_id: alumnos.id, status: etapa } : {}),
      last_activity_at: ahora(), updated_at: ahora(),
    })
    id = previo.id
  } else {
    id = await crear({
      client_id: clientId, name: nombre, email: correo,
      ...(telefono ? { phone: telefono } : {}),
      ...(negocio ? { company: negocio } : {}),
      source: 'HELM Academy · Iniciación', notes: linea,
      ...(alumnos.id ? { pipeline_id: alumnos.id, status: etapa } : {}),
      utm_source: 'helm-academy', utm_medium: 'iniciacion',
      custom_fields: { iniciacion: extra },
      last_activity_at: ahora(), updated_at: ahora(),
    })
  }

  // Si este envío ya había llegado (un reintento de la academia), no se repite
  // ni la respuesta, ni la actividad, ni el aviso.
  const formId = await formularioIniciacion(clientId, campos, alumnos.id)
  if (formId) {
    const { data: ya } = await supabase.from('helm_form_responses').select('id')
      .eq('form_id', formId).eq('meta->>iniciacion_id', iniciacionId).limit(1)
    if (ya?.length) return { ok: true, repetido: true }
    const { error } = await supabase.from('helm_form_responses').insert({
      client_id: clientId, form_id: formId, contact_id: id,
      respondent: `${nombre} <${correo}>`, answers,
      meta: { iniciacion_id: iniciacionId, origen: 'academy.helmm.app/iniciacion', ...(redes ? { redes } : {}) },
    })
    if (error) console.warn('[leads] respuesta de iniciación', error.message)
  }
  const { error: errAct } = await supabase.from('crm_activities').insert({
    client_id: clientId, contact_id: id, type: 'note',
    title: 'Rellenó el formulario de iniciación',
    description: [resumen, 'Las respuestas, en la pestaña «Iniciación de alumnos» de la ficha.'].filter(Boolean).join('\n'),
    performed_by: 'HELM Academy · Iniciación', performed_at: ahora(),
  })
  if (errAct) console.warn('[leads] actividad de iniciación', errAct.message)
  await notificar(supabase, clientId, {
    tipo: 'lead', nivel: 'info',
    titulo: `Alumno nuevo: ${nombre} ha rellenado la iniciación`,
    cuerpo: [
      `${nombre}${negocio ? ` (${negocio})` : ''} · ${telefono || 'sin teléfono'} · ${correo}`,
      resumen,
      'Sus respuestas están en su ficha del CRM, embudo «Alumnos».',
    ].filter(Boolean).join('\n'),
    destino: 'crm',
    clave: 'alumnos:iniciacion',
  })
  return { ok: true }
}

// ── AI para todo: acceso con aprobación ─────────────────────────────────────
// Desde el 22-10-2026 el acceso a AI para todo no es automático: se solicita
// (nombre y correo) y lo aprueba Alex a quien ya está en HELM Academy (el
// Skool). El estado vive en el propio contacto, en custom_fields.<clave>.acceso
// ('pendiente' | 'aprobado' | 'rechazado'): así el panel lo ve como un lead más
// y no hace falta otra tabla. Mientras no está aprobado no se devuelve ficha,
// así que la puerta del navegador no se abre.
const estadoAcceso = (contacto, clave) => contacto?.custom_fields?.[clave]?.acceso || null

async function solicitarAcceso(b, { ip } = {}) {
  // El campo trampa, como en las altas: oculto, solo lo rellena un bot.
  if (txt(b.website, 200)) throw fallo(400, 'No se ha podido enviar')
  const c = comunidadDe(b)
  const correo = correoDe(b.email)
  const nombre = txt(b.nombre, 80)
  if (!nombre) throw fallo(400, 'Dinos cómo te llamas')

  const clientId = await perfil(c.perfil)
  const previo = await buscar(clientId, correo, 'id, name, notes, custom_fields, pipeline_id, status')
  // Si ya está aprobado, entra directo: volver a pedir acceso no lo echa.
  if (estadoAcceso(previo, c.clave) === 'aprobado') {
    return { estado: 'aprobado', id: await ficha(clientId, previo.id) }
  }

  const yaPendiente = estadoAcceso(previo, c.clave) === 'pendiente'
  const datos = { ...(previo?.custom_fields?.[c.clave] || {}), acceso: 'pendiente', solicitado: ahora() }
  const linea = `${c.nombre} · pidió acceso`

  // La solicitud va a School, el embudo de HELM Academy (Alex: «no vienen de la
  // página de inicio»), en «Pidió acceso». Un contacto que ya estaba solo se
  // mueve si venía de la página de inicio, de ningún embudo o del propio School:
  // uno de otro embudo (un cliente, un lead magnet) se queda donde está.
  const [school, inicio] = await Promise.all([embudo(clientId, PIPELINE_SCHOOL), embudo(clientId, PIPELINE_INICIO)])
  const etapaSchool = school.etapas.some(s => s.key === ETAPA_PIDIO_ACCESO) ? ETAPA_PIDIO_ACCESO : school.etapas[0]?.key || 'apuntado'

  if (previo) {
    const mover = school.id && previo.status !== 'acceso_dado'
      && (!previo.pipeline_id || previo.pipeline_id === inicio.id || previo.pipeline_id === school.id)
    await actualizar(previo.id, {
      custom_fields: { ...(previo.custom_fields || {}), [c.clave]: datos },
      notes: sumaNota(previo.notes, linea),
      ...(mover ? { pipeline_id: school.id, status: etapaSchool } : {}),
      last_activity_at: ahora(), updated_at: ahora(),
    })
  } else {
    if (!rateLimit({ key: `acceso:${c.clave}:${ip || 'anon'}`, max: ALTAS_POR_IP_HORA, windowMs: 3_600_000 }).ok) {
      throw fallo(429, 'Ahora mismo hay muchas solicitudes. Prueba en un rato.')
    }
    cuentaAlta(c.clave)
    // Sin School en el perfil, a la página de inicio, como antes.
    const pipeline = school.id ? school : inicio
    const etapa = school.id
      ? etapaSchool
      : etapaEntrada(pipeline.etapas) || ETAPA_ENTRADA
    await crear({
      client_id: clientId, name: nombre || correo.split('@')[0], email: correo,
      source: `${c.nombre} · acceso`, notes: linea,
      pipeline_id: pipeline.id, status: etapa,
      utm_source: c.clave, utm_medium: 'acceso',
      custom_fields: { [c.clave]: datos },
      last_activity_at: ahora(), updated_at: ahora(),
    })
  }

  // Aviso a Alex (campana del panel + Telegram), solo cuando la solicitud es
  // nueva: si recarga o reintenta, no se repite.
  if (!yaPendiente) {
    await notificar(supabase, clientId, {
      tipo: 'lead', nivel: 'info',
      titulo: `Acceso a ${c.nombre}: ${nombre}`,
      cuerpo: `${nombre} (${correo}) pide acceso. Apruébalo en Perfiles → Accesos cuando se haya unido a HELM Academy.`,
      clave: `acceso:${c.clave}`,
    })
  }
  return { estado: 'pendiente' }
}

async function comprobarAcceso(b) {
  const c = comunidadDe(b)
  const correo = correoDe(b.email)
  const clientId = await perfil(c.perfil)
  const previo = await buscar(clientId, correo, 'id, custom_fields')
  if (estadoAcceso(previo, c.clave) === 'aprobado') return { estado: 'aprobado', id: await ficha(clientId, previo.id) }
  // No se distingue 'pendiente' de 'no lo pidió nunca': responder distinto
  // dejaría sondear qué correos están en el CRM. Mientras no esté aprobado, para
  // quien pregunta es 'pendiente'.
  return { estado: 'pendiente' }
}

// ── Primer paso del diagnóstico y del formulario de valor ───────────────────
// El lead existe en cuanto pasa la puerta, aunque abandone a la tercera
// pregunta. Si el email ya está, se reutiliza la ficha: quien repite es la
// misma persona, no un lead nuevo.
async function puerta(b) {
  const landing = DOS_PASOS[b.landing] ? b.landing : null
  if (!landing) throw fallo(400, 'Landing desconocida')
  const correo = correoDe(b.email)
  const nombre = txt(b.nombre, 120)
  const telefono = txt(b.telefono, 40)
  if (!nombre) throw fallo(400, 'Dinos cómo te llamas')
  const o = origenDe(b.origen)
  // El CRM tiene columnas propias para las UTM y la vista de Ventas filtra
  // por ellas: dejarlas solo dentro del jsonb las escondería.
  const utm = {
    utm_source: o.utm_source || null,
    utm_medium: o.utm_medium || null,
    utm_campaign: o.utm_campaign || null,
    utm_content: o.utm_content || null,
  }
  const clientId = await perfil()
  const previo = await buscar(clientId, correo)

  if (landing === 'primermapa') {
    if (previo) {
      await actualizar(previo.id, { name: nombre, phone: telefono, updated_at: ahora() })
      return { id: await ficha(clientId, previo.id) }
    }
    return {
      id: await ficha(clientId, await crear({
        client_id: clientId, name: nombre, email: correo, phone: telefono, whatsapp: telefono,
        source: 'Diagnóstico operativo', status: 'lead', tags: ['primermapa'],
        notes: 'Empezó el diagnóstico operativo. Aún sin terminar.', ...utm,
      })),
    }
  }

  // Silvestre IA · formulario de valor. La P5 pide "Instagram o web" en un
  // solo campo, pero el CRM tiene columna para cada cosa.
  const dato = txt(b.web, 300)
  const esInstagram = dato.startsWith('@') || /instagram\.com/i.test(dato)
  const base = {
    name: nombre,
    company: txt(b.empresa, 200),
    phone: telefono,
    whatsapp: telefono,
    country: txt(b.pais, 8) || null,
    website: esInstagram ? '' : dato,
    instagram: esInstagram ? dato : '',
    ...utm,
    updated_at: ahora(),
  }
  if (previo) {
    await actualizar(previo.id, base)
    return { id: await ficha(clientId, previo.id) }
  }
  return {
    id: await ficha(clientId, await crear({
      ...base, client_id: clientId, email: correo,
      source: 'Formulario de valor · Silvestre IA', status: 'lead', tags: ['silvestreai-valor'],
      notes: 'Empezó el formulario de valor. Aún sin terminar.',
    })),
  }
}

// ── Último paso: el informe, la respuesta en Formularios y la actividad ─────
// El informe y la calificación los calcula la página (son sus preguntas y su
// cálculo); aquí se acotan y se guardan, y solo en la ficha de quien pasó la
// puerta.
async function completar(b) {
  const cfg = DOS_PASOS[b.landing]
  if (!cfg) throw fallo(400, 'Landing desconocida')
  const clientId = await perfil()
  const datos = jsonAcotado(b.ficha)
  if (!datos) throw fallo(400, 'Faltan las respuestas')
  const contacto = await contactoDeLaFicha(b.id, clientId, 'id, custom_fields')

  const c = b.contacto && typeof b.contacto === 'object' ? b.contacto : {}
  const valor = c.deal_value == null ? NaN : Number(c.deal_value)
  const patch = {
    notes: txt(c.notes, 20_000) || null,
    deal_value: Number.isFinite(valor) && valor >= 0 ? Math.round(valor) : null,
    status: cfg.estados.includes(c.status) ? c.status : 'lead',
    tags: (Array.isArray(c.tags) ? c.tags : []).slice(0, 8).map(t => txt(t, 60)).filter(Boolean),
    // Se suma a lo que ya tuviera la ficha: quien vino antes por otra landing
    // conserva lo suyo.
    custom_fields: { ...(contacto.custom_fields || {}), [cfg.clave]: datos },
    updated_at: ahora(),
    last_activity_at: ahora(),
  }
  if ('website' in c) patch.website = txt(c.website, 300)
  await actualizar(contacto.id, patch)

  // La respuesta en el plugin Formularios, que es donde el comercial la lee.
  // Si el formulario no existe en el perfil no se guarda aquí, pero el lead sí.
  const formSlug = txt(b.form, 60)
  const { data: form } = cfg.form.test(formSlug)
    ? await supabase.from('helm_forms').select('id, fields')
      .eq('client_id', clientId).eq('slug', formSlug).maybeSingle()
    : { data: null }
  if (form) {
    // Solo las claves que el formulario declara, como en api/formularios.js.
    const claves = new Set((form.fields || []).map(f => f.key))
    const entrada = b.respuestas && typeof b.respuestas === 'object' ? b.respuestas : {}
    const answers = {}
    for (const [k, v] of Object.entries(entrada)) if (claves.has(k)) answers[k] = txt(v, 1000)
    const { error } = await supabase.from('helm_form_responses').insert({
      client_id: clientId,
      form_id: form.id,
      contact_id: contacto.id,
      respondent: txt(b.respondent, 300),
      answers,
      meta: jsonAcotado(b.meta, 5_000) || {},
    })
    if (error) console.warn('[leads] respuesta', error.message)
  } else console.warn('[leads] falta el formulario', formSlug)

  // La actividad es lo que hace que el lead aparezca en el timeline. Que falle
  // no puede tirar abajo el guardado.
  const a = b.actividad && typeof b.actividad === 'object' ? b.actividad : {}
  const { error: errAct } = await supabase.from('crm_activities').insert({
    client_id: clientId,
    contact_id: contacto.id,
    type: 'note',
    title: txt(a.title, 200),
    description: txt(a.description, 2000),
    performed_by: cfg.por,
    performed_at: ahora(),
  })
  if (errAct) console.warn('[leads] actividad', errAct.message)
  return { ok: true }
}

// ── Una línea fija en la ficha ───────────────────────────────────────────────
async function nota(b) {
  const linea = txt(b.texto, 200)
  // Las líneas de las landings de silvestre (sin `comunidad`, o desde AI para
  // todo), o las de la comunidad que la pide, en su perfil.
  const c = b.comunidad == null ? null : comunidadDe(b)
  const enSilvestre = !c || c.perfil === PERFIL_SLUG
  const cfg = enSilvestre ? (Object.hasOwn(NOTAS, linea) ? NOTAS[linea] : null) : (c.notas.includes(linea) ? {} : null)
  if (!cfg) throw fallo(400, 'Nota no permitida')
  const clientId = await perfil(enSilvestre ? PERFIL_SLUG : c.perfil)
  const contacto = await contactoDeLaFicha(b.id, clientId, 'id, notes')
  const notas = sumaNota(contacto.notes, linea)
  if (notas === contacto.notes && !cfg.status) return { ok: true }
  await actualizar(contacto.id, {
    notes: notas,
    ...(cfg.status ? { status: cfg.status } : {}),
    last_activity_at: ahora(),
    updated_at: ahora(),
  })
  return { ok: true }
}

const ACCIONES = { masterclass, socio, miembro, puerta, completar, nota, school, alumno, 'solicitar-acceso': solicitarAcceso, 'comprobar-acceso': comprobarAcceso }

export default async function handler(req, res) {
  applyCors(req, res)
  if (req.method === 'OPTIONS') return res.status(204).end()

  const ip = getClientIp(req)
  const gate = rateLimit({ key: `leads:${ip || 'anon'}`, max: 30, windowMs: 60_000 })
  if (!gate.ok) {
    res.setHeader('Retry-After', String(gate.retryAfter || 60))
    return res.status(429).json({ error: 'Demasiados envíos seguidos. Espera un minuto.' })
  }

  try {
    const action = req.query.action
    if (req.method === 'GET' && action === 'apuntados') return res.status(200).json(await apuntados(req.query))
    if (req.method === 'POST' && ACCIONES[action]) {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
      return res.status(200).json(await ACCIONES[action](body, { ip, req }))
    }
    return res.status(405).json({ error: 'Método no permitido' })
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message })
    console.error('[leads]', err)
    return res.status(500).json({ error: 'No he podido guardarte. Prueba en un minuto.' })
  }
}
