// HELM — shell principal. Marca propia (no APEX). Limpio, claro, simple.
// Se monta en /admin. Gestiona un perfil (cliente) a la vez, con selector arriba.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { LayoutDashboard, Users, TrendingUp, Wallet, Link2, Settings, Plus, Rocket, Menu, X, Package, UserCog, PhoneCall, Layers, CalendarClock, BookOpen, FileText, Receipt, ShieldCheck, Bot, Sunrise, LayoutGrid, LogOut, Target, Radar, Megaphone, BarChart3, Mail, Factory, Briefcase, Clapperboard, Share2, Instagram as IconoInstagram, Youtube as IconoYoutube, CheckSquare, ClipboardList, MapPinned, ShipWheel } from 'lucide-react'
import { listClients, createProfile, slugify, usersApi, brandOf, perfilApi, creditosApi } from './lib'
import { productoActual, seccionDelProducto, seccionSiempre } from './producto'
import { Modal, Field, Input, Tabs } from './ui'
import Guia from './Guia'
import CambiarPassword from './CambiarPassword'
import Perfiles from './Perfiles'
import { esPropio, agenciaDeSesion } from './perfilesPropios'
import Notificaciones from './Notificaciones'
import Informe from './views/Informe'
import Metricas from './views/Metricas'
import Onboarding from './views/Onboarding'
import BusinessScaling from './views/BusinessScaling'
import Agentes from './views/Agentes'
import MiDia from './views/MiDia'
import RadarView from './views/Radar.jsx'
import Fabrica from './views/Fabrica.jsx'
import Ads from './views/Ads.jsx'
import Reels from './views/Reels.jsx'
import Redes from './views/Redes.jsx'
import Llamadas from './views/Llamadas'
import Crm from './views/Crm'
import EmailMarketing from './views/EmailMarketing.jsx'
import Servicios from './views/Servicios'
import Documentos from './views/Documentos'
import Gastos from './views/Gastos'
import Equipo from './views/Equipo'
import AdminComercial from './views/AdminComercial'
import Instagram from './views/Instagram'
import Youtube from './views/Youtube'
import Cinta from './Cinta'
import Ventas from './views/Ventas'
import Finanzas from './views/Finanzas'
import Enlaces from './views/Enlaces'
import Secciones from './views/Secciones'
import Fiscal from './views/Fiscal'
import Copiloto from './views/Copiloto'
import Ajustes from './views/Ajustes'
import { PLUGINS, PLUGIN_MAP } from './plugins/registry'
import { loadPermisos, puedeVer, puedeVerFacturacion, accesoTotal, DEFAULT_VISIBLE, DEFAULT_MATRIX, loadSecciones, saveSecciones, seccionEncendida, esOptIn } from './permisos'
import { useHelmTheme, acentoDe } from './theme'
import { AvisoSinSaldo } from './Creditos'
import './theme.css'

// Secciones privadas: solo las ve el perfil cuyo slug se indica.
const PRIVADAS = { radar: 'silvestre' }

// Secciones solo para quien MANDA en el perfil (plataforma, administrador de la
// agencia, nivel propietario/admin o dueño), pase lo que pase en los permisos
// por rol: un comercial no debe ver los números de sus compañeros. El servidor
// lo vuelve a exigir (mandaEnPerfil en api/_lib/access.js).
const SOLO_ADMIN = new Set(['comercial'])

