// HELM — cómo nace un perfil, en un solo sitio.
//
// Un perfil se crea por dos caminos: desde el panel («Nuevo perfil»,
// createProfile en lib.js, que escribe por la pasarela) y desde el servidor
// (crearPerfil en api/perfiles.js, al convertir un alta pública en
// api/onboarding.js). Los dos sacan de aquí la URL, la fila de `clients` y el
// pipeline con el que arranca, para que no haya dos copias que se separen.
//
// Módulo puro, sin Supabase ni nada del navegador: lo importa también el
// servidor.

// La URL de un perfil: minúsculas, cifras y guiones, de 3 a 40.
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/

export function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '')
}

// Las rutas de la web que van antes de /:slug (src/main.jsx y los rewrites de
// vercel.json): un perfil con una de estas URLs no se abriría nunca.
export const RUTAS_DE_LA_WEB = new Set([
  'api', 'assets', 'admin', 'login', 'registro', 'web', 'plataforma', 'usersadmin', 'primermap',
  'f', 'd', 'c', 'alta', 'silvestreai', 'paginainicio', 'clase', 'empresas', 'socio', 'aiparatodo',
  'filmmakingparatodo', 'filmakingparatodo', 'detrasdecamara', 'nonegociables', 'gracias',
  'privacidad', 'aviso-legal', 'agents',
])

// Las etapas con las que nace un perfil y cualquier pipeline nuevo: las 14 de
// «Lead magnet» (antes «School», de HELM Academy), que desde el 6-dic-2026
// llevan todos los pipelines de los clientes de Silvestre AI (Alex). Las claves
// no se cambian: otros sitios las escriben tal cual —`lead` los formularios y
// la hoja, `llamada_agendada` los formularios con reserva, `won` Stripe, la hoja
// y Telegram (y el reporte del día la cuenta como venta), `lost` la importación
// de Stripe—. El CRM (crm/pipeline.js) las reexporta y las enseña como pipeline
// virtual mientras el perfil no tenga ninguna fila en crm_pipelines.
export const DEFAULT_STAGES = [
  { key: 'acceso_dado', label: 'Acceso dado Skool', tone: '' },
  { key: 'lead', label: 'Lead magnet', tone: '' },
  { key: 'contactado', label: '1 Contactado', tone: 'cyan' },
  { key: 'contactado_2', label: '2 Contactado', tone: 'violet' },
  { key: 'contactado_3', label: '3 Contactado', tone: 'amber' },
  { key: 'interesado', label: 'Interesados', tone: 'green' },
  { key: 'llamada_agendada', label: 'Agendado', tone: 'green' },
  { key: 'reagendar', label: 'Reagendar', tone: 'red' },
  { key: 'seguimiento', label: '1 Seguimiento', tone: 'violet' },
  { key: 'seguimiento_2', label: '2 Seguimiento', tone: 'amber' },
  { key: 'seguimiento_3', label: '3 Seguimiento', tone: 'red' },
  { key: 'won', label: 'Cerrado', tone: 'green' },
  { key: 'onboarding', label: 'Onboarding', tone: 'green' },
  { key: 'lost', label: 'Descartado', tone: 'red' },
]

// Las subetapas, también las de «Lead magnet».
const LLAMADAS = (segunda) => [
  { key: 'sub', label: '2 CALL + WHTS' }, { key: 'sub_2', label: segunda[0] }, { key: 'sub_3', label: segunda[1] },
]
export const DEFAULT_SUBSTAGES = {
  contactado: LLAMADAS(['1call', 'WHTS']),
  contactado_2: LLAMADAS(['WHTS', 'CALL']),
  contactado_3: LLAMADAS(['WHTS', 'CALL']),
  interesado: [
    { key: 'sub', label: 'hot 1 día' }, { key: 'sub_2', label: '2 días' },
    { key: 'sub_3', label: '3 días' }, { key: 'sub_4', label: '6 días' },
  ],
  won: [
    { key: 'sub', label: 'full pay' }, { key: 'sub_2', label: 'sin cobrar' }, { key: 'sub_3', label: 'cobrado parcialmente' },
  ],
  onboarding: [{ key: 'sub', label: 'sin hacer' }, { key: 'sub_2', label: 'hecho' }],
  lost: [
    { key: 'sub', label: 'número mal' }, { key: 'sub_2', label: 'se enfrió' }, { key: 'sub_3', label: 'ya solucionado con otro' },
    { key: 'sub_4', label: 'realmente no interesado' }, { key: 'sub_5', label: 'no contesta' },
  ],
}

/** La fila de `clients` de un perfil nuevo (sin la agencia: la pone quien lo crea). */
export function filaPerfilNuevo({ slug, name, clientType = 'growth', primaryColor = null }) {
  const fila = { slug, name, client_type: clientType, active: true, is_demo: false }
  if (primaryColor) fila.primary_color = primaryColor
  return fila
}

/** La fila de crm_pipelines con la que arranca ese perfil. */
export const pipelineInicial = (clientId) => ({
  client_id: clientId, name: 'Pipeline', is_default: true,
  stages: DEFAULT_STAGES, substages: DEFAULT_SUBSTAGES,
})