const NAV = [
  // El avatar de ventas (antes «Avatar del cliente», con entrada propia) vive
  // ahora dentro del Informe, en su pestaña: es otra forma de mirar el negocio.
  { key: 'informe', tono: 'oro', label: 'Informe', icon: LayoutDashboard, title: 'Informe', sub: 'Resumen del negocio', C: Informe },
  { key: 'onboarding', tono: 'azul', label: 'Onboarding', icon: Rocket, title: 'Onboarding', sub: 'Alimenta a tu IA y trae tu sistema', C: Onboarding },
  // Business Scaling (8-dic-2026): «El Método Business Scaling · por Laurent
  // Behot», la formación de Laurent clase a clase con Laurent A.I. Va justo
  // debajo de Onboarding en el menú (Conocimiento). api/scaling.js.
  { key: 'scaling', tono: 'azul', label: 'Business Scaling', icon: ShipWheel, title: 'Business Scaling', sub: 'El Método Business Scaling · por Laurent Behot', C: BusinessScaling },
  { key: 'crm', tono: 'azul', label: 'CRM', icon: Users, title: 'CRM', sub: 'Tus contactos y pipeline', C: Crm },
  // Email marketing: campañas de correo al CRM por la cuenta de Resend del
  // perfil. Va detrás del CRM porque es de donde sale su audiencia.
  { key: 'email', tono: 'azul', label: 'Email marketing', icon: Mail, title: 'Email marketing', sub: 'Campañas de correo a tus contactos, con sus bajas', C: EmailMarketing },
  // Radar: privado, solo para el perfil silvestre (se gatea por slug en `puede`).
  { key: 'radar', tono: 'rojo', label: 'Radar', icon: Radar, title: 'Radar', sub: 'Tecnología e ideas nuevas para investigar', C: RadarView },
  { key: 'servicios', tono: 'oro', label: 'Servicios', icon: Package, title: 'Servicios', sub: 'El catálogo que lo conecta todo', C: Servicios },
  { key: 'documentos', tono: 'oro', label: 'Documentos', icon: FileText, title: 'Documentos', sub: 'Facturas, presupuestos y material comercial', C: Documentos },
  { key: 'gastos', tono: 'oro', label: 'Gastos', icon: Receipt, title: 'Gastos', sub: 'Facturas de compra, con captura por IA', C: Gastos },
  { key: 'equipo', tono: 'azul', label: 'Equipo', icon: UserCog, title: 'Equipo y perfiles', sub: 'Quién es quién, cómo se le paga y su contrato', C: Equipo },
  // Administración comercial: el Ranking de Equipo al detalle (contactos por
  // día, llamadas, demos, ventas y conversión de cada comercial). Solo la ve
  // quien manda en el perfil (SOLO_ADMIN, abajo); api/comercial.js lo exige.
  { key: 'comercial', tono: 'azul', label: 'Admin. comercial', icon: Briefcase, title: 'Administración comercial', sub: 'La actividad del CRM de cada comercial, día a día', C: AdminComercial },
  { key: 'ventas', tono: 'oro', label: 'Ventas', icon: TrendingUp, title: 'Ventas', sub: 'Reporte de ventas', C: Ventas },
  // Diario se retiró (21-nov-2026): lo cubre Administración comercial. La vista
  // (views/Diario.jsx) y la tabla reports siguen, porque Admin. comercial lee reports.events.
  { key: 'finanzas', tono: 'oro', label: 'Finanzas', icon: Wallet, title: 'Finanzas', sub: 'Ingresos, gastos y balance', C: Finanzas },
  // El Chat se retiró: los guiones y el copy se piden a Claude por el conector
  // (api/mcp). api/chat.js sigue vivo porque lo usan Telegram, el Copiloto
  // Fiscal y la Biblioteca.
  // Agentes ocupa el sitio de Guiones, que se retiró: los guiones los escribe
  // ahora Claude con los creadores de referencia del perfil. La CLAVE sigue
  // siendo 'contenido' a propósito: es la que está guardada en los permisos y
  // las secciones activas de cada perfil, así que quien veía Guiones ve Agentes.
  // Edición (el puesto del editor de vídeo) se retiró del panel.
  // Mi día: los rituales diarios con la IA (priorizar, preparar reuniones,
  // cerrar el día). Va el primero de su rama: es lo que se abre cada mañana.
  { key: 'dia', tono: 'rojo', label: 'Mi día', icon: Sunrise, title: 'Mi día', sub: 'Tus rituales diarios con la IA', C: MiDia },
  // Noticias: las tres del día de IA y ciberseguridad. Al encenderla, su agente
  // las busca cada mañana, salvo en los perfiles a demanda (brevesADemanda en
  // api/_lib/noticias-perfiles.js), que solo buscan al pulsar «Buscar ahora».
  // Nace apagada: solo la quiere quien hace contenido de eso.
  // Noticias se retiró del menú (Alex, 21-nov-2026). Sus datos se quedan en la base.
  { key: 'contenido', tono: 'rojo', label: 'Agentes', icon: Bot, title: 'Agentes', sub: 'Tus agentes de IA y los creadores que estudian', C: Agentes },
  // Roadmap semestral: el plan de contenido+ads a seis meses (mes → semana → día).
  // Fase 1: muestra la estructura compartida; la Fase 2 la rellena un agente por cliente.
  // Roadmap se retiró del menú (Alex, 21-nov-2026). Sus datos se quedan en la base.
  // Reels: publicar en la cuenta de Instagram del perfil, los publicados con
  // sus métricas, y la cola de reels de prueba y sus 5 variantes (api/reels.js).
  { key: 'reels', tono: 'rojo', label: 'Reels', icon: Clapperboard, title: 'Reels', sub: 'Publica, mide y multiplica en reels de prueba lo que funciona', C: Reels },
  // Redes: conectar X, YouTube, TikTok y LinkedIn y publicar en ellas los mismos
  // reels que van a Instagram (api/redes.js).
  { key: 'redes', tono: 'rojo', label: 'Redes', icon: Share2, title: 'Redes', sub: 'X, YouTube Shorts, TikTok y LinkedIn: conecta las cuentas y publica tus reels', C: Redes },
  { key: 'ads', tono: 'rojo', label: 'Ads', icon: Megaphone, title: 'Ads', sub: 'Métricas de tus anuncios y estudio de la Ads Library', C: Ads },
  // Informe de contenido: lo que pasó con lo publicado. Nace encendida en todos
  // los perfiles: sin Instagram conectado enseña lo que trae y cómo pedirlo.
  { key: 'metricas', tono: 'rojo', label: 'Informe de contenido', icon: BarChart3, title: 'Informe de contenido', sub: 'Qué ha funcionado en Instagram y qué repetir', C: Metricas },
  { key: 'llamadas', tono: 'azul', label: 'Llamadas', icon: PhoneCall, title: 'Llamadas', sub: 'Tu agenda y lo que se habló en cada llamada', C: Llamadas },
  { key: 'enlaces', tono: 'plata', label: 'Enlaces', icon: Link2, title: 'Enlaces', sub: 'Las URLs del negocio, a mano', C: Enlaces },
  // Archivos se retiró: los archivos del negocio se llevan en Drive.
  { key: 'fiscal', tono: 'oro', label: 'Fiscal', icon: CalendarClock, title: 'Fiscal', sub: 'Plazos y modelos de tus clientes', C: Fiscal },
  { key: 'copiloto', tono: 'oro', label: 'Copiloto Fiscal', icon: ShieldCheck, title: 'Copiloto Fiscal', sub: 'Pregúntale por plazos, clientes y avisos', C: Copiloto },
  // Los apartados de Contenido (6-dic-2026): Instagram y YouTube juntan lo que
  // antes estaba en Reels, Informe de contenido, Radar, Redes y dentro de
  // Agentes. Se ven si se ve alguna de las secciones de las que tiran
  // (`permisos`), y cada pestaña respeta la suya.
  { key: 'instagram', tono: 'rojo', label: 'Instagram', icon: IconoInstagram, title: 'Instagram', sub: 'Reels, reels de prueba, edición, estudio de guiones, competencia, portadas e informe', C: Instagram, permisos: ['reels', 'contenido', 'metricas'] },
  { key: 'youtube', tono: 'rojo', label: 'YouTube', icon: IconoYoutube, title: 'YouTube', sub: 'Radar de ideas, publicar Shorts y edición', C: Youtube, permisos: ['radar', 'redes', 'contenido'] },
  { key: 'secciones', tono: 'plata', label: 'Secciones', icon: Layers, title: 'Secciones', sub: 'Qué partes del panel usa este negocio', C: Secciones },
  { key: 'ajustes', tono: 'plata', label: 'Ajustes', icon: Settings, title: 'Ajustes', sub: 'Integraciones y IA de este perfil', C: Ajustes },
]

// Lo que el negocio puede encender y apagar en Secciones: el menú y, detrás del
// Informe, el avatar de ventas. El avatar no tiene recuadro propio (es una
// pestaña del Informe), pero sigue siendo una sección normal: nace encendida, y
// el negocio que lo apagó cuando tenía entrada en el menú tiene que poder
// volver a encenderlo. Sin esto se quedaba apagado para siempre.
const AVATAR = { key: 'avatar', tono: 'oro', label: 'Avatar de ventas', icon: Target, title: 'Avatar de ventas', sub: 'La pestaña del Informe con tu cliente tipo, sacado del CRM' }
const CATALOGO = NAV.flatMap(n => (n.key === 'informe' ? [n, AVATAR] : [n]))

// La Fábrica: los procesos internos que la PLATAFORMA lleva sobre cada perfil.
// No está en NAV (no pasa por los permisos de cliente ni se enciende en
// Secciones): es solo de la plataforma, en todos los perfiles, y se inyecta a
// mano más abajo. Con forma de «plugin» (View/name/desc) porque no está en NAV.
const FABRICA = { key: 'fabrica', tono: 'plata', name: 'Fábrica', desc: 'Los procesos internos de este perfil · privado de la plataforma', icon: Factory, View: Fabrica }

// El menú no es una lista: es un esquema de tres ramas, y cada rama tiene su
// color de borde. Ese mismo color tiñe la cabecera y los paneles de la sección
// abierta, así que se sabe en qué parte del negocio se está sin leer el título.
// El ORDEN de NAV no cambia (de él sale la sección a la que aterriza cada rol);
// esto solo decide dónde se pinta cada recuadro.
// El menú (6-dic-2026, Alex: «que sea más intuitivo»). Cada grupo tiene pocos
// apartados y cada apartado junta en PESTAÑAS las secciones que son lo mismo
// para quien lo usa: Ventas = ventas + catálogo; Finanzas = balance, gastos y
// facturas. Las claves de sección no cambian (permisos, Secciones, enlaces de
// los avisos): el apartado solo decide dónde se pinta cada una.
//   pestana → cómo se llama la sección dentro de su apartado
const MENU = [
  { tono: 'oro', label: 'Dinero', items: [
    { id: 'resumen', label: 'Resumen', icon: LayoutDashboard, hijos: ['informe'] },
    { id: 'ventas', label: 'Ventas', icon: TrendingUp, hijos: ['ventas', 'servicios'] },
    { id: 'finanzas', label: 'Finanzas', icon: Wallet, hijos: ['finanzas', 'gastos', 'documentos', 'fiscal', 'copiloto'] },
  ] },
  { tono: 'azul', label: 'Clientes y equipo', items: [
    { id: 'crm', label: 'CRM', icon: Users, hijos: ['crm'] },
    { id: 'equipo', label: 'Equipo', icon: UserCog, hijos: ['equipo', 'actividad'] },
    { id: 'comercial', label: 'Admin. comercial', icon: Briefcase, hijos: ['comercial'] },
    { id: 'tareas', label: 'Tareas', icon: CheckSquare, hijos: ['tareas'] },
  ] },
  { tono: 'verde', label: 'Captación', items: [
    { id: 'email', label: 'Email marketing', icon: Mail, hijos: ['email'] },
    { id: 'llamadas', label: 'Llamadas', icon: PhoneCall, hijos: ['llamadas'] },
    { id: 'formularios', label: 'Formularios', icon: ClipboardList, hijos: ['formularios'] },
    { id: 'prospeccion', label: 'Scraper', icon: MapPinned, hijos: ['prospeccion'] },
  ] },
  { tono: 'rojo', label: 'Contenido', items: [
    { id: 'instagram', label: 'Instagram', icon: IconoInstagram, hijos: ['instagram'] },
    { id: 'youtube', label: 'YouTube', icon: IconoYoutube, hijos: ['youtube'] },
    { id: 'ads', label: 'Ads', icon: Megaphone, hijos: ['ads'] },
  ] },
  { tono: 'plata', label: 'Conocimiento', items: [
    { id: 'onboarding', label: 'Onboarding', icon: Rocket, hijos: ['onboarding'] },
    { id: 'scaling', label: 'Business Scaling', icon: ShipWheel, hijos: ['scaling'] },
    { id: 'biblioteca', label: 'Biblioteca', icon: BookOpen, hijos: ['biblioteca'] },
    { id: 'fabrica', label: 'Fábrica', icon: Factory, hijos: ['fabrica'] },
  ] },
  { tono: 'morado', label: 'Agentes', items: [
    { id: 'agentes', label: 'Agentes', icon: Bot, hijos: ['contenido', 'dia', 'equipos-ia'] },
  ] },
]
const PESTANA = {
  informe: 'Resumen', ventas: 'Ventas', servicios: 'Catálogo de servicios',
  finanzas: 'Balance', gastos: 'Gastos', documentos: 'Facturas y documentos', fiscal: 'Fiscal', copiloto: 'Copiloto fiscal',
  equipo: 'Equipo', actividad: 'Actividad', contenido: 'Agentes', dia: 'Mi día', 'equipos-ia': 'Equipos IA',
}
// Secciones que ya no tienen recuadro propio: viven dentro de un apartado. Un
// enlace viejo (un aviso, un marcador) a ellas abre el apartado en su pestaña.
const DENTRO_DE = {
  reels: ['instagram', 'helm_ig_pestana', 'reels'],
  metricas: ['instagram', 'helm_ig_pestana', 'informe'],
  radar: ['youtube', 'helm_yt_pestana', 'radar'],
  redes: ['youtube', 'helm_yt_pestana', 'publicar'],
}
const EN_MENU = new Set(MENU.flatMap(g => g.items.flatMap(i => i.hijos)))
const NAV_MAP = Object.fromEntries(NAV.map(n => [n.key, n]))

const LAST_CLIENT_KEY = 'helm_last_client'

// El isotipo hereda el acento del tema: en verde es esmeralda, en negro pasa a
// blanco→gris y en blanco a verde oscuro. Antes tenía el azul/violeta antiguo
// cosido a mano y era lo único que no cambiaba con el resto de la marca.
// El logo de HELM: la rueda de timón («helm»), en platino sobre fondo oscuro.
// Es el mismo icono que la app instalada y el favicon (public/assets/logos/helm-mark.svg),
// inline aquí para no gastar una petición.
function Mark() {
  return (
    <svg viewBox="0 0 100 100" width="30" height="30" aria-label="HELM">
      <defs>
        <linearGradient id="helmBgM" x1="0" y1="0" x2="100" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#191C24" /><stop offset="1" stopColor="#06060B" />
        </linearGradient>
        <linearGradient id="helmPlatM" x1="24" y1="18" x2="78" y2="86" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FAFBFE" /><stop offset="0.52" stopColor="#C6CCD7" /><stop offset="1" stopColor="#7A8494" />
        </linearGradient>
      </defs>
      <rect width="100" height="100" rx="22" fill="url(#helmBgM)" />
      <g stroke="url(#helmPlatM)" fill="none" strokeWidth="3" strokeLinecap="round">
        <circle cx="50" cy="50" r="23.5" />
        <line x1="50" y1="50" x2="50" y2="20" /><line x1="50" y1="50" x2="50" y2="80" />
        <line x1="50" y1="50" x2="20" y2="50" /><line x1="50" y1="50" x2="80" y2="50" />
        <line x1="50" y1="50" x2="28.8" y2="28.8" /><line x1="50" y1="50" x2="71.2" y2="71.2" />
        <line x1="50" y1="50" x2="28.8" y2="71.2" /><line x1="50" y1="50" x2="71.2" y2="28.8" />
      </g>
      <g fill="url(#helmPlatM)">
        <circle cx="50" cy="20" r="3.6" /><circle cx="50" cy="80" r="3.6" /><circle cx="20" cy="50" r="3.6" /><circle cx="80" cy="50" r="3.6" />
        <circle cx="28.8" cy="28.8" r="3.6" /><circle cx="71.2" cy="71.2" r="3.6" /><circle cx="28.8" cy="71.2" r="3.6" /><circle cx="71.2" cy="28.8" r="3.6" />
      </g>
      <circle cx="50" cy="50" r="5.5" fill="url(#helmPlatM)" />
    </svg>
  )
}

const EMPTY_FORM = { name: '', slug: '', slugTouched: false, client_type: 'growth', withAccess: false, admin_email: '', admin_password: '' }

// Modal de creación de perfil (cliente + pipeline + acceso opcional).
function NewProfileModal({ onClose, onCreated }) {
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const effSlug = form.slugTouched ? form.slug : slugify(form.name)

  async function submit(e) {
    e.preventDefault()
    setError(null)
    if (!form.name.trim()) return setError('El nombre del perfil es obligatorio')
    if (effSlug.length < 3) return setError('La URL debe tener al menos 3 caracteres')
    if (form.withAccess) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.admin_email)) return setError('Email de acceso inválido')
      if (form.admin_password.length < 8) return setError('La contraseña de acceso debe tener al menos 8 caracteres')
    }
    setSaving(true)
    try {
      const client = await createProfile({
        name: form.name.trim(),
        slug: effSlug,
        client_type: form.client_type,
        admin: form.withAccess ? { email: form.admin_email, password: form.admin_password } : undefined,
      })
      onCreated(client)
    } catch (err) {
      setError(err.message || 'No se pudo crear el perfil')
      setSaving(false)
    }
  }

  return (
    <Modal title="Nuevo perfil de negocio" onClose={onClose}>
      <form onSubmit={submit}>
        <Field label="Nombre del negocio">
          <Input value={form.name} onChange={e => set('name', e.target.value)} placeholder="Acme Growth" autoFocus />
        </Field>
        <Field label="URL del perfil">
          <Input value={effSlug} onChange={e => { set('slug', slugify(e.target.value)); set('slugTouched', true) }} placeholder="acme-growth" />
        </Field>
        <label className="helm-checkline">
          <input type="checkbox" checked={form.withAccess} onChange={e => set('withAccess', e.target.checked)} />
          Crear un acceso (login) para este cliente
        </label>
        {form.withAccess && (
          <>
            <Field label="Email de acceso">
              <Input type="email" value={form.admin_email} onChange={e => set('admin_email', e.target.value)} placeholder="cliente@empresa.com" />
            </Field>
            <Field label="Contraseña">
              <Input type="password" value={form.admin_password} onChange={e => set('admin_password', e.target.value)} placeholder="Mínimo 6 caracteres" />
            </Field>
          </>
        )}

        {error && <div className="helm-formerror">{error}</div>}

        <div className="helm-modal-actions">
          <button type="button" className="helm-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="helm-btn primary" disabled={saving}>
            {saving ? 'Creando…' : 'Crear perfil'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export default function HelmApp() {
  const navigate = useNavigate()
  // La URL manda: /<slug> abre ese perfil. /admin entra sin slug y redirige
  // al último usado, para que la barra de direcciones siempre diga dónde estás.
  const { slug: urlSlug } = useParams()
  // Cada producto entra por su puerta: HELM por el Informe, el dominio del
  // Scraper por el Scraper. Caer en una sección que ese producto ni siquiera
  // tiene y rebotar a otra es un parpadeo feo en la primera pantalla.
  const [view, setView] = useState(() => productoActual().vistaInicial || 'informe')
  const [clients, setClients] = useState([])
  const [clientId, setClientId] = useState(null)
  const [loadingClients, setLoadingClients] = useState(true)
  // Secciones apagadas en este negocio. {} = todo encendido, que es como se
  // comportaba HELM antes de que esto existiera.
  const [secciones, setSecciones] = useState({})
  const [guardandoSecciones, setGuardandoSecciones] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)   // menú lateral en móvil
  const [theme] = useHelmTheme()                    // negro (base) | verde | azul | rojo | blanco

  // Cambiar de vista cierra el menú móvil. Una sección que vive dentro de un
  // apartado (Reels, Radar…) abre el apartado con su pestaña.
  const go = (key) => {
    const alias = DENTRO_DE[key]
    if (alias) { try { sessionStorage.setItem(alias[1], alias[2]) } catch { /* sin sessionStorage */ } }
    setView(alias ? alias[0] : key)
    setMenuOpen(false)
  }

  // Sesión de cliente: entra solo a su perfil. Sin selector, sin crear perfiles.
  const clientSession = useMemo(() => {
    try { return JSON.parse(localStorage.getItem('bw_client') || 'null') } catch { return null }
  }, [])
  const isClient = Boolean(clientSession && !localStorage.getItem('bw_superadmin'))
  // Guía de bienvenida: salta en el primer login de un cliente que no la ha visto.
  // Se puede minimizar; mientras no se complete (paso 15) queda un botón flotante
  // "!" abajo a la derecha para volver a abrirla y terminarla.
  // Pendiente si es un cliente y la guía no está marcada como vista (cubre
  // también sesiones antiguas sin el flag, que quedaban como undefined).
  // Solo a quien lleva el negocio. Un closer al que su jefe acaba de dar acceso
  // no tiene por qué pasar por 15 pantallas sobre onboarding, Biblia y
  // finanzas: ni le corresponde ni podría hacer nada de lo que le cuentan.
  // Las sesiones antiguas no guardan nivel ni rol, y esas sí la ven (era el
  // comportamiento de antes).
  const mandaEnTodo = accesoTotal(clientSession?.level) || !clientSession?.teamRole
  // Como mandaEnPerfil del servidor: quien no es cliente (superadmin), el nivel
  // de acceso total, el dueño, o un acceso antiguo sin nivel ni oficio.
  const mandaEnPerfil = !isClient || accesoTotal(clientSession?.level) || clientSession?.teamRole === 'dueno'
    || (!clientSession?.level && !clientSession?.teamRole)
  const pendingGuide = isClient && Boolean(clientSession) && clientSession.guideSeen !== true && mandaEnTodo
  const [guideDone, setGuideDone] = useState(() => !pendingGuide)
  const [showGuide, setShowGuide] = useState(() => pendingGuide)

  // Acceso con contraseña por defecto: antes de dejarle tocar nada, se le
  // obliga a ponerse una propia. El flag viaja desde el login (mustChangePassword).
  const pendingPass = isClient && Boolean(clientSession) && clientSession.mustChangePassword === true
  const [mustPass, setMustPass] = useState(() => pendingPass)
  function finishPass() {
    setMustPass(false)
    try {
      const c = JSON.parse(localStorage.getItem('bw_client') || 'null')
      if (c) { c.mustChangePassword = false; localStorage.setItem('bw_client', JSON.stringify(c)) }
    } catch { /* sesión corrupta: el servidor ya limpió el flag */ }
  }

  function finishGuide() {
    usersApi.guideDone().catch(() => {})
    try {
      const c = JSON.parse(localStorage.getItem('bw_client') || 'null')
      if (c) { c.guideSeen = true; localStorage.setItem('bw_client', JSON.stringify(c)) }
    } catch { /* sesión corrupta: da igual, se marca en servidor */ }
    setGuideDone(true)
    setShowGuide(false)
    // Al terminar, cada producto lleva a su primer paso real: en HELM es el
    // onboarding de marca; en un despacho, el CRM — porque sin clientes dados
    // de alta no hay ficha fiscal, y sin ficha no hay plazos.
    setView(seccionDelProducto('onboarding') ? 'onboarding' : 'crm')
  }
  const email = (typeof localStorage !== 'undefined' && localStorage.getItem('bw_superadmin'))
    || clientSession?.email || 'silvestreIA'

  // Selecciona un perfil: fija el id, persiste y carga sus plugins activos.
  function selectClient(id) {
    setClientId(id)
    if (id) {
      localStorage.setItem(LAST_CLIENT_KEY, id)
    }
  }

  // Cambiar de perfil desde el selector. Un superadmin solo cambia de URL. Una
  // cuenta de equipo con acceso a varios perfiles reemite el token (su nivel es
  // el del perfil nuevo): hasta que no lo tiene, no se navega, o el panel
  // pediría datos de un perfil para el que el token aún no vale. Se recarga para
  // releer la sesión nueva de localStorage sin reconciliar el estado a mano.
  async function goToClient(id) {
    const c = clients.find(x => x.id === id)
    if (!c) return selectClient(id)
    if (isClient) {
      if (id === clientId) return
      try {
        const { token, user } = await perfilApi.cambiar(id)
        if (token) localStorage.setItem('bw_admin_jwt', token)
        localStorage.setItem('bw_client', JSON.stringify({
          email: user.email, name: user.name, clientId: user.clientId,
          clientName: user.clientName, clientSlug: user.clientSlug, guideSeen: true,
          teamRole: user.teamRole || null, level: user.level || null, helmTeamId: user.helmTeamId || null,
        }))
        localStorage.setItem(LAST_CLIENT_KEY, user.clientId)
      } catch (err) {
        window.alert(err.message || 'No se pudo cambiar de perfil')
        return
      }
      window.location.assign('/' + c.slug)
      return
    }
    navigate('/' + c.slug)
  }

  // Carga la lista de perfiles y restaura el último seleccionado.
  async function refreshClients(preferId) {
    let cs
    if (isClient) {
      // Una cuenta de equipo puede tener acceso a VARIOS perfiles: el suyo de
      // origen más aquellos donde la hayan añadido al equipo. La lista la da el
      // servidor (mis-perfiles); si fallara, al menos el suyo de origen.
      const r = await perfilApi.mios().catch(() => null)
      cs = (r?.perfiles && r.perfiles.length)
        ? r.perfiles
        : (await listClients()).filter(c => c.id === clientSession.clientId)
    } else {
      cs = await listClients()
    }
    setClients(cs)
    setLoadingClients(false)

    // El administrador que entra sin slug (/admin) no cae en ningún perfil:
    // ve el tablero con todos y elige él.
    if (!isClient && !urlSlug) { setClientId(null); return cs }

    const bySlug = urlSlug ? cs.find(c => c.slug === urlSlug) : null
    const saved = preferId || localStorage.getItem(LAST_CLIENT_KEY)
    // Un cliente que entra por el slug de un perfil al que SÍ tiene acceso se
    // queda ahí; si el slug no es ninguno de los suyos, va a su perfil por
    // defecto (el guardado, su de origen, o el primero).
    const pordefecto = isClient
      ? (cs.find(c => c.id === saved) || cs.find(c => c.id === clientSession.clientId) || cs[0])
      : (cs.find(c => c.id === saved) || cs[0])
    const pick = bySlug || pordefecto
    selectClient(pick ? pick.id : null)
    // Sin slug en la URL (o con uno que no es suyo): la fijamos al perfil elegido.
    if (pick && urlSlug !== pick.slug) navigate('/' + pick.slug, { replace: true })
    return cs
  }

  // Carga inicial de perfiles al montar (guard de auth + fetch). Solo debe
  // correr una vez; refreshClients es estable en la práctica.
  useEffect(() => {
    if (!localStorage.getItem('bw_superadmin') && !localStorage.getItem('bw_client')) { navigate('/login'); return }
    refreshClients()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate, urlSlug])

  // Perfil activo completo (no solo su id): de aquí sale la marca blanca con la
  // que se pinta la barra lateral.
  const client = useMemo(() => clients.find(c => c.id === clientId) || null, [clients, clientId])
  const marca = brandOf(client)

  // El selector de arriba enseña lo mismo que el tablero: los perfiles de la
  // agencia de la sesión (ver perfilesPropios). La plataforma recibe los de
  // todas, pero esos se abren desde /plataforma. `clients` se queda entero para
  // que /<slug> resuelva también un perfil de otra agencia, y ese, mientras
  // está abierto, sale en el selector para que diga dónde estás.
  const agenciaSesion = useMemo(() => agenciaDeSesion(), [])
  const enSelector = useMemo(
    () => clients.filter(c => c.id === clientId || esPropio(c, agenciaSesion)),
    [clients, clientId, agenciaSesion],
  )

  // Guardar la marca en Ajustes tiene que verse arriba a la izquierda al
  // instante, sin recargar ni volver a pedir la lista de perfiles.
  function onClientUpdate(row) {
    setClients(cs => cs.map(c => (c.id === row.id ? { ...c, ...row } : c)))
  }

  // La pestaña del navegador también es marca: con varios perfiles abiertos es
  // lo único que los distingue.
  // Sin perfil elegido, la pestaña lleva el nombre del PRODUCTO, no el de HELM:
  // en consultoria.s4sf.net se está vendiendo otra cosa.
  const producto = productoActual()
  useEffect(() => {
    document.title = client ? marca.name : producto.nombre
  }, [client, marca.name, producto.nombre])

  // Volver del consentimiento de Google aterriza en el perfil con ?google=ok;
  // la tarjeta de Ajustes es la que cuenta cómo ha ido, así que abrimos esa.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    if (q.get('google') || q.get('instagram')) setView('ajustes')
    // Vuelta del permiso de X, YouTube, TikTok o LinkedIn (api/redes.js).
    else if (q.get('red') && q.get('conexion')) setView('ajustes')
  }, [])

  function logout() {
    localStorage.removeItem('bw_superadmin')
    localStorage.removeItem('bw_client')
    localStorage.removeItem('bw_admin_jwt')
    navigate('/login')
  }

  function onCreated(client) {
    setShowNew(false)
    setView('informe')
    navigate('/' + client.slug)
  }

  // ── Permisos de visibilidad ──────────────────────────────────────────────
  // Un closer o un setter con cuenta propia no ve el panel entero: solo las
  // secciones que su perfil le marque en Ajustes → Permisos. Mientras cargan
  // se usan los valores por defecto, así el menú no parpadea.
  const [visible, setVisible] = useState(DEFAULT_VISIBLE)
  const [matrix, setMatrix] = useState(DEFAULT_MATRIX)
  useEffect(() => {
    if (!clientId) return
    let vivo = true
    // Al cambiar de perfil se vuelve a los permisos de serie hasta que lleguen
    // los suyos: si no, el de antes podría enseñar facturas un instante.
    setVisible(DEFAULT_VISIBLE)
    setMatrix(DEFAULT_MATRIX)
    loadPermisos(clientId).then(({ visible: v, matrix: m }) => {
      if (!vivo) return
      setVisible(v)
      setMatrix(m)
    }).catch(() => {})
    loadSecciones(clientId).then(s => { if (vivo) setSecciones(s) }).catch(() => { if (vivo) setSecciones({}) })
    return () => { vivo = false }
  }, [clientId])

  // La Fábrica (procesos internos) solo la ve la PLATAFORMA, no un superadmin de
  // agencia ni un cliente. El saldo ya dice si esta sesión es de plataforma; se
  // pide una vez y gatea el recuadro. El endpoint lo vuelve a exigir (requirePlataforma).
  const [esPlataforma, setEsPlataforma] = useState(false)
  useEffect(() => {
    if (isClient) return
    creditosApi.saldo().then(r => setEsPlataforma(r?.plataforma === true)).catch(() => {})
  }, [isClient])

  // Tres filtros, y en este orden: qué secciones EXISTEN en este producto (el
  // calendario de contenido no pinta nada en un despacho, ni encendiéndolo),
  // qué usa este negocio, y qué puede ver este rol. El primero manda sobre los
  // otros dos.
  const puedeSeccion = useCallback(
    (key) => seccionDelProducto(key)
      // Las privadas (Radar) solo las ve su perfil, por slug.
      && (!PRIVADAS[key] || client?.slug === PRIVADAS[key])
      && (!SOLO_ADMIN.has(key) || mandaEnPerfil)
      // `seccionSiempre` es para lo que ES el producto (el Scraper en
      // scraper.s4sf.net): apagarlo dejaría el dominio en una pantalla vacía.
      && (seccionSiempre(key) || seccionEncendida(secciones, key))
      && puedeVer(visible, clientSession?.teamRole, key, clientSession?.level),
    [secciones, visible, clientSession, client, mandaEnPerfil],
  )
  // Instagram y YouTube no tienen permiso propio: se ven si se ve alguna de
  // las secciones de las que tiran.
  const puede = useCallback(
    (key) => (NAV_MAP[key]?.permisos ? NAV_MAP[key].permisos.some(puedeSeccion) : puedeSeccion(key)),
    [puedeSeccion],
  )

  async function toggleSeccion(key) {
    const siguiente = { ...secciones }
    // Dos familias con lógica invertida. Las del núcleo nacen ENCENDIDAS, así
    // que apagarlas es escribir `false` y encenderlas es quitar la clave. Las
    // de sector y los módulos nacen APAGADOS: encenderlos es escribir `true`.
    // Con una sola regla, pulsar un módulo le ponía `false` — que ya lo estaba
    // — y el interruptor no hacía nada.
    if (esOptIn(key)) {
      if (siguiente[key] === true) delete siguiente[key]
      else siguiente[key] = true
    } else if (siguiente[key] === false) {
      delete siguiente[key]
    } else {
      siguiente[key] = false
    }
    setSecciones(siguiente)                               // optimista: el menú responde ya
    setGuardandoSecciones(true)
    try { await saveSecciones(clientId, siguiente) } catch { setSecciones(secciones) }
    setGuardandoSecciones(false)
  }

  // Los módulos (lo que antes eran los "plugins") son secciones como las demás:
  // se encienden en Secciones y se guardan en la base. Aquí solo se pintan los
  // que estén encendidos y el rol pueda ver.
  const pluginNav = useMemo(
    () => PLUGINS.filter(p => p.available && puede(p.key)),
    [puede],
  )

  // Menú del núcleo ya filtrado. Si no le queda ninguna sección (un rol al que
  // se lo han quitado todo) se le deja el Informe: mejor una pantalla vacía que
  // un panel sin menú del que no se puede salir.
  const coreNav = useMemo(() => {
    const permitidas = NAV.filter(n => puede(n.key))
    return permitidas.length ? permitidas : [NAV[0]]
  }, [puede])

  // La pestaña «Avatar de ventas» del Informe se decide aquí, con la misma
  // escalera que una sección del menú: que exista en este producto, que el
  // negocio no la haya apagado y que el rol la tenga en Permisos (quien manda
  // en todo la ve siempre, ver puedeVer). Ver el Informe no basta: al rol que
  // se ha quedado sin nada se le deja el Informe de comodín (arriba), y eso no
  // puede abrirle de paso un estudio que gasta créditos y retrata a los clientes.
  const verAvatar = puede('avatar')

  // Ajustes se pinta abajo, junto a la cuenta, pero sigue estando en `coreNav`
  // para que la vista se resuelva igual: sacarlo de ahí haría que entrar por
  // /ajustes cayera en el Informe.
  const navPie = useMemo(() => coreNav.filter(n => n.tono === 'plata'), [coreNav])
  const navNegocio = useMemo(() => coreNav.filter(n => n.tono !== 'plata'), [coreNav])

  // La vista activa puede ser del núcleo o de un plugin. Una sección que no le
  // corresponde no se abre ni escribiendo la URL: cae en la primera que sí.
  // La Fábrica no está en NAV ni en los plugins: es solo de la plataforma y se
  // resuelve aquí. Si no eres plataforma, /fabrica cae en la primera sección.
  const fabricaCurrent = (!isClient && esPlataforma && view === 'fabrica') ? FABRICA : null
  const coreCurrent = fabricaCurrent ? null : coreNav.find(n => n.key === view)
  const pluginCurrent = !coreCurrent && !fabricaCurrent ? PLUGIN_MAP[view] : null
  const current = fabricaCurrent || coreCurrent || (pluginCurrent && pluginNav.includes(pluginCurrent) ? pluginCurrent : null) || coreNav[0]
  const isPlugin = !NAV.includes(current)
  const View = isPlugin ? current.View : current.C
  const title = isPlugin ? current.name : current.title
  // Setter y closer entran a Documentos, pero la cabecera no les promete
  // facturas: de esta sección solo ven el material comercial.
  const veFacturacion = puedeVerFacturacion(matrix, visible, clientSession?.teamRole, clientSession?.level)
  const sub = !isPlugin && current.key === 'documentos' && !veFacturacion
    ? 'Los PDF de venta de este negocio'
    : (isPlugin ? current.desc : current.sub)
  const tono = current.tono || 'plata'
  // /admin sin slug: el tablero de perfiles, sin menú ni cabecera.
  const eligiendo = !isClient && !urlSlug

  // Se marca la sección que se está ENSEÑANDO (`current`), no la que se pidió
  // (`view`): si `view` apunta a algo que ya no existe (un aviso viejo, una
  // sección apagada) se abre la primera que sí, y el menú tiene que decir esa.
  const recuadro = (key, Icon, label, onClick, extra, hijas) => {
    const activa = hijas ? hijas.includes(current.key) : current.key === key
    return (
      <button
        type="button" key={key}
        className={'helm-tile' + (activa ? ' activa' : '')}
        aria-current={activa ? 'page' : undefined}
        onClick={onClick || (() => go(key))}
      >
        <Icon /><span>{label}{extra && <small>{extra}</small>}</span>
      </button>
    )
  }

  // ── El menú visible ──────────────────────────────────────────────────────
  // Una sección «se ve» si este perfil y este rol la pueden abrir: las del
  // núcleo por `coreNav`, los módulos por `pluginNav` y la Fábrica solo la
  // plataforma. Un apartado sale si se ve alguna de sus secciones.
  const visiblesSet = new Set([
    ...coreNav.map(n => n.key), ...pluginNav.map(p => p.key),
    ...(!isClient && esPlataforma ? ['fabrica'] : []),
  ])
  const menuVisible = MENU.map(g => ({
    ...g,
    items: g.items.map(it => ({ ...it, visibles: it.hijos.filter(k => visiblesSet.has(k)) })).filter(it => it.visibles.length),
  })).filter(g => g.items.length)
  // Lo que se ve y no está en ningún apartado (ni en el pie, ni dentro de
  // Instagram/YouTube): en «Más», para que nada se quede sin entrada.
  const sueltas = [
    ...navNegocio.filter(n => !EN_MENU.has(n.key) && !DENTRO_DE[n.key]),
    ...pluginNav.filter(p => !EN_MENU.has(p.key)),
  ]
  // El apartado de la sección abierta, para sus pestañas y su título.
  const apartado = menuVisible.flatMap(g => g.items.map(it => ({ ...it, tono: g.tono })))
    .find(it => it.visibles.includes(current.key)) || null
  const etiquetaDe = (k) => PESTANA[k] || NAV_MAP[k]?.label || PLUGIN_MAP[k]?.name || k

  return (
    // El color de marca del perfil pisa el acento del tema. Va como estilo en
    // línea y no como clase porque es un dato del negocio, no una variante
    // prevista: cada perfil trae el suyo.
    <div className="helm" data-theme={theme} data-tono={eligiendo ? 'oro' : (apartado?.tono || tono)} style={acentoDe(marca.color) || undefined}>
      <AvisoSinSaldo />
      {eligiendo ? (
        <Perfiles
          clients={clients} loading={loadingClients}
          lastId={localStorage.getItem(LAST_CLIENT_KEY)}
          email={email} producto={producto.nombre}
          onPick={c => navigate('/' + c.slug)}
          onNew={() => setShowNew(true)}
          onUsers={() => navigate('/usersadmin')}
          onLogout={logout}
          onChanged={refreshClients}
        />
      ) : (
      <div className="helm-shell">
        {menuOpen && <div className="helm-side-backdrop" onClick={() => setMenuOpen(false)} />}
        <aside className={'helm-side' + (menuOpen ? ' open' : '')}>
          <div className="helm-brand">
            {marca.logo ? <img src={marca.logo} alt={marca.name} /> : <Mark />}
            <div><b>{marca.name}</b><span>{marca.subtitle}</span></div>
            <button className="helm-side-close" onClick={() => setMenuOpen(false)} aria-label="Cerrar menú"><X size={18} /></button>
          </div>
          {menuVisible.map(g => (
            <div key={g.label} className="helm-grupo" data-tono={g.tono}>
              <div className="helm-grupo-cab">{g.label}</div>
              <div className="helm-grupo-grid">
                {g.items.map(it => recuadro(it.id, it.icon, it.label, () => go(it.visibles[0]), undefined, it.visibles))}
              </div>
            </div>
          ))}
          {sueltas.length > 0 && (
            <div className="helm-grupo" data-tono="plata">
              <div className="helm-grupo-cab">Más</div>
              <div className="helm-grupo-grid">
                {sueltas.map(n => recuadro(n.key, n.icon, n.label || n.name))}
              </div>
            </div>
          )}
          <div className="helm-side-foot">
            {/* Lo de la cuenta y no del negocio: se toca de uvas a peras y
                estorbaba en medio de las secciones. */}
            <div className="helm-grupo" data-tono="plata">
              <div className="helm-grupo-cab">Cuenta</div>
              <div className="helm-grupo-grid">
                {navPie.map(n => recuadro(n.key, n.icon, n.label))}
                {/* Solo un superadmin (ver isClient arriba), y lo que abre es la
                    lista de TODA la plataforma, no el equipo de este negocio:
                    de ahí el aviso en el propio recuadro. */}
                {!isClient && recuadro('_usuarios', Users, 'Usuarios', () => navigate('/usersadmin'), 'toda la plataforma')}
                {/* Siempre a mano, no solo el primer día: en un equipo entra gente
                    nueva cada mes y la guía es lo que le enseña por dónde empezar. */}
                {recuadro('_guia', BookOpen, 'Guía', () => setShowGuide(true))}
              </div>
            </div>
            <div className="helm-user">
              <div className="helm-avatar">{email[0]?.toUpperCase()}</div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{email.split('@')[0]}</div>
                <small>{isClient ? 'Cliente' : 'Administrador'}</small>
              </div>
              <button type="button" className="helm-logout" onClick={logout} aria-label="Cerrar sesión" title="Cerrar sesión"><LogOut size={16} /></button>
            </div>
          </div>
        </aside>

        <main className="helm-main">
          <header className="helm-top">
            <div className="helm-top-left">
              <button className="helm-burger" onClick={() => setMenuOpen(true)} aria-label="Abrir menú"><Menu size={20} /></button>
              <div>
                <h1>{apartado && apartado.visibles.length > 1 ? apartado.label : title}</h1>
                <p>{sub}</p>
              </div>
            </div>
            <div className="helm-top-actions">
              {clientId && <Notificaciones key={clientId} clientId={clientId} onNavigate={go} />}
              {isClient ? (
                // Con acceso a varios perfiles, un selector para saltar entre
                // ellos; con uno solo, la insignia de siempre.
                clients.length > 1 ? (
                  <select className="helm-select" value={clientId || ''} onChange={e => goToClient(e.target.value)} aria-label="Cambiar de perfil">
                    {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                ) : (
                  <span className="helm-badge">{marca.name}</span>
                )
              ) : (
                <>
                  <button className="helm-btn" onClick={() => navigate('/admin')} title="Ver todos los perfiles">
                    <LayoutGrid size={16} /> Perfiles
                  </button>
                  {enSelector.length > 0 && (
                    <select className="helm-select" value={clientId || ''} onChange={e => goToClient(e.target.value)}>
                      {enSelector.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  )}
                  <button className="helm-btn" onClick={() => setShowNew(true)}>
                    <Plus size={16} /> Nuevo perfil
                  </button>
                </>
              )}
            </div>
          </header>
          {clientId && !eligiendo && (
            <Cinta clientId={clientId} veDinero={veFacturacion && puede('ventas')} onNavigate={go} />
          )}
          <div className="helm-body">
            {apartado && apartado.visibles.length > 1 && (
              <div className="helm-apartado-tabs">
                <Tabs
                  value={current.key}
                  onChange={go}
                  tabs={apartado.visibles.map(k => ({ key: k, label: etiquetaDe(k) }))}
                />
              </div>
            )}
            {loadingClients ? (
              <div className="helm-empty">Cargando perfiles…</div>
            ) : !clientId ? (
              <div className="helm-empty-cta">
                <h2>{isClient ? 'Tu perfil ya no está disponible' : 'Aún no tienes ningún perfil de negocio'}</h2>
                <p>Crea el primero para empezar a gestionar su CRM, ventas y finanzas.</p>
                <button className="helm-btn primary" onClick={() => setShowNew(true)}>
                  <Plus size={16} /> Crear tu primer perfil
                </button>
              </div>
            ) : current.key === 'plugins' ? (
              // Ruta vieja: quien la tenga en un marcador cae en Secciones, que
              // es donde vive ahora todo.
              <Secciones
                key={clientId} secciones={secciones}
                catalogo={CATALOGO.filter(n => seccionDelProducto(n.key))}
                modulos={PLUGINS.filter(p => p.available && seccionDelProducto(p.key))}
                onToggle={toggleSeccion} guardando={guardandoSecciones}
              />
            ) : current.key === 'secciones' ? (
              <Secciones
                key={clientId} secciones={secciones}
                catalogo={CATALOGO.filter(n => seccionDelProducto(n.key))}
                modulos={PLUGINS.filter(p => p.available && seccionDelProducto(p.key))}
                onToggle={toggleSeccion} guardando={guardandoSecciones} />
            ) : (
              <View
                key={clientId + view}
                clientId={clientId}
                client={client}
                onClientUpdate={onClientUpdate}
                onNavigate={go}
                veFacturacion={veFacturacion}
                // Solo lo usa el Informe (ver verAvatar arriba).
                verAvatar={verAvatar}
                // Los apartados (Instagram, YouTube) deciden sus pestañas con él.
                puede={puede}
                esPlataforma={!isClient && esPlataforma}
              />
            )}
          </div>
        </main>
      </div>
      )}

      {showNew && <NewProfileModal onClose={() => setShowNew(false)} onCreated={onCreated} />}
      {mustPass && <CambiarPassword email={clientSession?.email} onDone={finishPass} />}
      {showGuide && !mustPass && <Guia onFinish={finishGuide} onClose={() => setShowGuide(false)} />}
      {isClient && !guideDone && !showGuide && (
        <button className="helm-guide-fab" onClick={() => setShowGuide(true)} aria-label="Completar la guía de bienvenida">
          !
        </button>
      )}
    </div>
  )
}
