// HELM — CRM estilo GHL: pipeline kanban con drag&drop + lista + ficha de contacto.
//
// Piezas separadas a propósito:
//   ../crm/contact.js       qué campos tiene un contacto y cómo se validan
//   ../crm/pipeline.js      qué etapas y subetapas tiene ESTE perfil (editables)
//   ../crm/fases.js         qué SIGNIFICA cada etapa (abierta/ganada/perdida, prob.)
//   ../crm/vistas.js        las vistas inteligentes con contador
//   ../crm/actividad.js     registrar actividad guiado: qué pasa al guardar
//   ../crm/ContactFields    cómo se pintan los campos (alta y ficha comparten)
//
// Los números de arriba salen de lo registrado: lo ganado, de Ventas (no del
// valor que se puso al lead); la tasa de cierre, de las etapas que significan
// ganada o perdida; y el pipeline, ponderado por la probabilidad de cada etapa
// (un alta gratis de la School no vale lo mismo que un lead con cita).
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Plus, Trash2, LayoutGrid, List, Search, Phone, Mail, Building2, Send,
  Instagram, Globe, SlidersHorizontal, Package, MapPin, Clock, ArrowUpDown, X, Download, AlertTriangle,
} from 'lucide-react'
import {
  supabase, fetchRows, fetchAllRows, fetchRowsOrError, insertRow, updateRow, deleteRow, fetchActivities,
  money, fmtDate, isSaleCancelled,
} from '../lib'
import { Panel, Empty, Modal, Field, Input, Textarea, Select, Tabs, Kpi, Drawer, FormNote } from '../ui'
import { EMPTY_CONTACT, validate, toRow, toForm } from '../crm/contact'
import { ContactFields } from '../crm/ContactFields'
import { infoContacto } from '../crm/infoContacto'
import {
  loadPipelines, normalizeStage, stageOf, pipelineDe, mapaEtapas,
} from '../crm/pipeline'
import EditorEtapas from '../crm/EditorEtapas'
import { withRole } from '../equipo/roles'
import { sesionHelm } from '../permisos'
import { pipelinesVisibles, veTodos } from '../crm/visibilidadMiembro'
import Adjuntos from '../Adjuntos'
import {
  ultimaActualizacion, haceCuanto, fechaCompleta, ORDENES, ordenValido, siguienteOrden,
  ordenarPorActualizacion, SEMAFORO, semaforoDe,
} from '../crm/seguimiento'
import { VISTAS, calculaVistas, filtraVista, indexaPorContacto, duplicados, papelesDe, mismaPersona, pareceDePrueba } from '../crm/vistas'
import RegistrarActividad from '../crm/RegistrarActividad'
import { cuandoLegible } from '../crm/actividad'
import { useAhora } from '../crm/ahora'
import { PapelesLead, ProximaAccion, CitasContacto } from '../crm/FichaComercial'
import AccionesLote from '../crm/AccionesLote'
import { descargaCSV } from '../crm/csv'
import { NuevaVentaModal } from './Ventas'
import '../crm/seguimiento.css'
import '../crm/motor.css'

// WebSeller: el campo «Cambios para la web» y el ladder de niveles son suyos.
const WEBSELLER_ID = 'eac2511a-3dda-47a5-88d4-a5550596b53f'

const ACT_TYPES = [
  { key: 'note', label: 'Nota' },
  { key: 'call', label: 'Llamada' },
  { key: 'email', label: 'Email' },
  { key: 'meeting', label: 'Reunión' },
  { key: 'whatsapp', label: 'WhatsApp' },
]

// La ficha de Google Maps del negocio, si el contacto vino del Scraper (o de un
// lote de prospección). Solo enlaces de Google: custom_fields lo puede tocar
// cualquiera con acceso al CRM, y esto acaba en un href.
const mapsDe = (c) => {
  const u = String(c?.custom_fields?.maps_url || '')
  return /^https:\/\/(www\.|maps\.)?(google\.[a-z.]+|goo\.gl|maps\.app\.goo\.gl)\//i.test(u) ? u : ''
}

const pad2 = (n) => String(n).padStart(2, '0')
const aLocal = (iso) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export default function Crm({ clientId }) {
  const [rows, setRows] = useState(null)
  const [pipelines, setPipelines] = useState(null)  // todos los del perfil
  const [pipelineId, setPipelineId] = useState(undefined)
  const [services, setServices] = useState([])
  const [people, setPeople] = useState([])
  const [sales, setSales] = useState([])
  const [citas, setCitas] = useState([])           // helm_calls del perfil
  const [tab, setTab] = useState('pipeline')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [editEtapas, setEditEtapas] = useState(false)
  const [active, setActive] = useState(null)   // contacto abierto en el drawer
  const [dragKey, setDragKey] = useState(null) // etapa sobre la que se arrastra
  const [toast, setToast] = useState(null)
  const [marcados, setMarcados] = useState(() => new Set())
  const [ventaPara, setVentaPara] = useState(null) // lead ganado al que falta su venta

  // Filtros del pipeline.
  const [fServicio, setFServicio] = useState('__all__')
  const [fResponsable, setFResponsable] = useState('__all__')
  const [fSubetapa, setFSubetapa] = useState('__all__')

  // La vista inteligente elegida se recuerda por perfil en este navegador.
  const claveVista = `helm_crm_vista_${clientId}`
  const [vista, setVistaState] = useState(() => localStorage.getItem(claveVista) || 'todos')
  function setVista(k) { setVistaState(k); localStorage.setItem(claveVista, k); setMarcados(new Set()) }

  // Seguimiento (WebSeller, lo pidió su cold caller): fecha de la última
  // actualización en cada tarjeta, ordenar por ella y semáforo de cualificación.
  // El orden se recuerda por perfil en este navegador.
  const seguimiento = clientId === WEBSELLER_ID
  const claveOrden = `helm_crm_orden_${clientId}`
  const [ordenes, setOrdenes] = useState({})   // por perfil, en esta pestaña
  const orden = ordenes[clientId] ?? ordenValido(localStorage.getItem(claveOrden))
  function cambiarOrden() {
    const k = siguienteOrden(orden)
    setOrdenes(o => ({ ...o, [clientId]: k }))
    localStorage.setItem(claveOrden, k)
  }

  // TODOS los contactos del perfil (paginado): con muchos leads, el límite de
  // 500 de fetchRows dejaba fuera los más viejos y las columnas trabajadas
  // (interesado, contactado…) salían vacías aunque estuvieran en la base.
  const load = () => fetchAllRows('crm_contacts', clientId).then(setRows)

  useEffect(() => {
    load()
    // Se recuerda el último pipeline abierto por perfil: quien trabaja a diario
    // en "Partnerships" no quiere volver a "Ventas" en cada recarga.
    loadPipelines(clientId).then(ps => {
      setPipelines(ps)
      const guardado = localStorage.getItem(`helm_pipeline_${clientId}`)
      const existe = ps.some(p => String(p.id) === guardado)
      setPipelineId(existe ? (guardado === 'null' ? null : guardado) : (ps.find(p => p.isDefault) || ps[0]).id)
    })
    fetchRowsOrError('helm_services', clientId, { order: 'created_at', asc: true }).then(({ rows: r }) => setServices(r))
    fetchRowsOrError('helm_team', clientId, { order: 'created_at', asc: true }).then(({ rows: r }) => setPeople(r))
    // Las ventas alimentan lo ganado y la facturación de cada ficha.
    fetchRows('sales', clientId, { limit: 2000 }).then(v => setSales(v.filter(s => !isSaleCancelled(s))))
    // Las citas (Llamadas): vistas «Citas hoy», «No shows» y la ficha.
    fetchAllRows('helm_calls', clientId, { order: 'starts_at' }).then(setCitas).catch(() => setCitas([]))
  }, [clientId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 6000)
    return () => clearTimeout(t)
  }, [toast])

  // Otra sección (el buscador, un aviso) puede pedir abrir una ficha concreta:
  // deja su id en sessionStorage. Se lee una vez al montar y se abre en cuanto
  // llegan los contactos (se ajusta durante el render, no en un efecto).
  const [abrirId, setAbrirId] = useState(() => {
    const id = sessionStorage.getItem('helm_crm_abrir')
    if (id) sessionStorage.removeItem('helm_crm_abrir')
    return id
  })
  if (abrirId && rows && pipelines) {
    const c = rows.find(r => r.id === abrirId)
    setAbrirId(null)
    if (c) {
      setPipelineId(pipelineDe(c, pipelines).id)
      setVistaState('todos')
      setActive(c)
    }
  }

  // ── Visibilidad por miembro ────────────────────────────────────────────────
  // Un «call caller» (WebSeller) solo ve su pipeline; el dueño y los admin lo
  // ven todo. El emparejamiento es por nombre (pipeline llamado como la persona).
  // Además, cada comercial ve en cualquier pipeline los leads que lleva él
  // (responsable, caller, setter o closer): solo los suyos, no los del resto.
  const sesion = useMemo(() => sesionHelm(), [])
  const persona = useMemo(() => {
    if (!sesion.helmTeamId) return null
    return (people || []).find(p => p.id === sesion.helmTeamId) || null
  }, [people, sesion.helmTeamId])
  const vePerfilEntero = veTodos(sesion, persona)
  const visibles = useMemo(
    () => pipelinesVisibles(pipelines || [], sesion, persona),
    [pipelines, sesion, persona],
  )
  const misLeads = useMemo(() => {
    if (vePerfilEntero || !persona || !rows) return null
    return new Set(rows.filter(r => papelesDe(r).some(n => mismaPersona(n, persona.name))).map(r => r.id))
  }, [vePerfilEntero, persona, rows])
  const permitidos = useMemo(() => {
    if (vePerfilEntero) return pipelines || []
    const propios = new Set(visibles.map(p => p.id))
    const conLeads = (pipelines || []).filter(p => !propios.has(p.id)
      && (rows || []).some(r => misLeads?.has(r.id) && pipelineDe(r, pipelines).id === p.id))
    return [...visibles, ...conLeads]
  }, [vePerfilEntero, pipelines, visibles, rows, misLeads])
  // ¿Ve el pipeline entero o solo sus leads?
  const pipelineEntero = useCallback((p) => vePerfilEntero || visibles.some(v => v.id === p?.id), [vePerfilEntero, visibles])

  // El pipeline activo sale SIEMPRE del conjunto permitido: un miembro restringido
  // nunca cae por defecto en un pipeline que no es suyo (ni aunque el localStorage
  // recordara otro). Si no tiene ninguno propio, no hay pipeline y se le dice.
  const pipeline = useMemo(
    () => permitidos.find(p => p.id === pipelineId) || permitidos[0] || null,
    [permitidos, pipelineId],
  )
  // Memoizados: si no, cada render crea un array/objeto nuevo y todos los
  // useMemo que dependen de ellos se recalculan siempre.
  const stages = useMemo(() => pipeline?.stages || [], [pipeline])
  const substages = useMemo(() => pipeline?.substages || {}, [pipeline])
  const etapas = useMemo(() => mapaEtapas(stages), [stages])

  function elegirPipeline(id) {
    setPipelineId(id)
    localStorage.setItem(`helm_pipeline_${clientId}`, String(id))
    // Los filtros son de la vista anterior: arrastrarlos a otro pipeline deja
    // el tablero vacío sin que se entienda por qué.
    setFSubetapa('__all__')
    setMarcados(new Set())
  }

  // Los contactos de ESTE pipeline que esta sesión puede ver.
  const delPipeline = useMemo(() => {
    if (!rows || !pipeline) return []
    const entero = pipelineEntero(pipeline)
    return rows.filter(r => pipelineDe(r, pipelines).id === pipeline.id && (entero || misLeads?.has(r.id)))
  }, [rows, pipeline, pipelines, misLeads, pipelineEntero])

  // Citas y ventas por contacto, y los duplicados del perfil entero (un lead
  // repetido en otro pipeline también es un duplicado).
  const { citasPorContacto, ventasPorContacto } = useMemo(
    () => indexaPorContacto(citas, sales, rows || []), [citas, sales, rows],
  )
  const dupes = useMemo(() => duplicados(rows || []), [rows])
  const ctxVistas = useMemo(() => ({
    etapas, etapaDe: (c) => normalizeStage(c.status, stages),
    citasPorContacto, ventasPorContacto, dupes, yo: persona?.name || null,
  }), [etapas, stages, citasPorContacto, ventasPorContacto, dupes, persona])
  const cuentas = useMemo(() => calculaVistas(delPipeline, ctxVistas), [delPipeline, ctxVistas])
  const vistaActiva = VISTAS.some(v => v.key === vista && cuentas[v.key] != null) ? vista : 'todos'

  // Responsables que aparecen en algún contacto, para el filtro por perfil.
  const responsables = useMemo(
    () => [...new Set((rows || []).map(r => (r.assigned_to || '').trim()).filter(Boolean))].sort(),
    [rows],
  )

  // Todas las subetapas definidas, aplanadas, para el desplegable de filtro.
  const todasSubetapas = useMemo(() => {
    const out = []
    for (const [stageKey, list] of Object.entries(substages)) {
      const st = stages.find(s => s.key === stageKey)
      for (const sub of (list || [])) out.push({ ...sub, stageKey, stageLabel: st?.label || stageKey })
    }
    return out
  }, [substages, stages])

  const filtered = useMemo(() => {
    if (!rows) return null
    const q = query.toLowerCase().trim()
    const qTel = q.replace(/\D/g, '')
    const lista = filtraVista(delPipeline, vistaActiva, ctxVistas).filter(r => {
      if (fServicio !== '__all__' && (r.service_id || '') !== fServicio) return false
      if (fResponsable !== '__all__' && (r.assigned_to || '').trim() !== fResponsable) return false
      if (fSubetapa !== '__all__' && !(Array.isArray(r.substages) && r.substages.includes(fSubetapa))) return false
      if (!q) return true
      // El teléfono se busca con o sin espacios ni prefijo.
      if (qTel.length >= 4 && [r.phone, r.whatsapp].some(v => String(v || '').replace(/\D/g, '').includes(qTel))) return true
      return [r.name, r.company, r.email, r.phone, r.instagram, r.source, r.assigned_to,
        r.assigned_cold_caller, r.assigned_setter, r.assigned_closer]
        .some(v => (v || '').toLowerCase().includes(q))
        || (Array.isArray(r.tags) && r.tags.some(t => String(t).toLowerCase().includes(q)))
    })
    // Ordenar aquí ordena a la vez cada columna del tablero y la lista.
    return seguimiento ? ordenarPorActualizacion(lista, orden) : lista
  }, [rows, delPipeline, vistaActiva, ctxVistas, query, fServicio, fResponsable, fSubetapa, seguimiento, orden])

  const byStage = useMemo(() => {
    const map = Object.fromEntries(stages.map(s => [s.key, []]))
    for (const r of (filtered || [])) {
      const k = normalizeStage(r.status, stages)
      ;(map[k] = map[k] || []).push(r)
    }
    return map
  }, [filtered, stages])

  // Los números de arriba, del pipeline entero (no de la vista ni del filtro).
  const stats = useMemo(() => {
    const all = delPipeline
    const info = (r) => etapas.get(normalizeStage(r.status, stages)) || { tipo: 'abierta', prob: 10 }
    const abiertos = all.filter(r => info(r).tipo === 'abierta')
    const ganados = all.filter(r => info(r).tipo === 'ganada')
    const perdidos = all.filter(r => info(r).tipo === 'perdida')
    const valor = (r) => Number(r.deal_value) || 0
    let facturado = 0; let cobrado = 0; let nVentas = 0
    for (const r of all) {
      for (const v of ventasPorContacto.get(r.id) || []) {
        facturado += Number(v.revenue) || 0
        cobrado += Number(v.cash_collected) || 0
        nVentas++
      }
    }
    const closed = ganados.length + perdidos.length
    // Las minigráficas: leads nuevos por día (14 días) y lo vendido por día
    // (30 días), y cómo va la última semana / el último mes frente al anterior.
    const DIA = 86_400_000
    const hoy0 = new Date(); hoy0.setHours(0, 0, 0, 0)
    const porDia = (n, fechas) => {
      const v = Array(n).fill(0)
      for (const [t, x] of fechas) {
        const i = n - 1 - Math.floor((hoy0.getTime() + DIA - t) / DIA)
        if (i >= 0 && i < n) v[i] += x
      }
      return v
    }
    const altas = all.map(r => [new Date(r.created_at).getTime(), 1])
    const serieLeads = porDia(14, altas)
    const leads7 = porDia(14, altas).slice(7).reduce((a, b) => a + b, 0)
    const leadsAnt7 = porDia(14, altas).slice(0, 7).reduce((a, b) => a + b, 0)
    const vendidas = []
    for (const r of all) for (const v of ventasPorContacto.get(r.id) || []) vendidas.push([new Date(`${v.date}T12:00:00`).getTime(), Number(v.revenue) || 0])
    const serieVentas = porDia(30, vendidas)
    const v60 = porDia(60, vendidas)
    const mes = v60.slice(30).reduce((a, b) => a + b, 0)
    const mesAnt = v60.slice(0, 30).reduce((a, b) => a + b, 0)
    const delta = (a, b) => (b ? Math.round(((a - b) / b) * 1000) / 10 : (a ? 100 : null))
    return {
      serieLeads, deltaLeads: delta(leads7, leadsAnt7),
      serieVentas, deltaVentas: delta(mes, mesAnt),
      total: all.length,
      totalPerfil: (rows || []).length,
      abiertos: abiertos.length,
      sinPonderar: abiertos.reduce((t, r) => t + valor(r), 0),
      ponderado: Math.round(abiertos.reduce((t, r) => t + valor(r) * (info(r).prob / 100), 0)),
      facturado, cobrado, nVentas,
      sinVenta: ganados.filter(r => !(ventasPorContacto.get(r.id) || []).length).length,
      ganados: ganados.length,
      closed,
      winRate: closed ? Math.round((ganados.length / closed) * 100) : 0,
    }
  }, [delPipeline, etapas, stages, ventasPorContacto, rows])

  const hayFiltro = fServicio !== '__all__' || fResponsable !== '__all__' || fSubetapa !== '__all__'
  const actor = useMemo(() => ({
    id: persona?.id || null, nombre: persona?.name || sesion.nombre || null,
  }), [persona, sesion])

  async function createContact(form) {
    const row = await insertRow('crm_contacts', {
      client_id: clientId, pipeline_id: pipeline?.id || null, ...toRow(form, stages),
      actor_id: actor.id, actor_nombre: actor.nombre, actor_at: new Date().toISOString(),
    })
    setRows(rs => [row, ...(rs || [])])
    setOpen(false)
  }

  async function remove(id) {
    const c = (rows || []).find(r => r.id === id)
    if (!window.confirm(`¿Eliminar a ${c?.name || 'este contacto'}? No se puede deshacer.`)) return
    try {
      await deleteRow('crm_contacts', id)
      setRows(rs => (rs || []).filter(r => r.id !== id))
      setActive(a => (a && a.id === id ? null : a))
    } catch (err) {
      setToast('No se pudo eliminar: ' + (err?.message || 'error desconocido'))
    }
  }

  // Mover un contacto a OTRO pipeline. Su etapa se traduce a la equivalente del
  // destino (normalizeStage ya sabe hacerlo) en vez de dejarlo con una clave que
  // allí no existe, y las subetapas se limpian porque pertenecían al de origen.
  async function moverDePipeline(contact, destinoId) {
    const destino = pipelines.find(p => p.id === destinoId)
    if (!destino) return
    const ahora = new Date().toISOString()
    const patch = {
      pipeline_id: destino.id,
      status: normalizeStage(contact.status, destino.stages),
      substages: [],
      updated_at: ahora,
      actor_id: actor.id, actor_nombre: actor.nombre, actor_at: ahora,
    }
    const before = {
      pipeline_id: contact.pipeline_id, status: contact.status, substages: contact.substages,
    }
    setRows(rs => rs.map(r => r.id === contact.id ? { ...r, ...patch } : r))
    setActive(null)   // el contacto ya no vive en el tablero que se está viendo
    try {
      await updateRow('crm_contacts', contact.id, patch)
      setToast(`${contact.name} movido a "${destino.name}"`)
    } catch (err) {
      setRows(rs => rs.map(r => r.id === contact.id ? { ...r, ...before } : r))
      setToast('No se pudo mover de pipeline: ' + (err?.message || 'error desconocido'))
    }
  }

  // Mover de etapa (optimista). Al cambiar de columna se limpian las subetapas:
  // pertenecen a la etapa de la que sale, no a la nueva. Lleva quién lo mueve
  // (actor_*) para que el historial no diga «Sin comercial». Si la etapa nueva
  // es GANADA y el lead no tiene venta, se abre «Registrar venta».
  async function moveTo(contact, stageKey) {
    if (normalizeStage(contact.status, stages) === stageKey) return
    const ahora = new Date().toISOString()
    const before = { status: contact.status, substages: contact.substages }
    const patch = {
      status: stageKey, substages: [], updated_at: ahora,
      actor_id: actor.id, actor_nombre: actor.nombre, actor_at: ahora,
    }
    setRows(rs => rs.map(r => r.id === contact.id ? { ...r, ...patch } : r))
    setActive(a => (a && a.id === contact.id ? { ...a, ...patch } : a))
    try {
      await updateRow('crm_contacts', contact.id, patch)
      if (etapas.get(stageKey)?.tipo === 'ganada' && !(ventasPorContacto.get(contact.id) || []).length) {
        setVentaPara({ ...contact, ...patch })
      }
    } catch (err) {
      setRows(rs => rs.map(r => r.id === contact.id ? { ...r, ...before } : r))
      setActive(a => (a && a.id === contact.id ? { ...a, ...before } : a))
      setToast('No se pudo mover de etapa: ' + (err?.message || 'error desconocido'))
    }
  }

  async function guardarVenta(row) {
    const saved = await insertRow('sales', { client_id: clientId, ...row })
    setSales(vs => [saved, ...vs])
    setVentaPara(null)
    setToast(`Venta registrada: ${row.client_name} · ${money(row.revenue)}`)
  }

  function aplicarPatches(lista) {
    const m = new Map(lista)
    setRows(rs => rs.map(r => (m.has(r.id) ? { ...r, ...m.get(r.id) } : r)))
  }

  function marcar(id) {
    setMarcados(s => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id); else n.add(id)
      return n
    })
  }
  const todosMarcados = filtered?.length > 0 && filtered.every(r => marcados.has(r.id))
  const seleccion = useMemo(() => (rows || []).filter(r => marcados.has(r.id)), [rows, marcados])

  if (pipelines == null) return <Empty>Cargando…</Empty>
  // Miembro restringido sin pipeline propio: no se le enseña el de nadie más.
  if (pipeline == null) {
    return (
      <Empty>
        {vePerfilEntero || rows == null
          ? 'Cargando…'
          : 'Todavía no llevas ningún lead ni tienes un pipeline asignado. Pídele a quien administra el equipo que te asigne leads o cree un pipeline con tu nombre.'}
      </Empty>
    )
  }

  const varios = permitidos.length > 1

  return (
    <>
      <div className="helm-grid helm-kpis" style={{ marginBottom: 18 }}>
        <Kpi
          label={varios ? `Contactos en «${pipeline.name}»` : 'Contactos'}
          value={stats.total}
          serie={stats.serieLeads} delta={stats.deltaLeads}
          title="Leads nuevos por día en las dos últimas semanas; la flecha compara los últimos 7 días con los 7 anteriores"
          sub={varios && vePerfilEntero ? `de ${stats.totalPerfil} en todo el CRM` : `${stats.abiertos} abiertos`}
        />
        <Kpi
          label="Pipeline ponderado"
          value={money(stats.ponderado)}
          accent
          sub={`${money(stats.sinPonderar)} sin ponderar · ${stats.abiertos} abiertos`}
        />
        <Kpi
          label="Ganado"
          value={money(stats.facturado)}
          serie={stats.serieVentas} delta={stats.deltaVentas}
          title="Lo vendido por día en los últimos 30 días; la flecha compara con los 30 anteriores"
          sub={[
            stats.nVentas ? `${stats.nVentas} venta${stats.nVentas === 1 ? '' : 's'} · ${money(stats.cobrado)} cobrado` : 'sin ventas registradas',
            stats.sinVenta ? `${stats.sinVenta} ganado${stats.sinVenta === 1 ? '' : 's'} sin venta` : '',
          ].filter(Boolean).join(' · ')}
        />
        {/* Con 0 cierres el % no dice nada: «sin cierres aún» en vez de un 0%. */}
        <Kpi
          label="Tasa de cierre"
          value={stats.closed ? stats.winRate + '%' : '—'}
          sub={stats.closed ? `${stats.ganados} ganado${stats.ganados === 1 ? '' : 's'} de ${stats.closed} cerrado${stats.closed === 1 ? '' : 's'}` : 'sin cierres aún'}
        />
      </div>

      {/* Con un solo pipeline el selector sobra y solo añade ruido; aparece
          en cuanto hay más de uno. */}
      {varios && (
        <div className="helm-pipe-tabs">
          {permitidos.map(p => (
            <button
              key={p.id ?? 'virtual'}
              className={'helm-pipe-tab' + (p.id === pipeline.id ? ' on' : '')}
              onClick={() => elegirPipeline(p.id)}
            >
              {p.name}
              <span>{(rows || []).filter(r => pipelineDe(r, pipelines).id === p.id && (pipelineEntero(p) || misLeads?.has(r.id))).length}</span>
            </button>
          ))}
        </div>
      )}

      {/* Las vistas inteligentes: listas que se calculan solas, con su número. */}
      <div className="crm-vistas" role="tablist" aria-label="Vistas">
        {VISTAS.filter(v => cuentas[v.key] != null).map(v => (
          <button
            key={v.key} type="button" role="tab" aria-selected={vistaActiva === v.key}
            className={'crm-vista' + (vistaActiva === v.key ? ' on' : '') + (cuentas[v.key] ? '' : ' cero') + (v.tono ? ' ' + v.tono : '')}
            onClick={() => setVista(v.key)}
            title={v.desc}
          >
            {v.label}<span>{cuentas[v.key]}</span>
          </button>
        ))}
      </div>

      <div className="helm-crm-bar">
        <Tabs
          value={tab} onChange={(t) => { setTab(t); setMarcados(new Set()) }}
          tabs={[
            { key: 'pipeline', label: 'Pipeline', icon: <LayoutGrid size={15} /> },
            { key: 'lista', label: 'Lista', icon: <List size={15} /> },
          ]}
        />
        <div className="helm-crm-actions">
          <div className="helm-search">
            <Search size={15} />
            <input placeholder="Buscar por nombre, teléfono, email, etiqueta…" value={query} onChange={e => setQuery(e.target.value)} />
          </div>
          <button
            className="helm-btn" title="Descargar en CSV lo que se ve ahora (con la vista y los filtros)"
            onClick={() => descargaCSV(filtered || [], { stages, services, pipelines }, `crm-${pipeline.name}`)}
          >
            <Download size={15} />CSV
          </button>
          {/* Gestionar pipelines (renombrar, borrar, etapas) es cosa de quien
              ve el perfil entero: un miembro no toca los pipelines de otros. */}
          {vePerfilEntero && (
            <button className="helm-btn" onClick={() => setEditEtapas(true)} title="Pipelines, etapas y lo que significa cada una">
              <SlidersHorizontal size={15} />Pipelines
            </button>
          )}
          <button className="helm-btn primary" onClick={() => setOpen(true)}><Plus size={15} />Nuevo contacto</button>
        </div>
      </div>

      <div className="helm-filter-row" style={{ marginBottom: 16 }}>
        {services.length > 0 && (
          <select className="helm-select" value={fServicio} onChange={e => setFServicio(e.target.value)}>
            <option value="__all__">Todos los servicios</option>
            {services.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        {responsables.length > 0 && (
          <select className="helm-select" value={fResponsable} onChange={e => setFResponsable(e.target.value)}>
            <option value="__all__">Todos los responsables</option>
            {responsables.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
        )}
        {todasSubetapas.length > 0 && (
          <select className="helm-select" value={fSubetapa} onChange={e => setFSubetapa(e.target.value)}>
            <option value="__all__">Todas las subetapas</option>
            {todasSubetapas.map(s => (
              <option key={s.stageKey + ':' + s.key} value={s.key}>{s.stageLabel} · {s.label}</option>
            ))}
          </select>
        )}
        {seguimiento && (
          <button
            className={'helm-btn' + (orden !== 'llegada' ? ' helm-orden-on' : '')}
            onClick={cambiarOrden}
            title={`Ordena cada columna por la última actualización del lead. Ahora: ${ORDENES.find(o => o.key === orden).label}. Pulsa para cambiar.`}
          >
            <ArrowUpDown size={15} />{ORDENES.find(o => o.key === orden).corto}
          </button>
        )}
        {hayFiltro && (
          <button className="helm-btn" onClick={() => { setFServicio('__all__'); setFResponsable('__all__'); setFSubetapa('__all__') }}>
            Limpiar filtros
          </button>
        )}
        {tab === 'pipeline' && filtered?.length > 0 && (
          <span className="crm-pista">Marca varios en <button type="button" className="helm-linkbtn" onClick={() => setTab('lista')}>Lista</button> para moverlos, asignarlos o borrarlos de una vez.</span>
        )}
      </div>

      {toast && <div className={'helm-formnote ' + (/^No se pudo/.test(toast) ? 'error' : 'ok')} style={{ marginBottom: 14 }}>{toast}</div>}

      {tab === 'lista' && marcados.size > 0 && (
        <AccionesLote
          seleccion={seleccion} stages={stages} people={people} services={services} pipelines={pipelines}
          puedeBorrar={vePerfilEntero} actor={actor}
          onAplicado={aplicarPatches}
          onBorrados={(ids) => { const s = new Set(ids); setRows(rs => rs.filter(r => !s.has(r.id))); setMarcados(new Set()); setToast(`${ids.length} contacto${ids.length === 1 ? '' : 's'} borrado${ids.length === 1 ? '' : 's'}`) }}
          onLimpiar={() => setMarcados(new Set())}
        />
      )}

      {filtered == null ? (
        <Empty>Cargando…</Empty>
      ) : tab === 'pipeline' ? (
        <div className="helm-kanban">
          {stages.map(stage => {
            const cards = byStage[stage.key] || []
            const total = cards.reduce((t, r) => t + (Number(r.deal_value) || 0), 0)
            const subs = substages[stage.key] || []
            const info = etapas.get(stage.key)
            return (
              <div
                key={stage.key}
                className={'helm-col' + (dragKey === stage.key ? ' over' : '') + (info?.tipo !== 'abierta' ? ' ' + info?.tipo : '')}
                onDragOver={e => { e.preventDefault(); if (dragKey !== stage.key) setDragKey(stage.key) }}
                onDragLeave={() => setDragKey(k => (k === stage.key ? null : k))}
                onDrop={e => {
                  e.preventDefault(); setDragKey(null)
                  const id = e.dataTransfer.getData('text/plain')
                  const c = rows.find(r => r.id === id)
                  if (c) moveTo(c, stage.key)
                }}
              >
                <div className="helm-col-head" title={`${info?.tipo === 'ganada' ? 'Etapa ganada' : info?.tipo === 'perdida' ? 'Etapa perdida' : 'Etapa abierta'} · probabilidad de cierre ${info?.prob ?? '—'}%`}>
                  <span className={'helm-dot ' + stage.tone} />
                  <b>{stage.label}</b>
                  <span className="helm-col-count">{cards.length}</span>
                  <span className="helm-col-sum">{total ? money(total) : ''}</span>
                </div>
                <div className="helm-col-body">
                  {cards.map(r => {
                    const sinVenta = info?.tipo === 'ganada' && !(ventasPorContacto.get(r.id) || []).length
                    return (
                      <div
                        key={r.id}
                        className="helm-kcard"
                        draggable
                        onDragStart={e => e.dataTransfer.setData('text/plain', r.id)}
                        onClick={() => setActive(r)}
                      >
                        <div className="helm-kcard-top">
                          {seguimiento && semaforoDe(r) && (
                            <span
                              className={'helm-semaforo-dot ' + semaforoDe(r).key}
                              title={semaforoDe(r).label}
                              aria-label={semaforoDe(r).label}
                            />
                          )}
                          <b>{r.name}</b>
                          {Number(r.deal_value) > 0 && <span className="helm-kcard-val">{money(r.deal_value)}</span>}
                        </div>
                        {r.company && <div className="helm-kcard-sub"><Building2 size={12} />{r.company}</div>}
                        <div className="helm-kcard-meta">
                          {r.phone && <span><Phone size={11} />{r.phone}</span>}
                          {r.email && <span><Mail size={11} />{r.email}</span>}
                          {mapsDe(r) && (
                            <a href={mapsDe(r)} target="_blank" rel="noopener noreferrer"
                              draggable={false} onClick={e => e.stopPropagation()}>
                              <MapPin size={11} />Google Maps
                            </a>
                          )}
                        </div>
                        {/* Las subetapas se ven en la propia tarjeta: ese era el
                            objetivo — saber a cuánto vista es cada seguimiento
                            sin abrir lead por lead. */}
                        {subs.length > 0 && Array.isArray(r.substages) && r.substages.length > 0 && (
                          <div className="helm-kcard-tags">
                            {r.substages.map(k => (
                              <span key={k} className={'helm-chip ' + stage.tone}>
                                {subs.find(s => s.key === k)?.label || k}
                              </span>
                            ))}
                          </div>
                        )}
                        {Array.isArray(r.tags) && r.tags.length > 0 && (
                          <div className="helm-kcard-tags">
                            {r.tags.slice(0, 3).map(t => <span key={t} className="helm-tag">{t}</span>)}
                          </div>
                        )}
                        <ProximaEnTarjeta c={r} />
                        {sinVenta && (
                          <button
                            type="button" className="crm-kcard-aviso"
                            onClick={e => { e.stopPropagation(); setVentaPara(r) }}
                            title="Está en una etapa ganada pero no tiene venta: pulsa para registrarla"
                          ><AlertTriangle size={11} />Sin venta · registrar</button>
                        )}
                        {seguimiento && <Actualizado c={r} />}
                      </div>
                    )
                  })}
                  {cards.length === 0 && <div className="helm-col-empty">Suelta aquí</div>}
                </div>
              </div>
            )
          })}
        </div>
      ) : filtered.length === 0 ? (
        <Panel title="Contactos"><Empty>Sin contactos que coincidan.</Empty></Panel>
      ) : (
        <Panel title={`Contactos (${filtered.length})`}>
          <div className="helm-tablewrap">
            <table className="helm-table crm-tabla">
              <thead>
                <tr>
                  <th className="crm-check">
                    <input
                      type="checkbox" checked={todosMarcados} aria-label="Marcar todos"
                      onChange={() => setMarcados(todosMarcados ? new Set() : new Set(filtered.map(r => r.id)))}
                    />
                  </th>
                  <th>Nombre</th><th>Teléfono</th><th>Email</th>
                  <th>Etapa</th><th>Lleva</th><th>Próxima acción</th><th>Valor</th>
                  {seguimiento && <th>Actualizado</th>}
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(r => {
                  const st = stageOf(r.status, stages)
                  const prueba = vistaActiva === 'revisar' ? (pareceDePrueba(r) || dupes.get(r.id)?.motivo) : null
                  return (
                    <tr key={r.id} className={marcados.has(r.id) ? 'marcado' : ''} style={{ cursor: 'pointer' }} onClick={() => setActive(r)}>
                      <td className="crm-check" onClick={e => e.stopPropagation()}>
                        <input type="checkbox" checked={marcados.has(r.id)} onChange={() => marcar(r.id)} aria-label={`Marcar a ${r.name}`} />
                      </td>
                      <td>
                        <b className="crm-nombre">{r.name}</b>
                        {r.company && <small className="crm-sub">{r.company}</small>}
                        {prueba && <small className="crm-sub aviso">{prueba}{dupes.get(r.id)?.con?.length ? ` · con ${dupes.get(r.id).con.slice(0, 2).join(', ')}` : ''}</small>}
                      </td>
                      <td className="helm-num">{r.phone || '—'}</td>
                      <td>{r.email || '—'}</td>
                      <td><span className={'helm-chip ' + (st?.tone || '')}>{st?.label}</span></td>
                      <td>{papelesDe(r).filter((v, i, a) => a.indexOf(v) === i).join(' · ') || '—'}</td>
                      <td><ProximaEnTarjeta c={r} enLinea /></td>
                      <td className="helm-num">{Number(r.deal_value) > 0 ? money(r.deal_value) : '—'}</td>
                      {seguimiento && (
                        <td title={fechaCompleta(ultimaActualizacion(r))}>
                          {semaforoDe(r) && <span className={'helm-semaforo-dot ' + semaforoDe(r).key} title={semaforoDe(r).label} />}
                          {' '}{haceCuanto(ultimaActualizacion(r)) || '—'}
                        </td>
                      )}
                      <td><Trash2 size={15} className="helm-x" onClick={e => { e.stopPropagation(); remove(r.id) }} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {open && (
        <NewContactModal
          rows={rows || []} stages={stages} services={services}
          onClose={() => setOpen(false)} onCreate={createContact}
        />
      )}

      {editEtapas && (
        <EditorEtapas
          clientId={clientId}
          pipelines={pipelines}
          activeId={pipeline.id}
          contacts={rows || []}
          onContactsChanged={load}
          onClose={() => setEditEtapas(false)}
          onSaved={(lista, id, opts) => {
            setPipelines(lista)
            if (id !== undefined) elegirPipeline(id)
            if (opts?.cerrar) setEditEtapas(false)
          }}
        />
      )}

      {active && (
        <ContactDrawer
          key={active.id}
          contact={active}
          rows={rows || []}
          stages={stages}
          substages={substages}
          pipelines={vePerfilEntero ? pipelines : permitidos}
          onMovePipeline={moverDePipeline}
          services={services}
          people={people}
          sales={sales}
          citas={citasPorContacto.get(active.id) || []}
          setCitas={setCitas}
          persona={persona}
          sesion={sesion}
          webSeller={clientId === WEBSELLER_ID}
          seguimiento={seguimiento}
          onClose={() => setActive(null)}
          onMove={moveTo}
          onVenta={(c) => setVentaPara(c)}
          onSaved={(patch) => { setRows(rs => rs.map(r => r.id === active.id ? { ...r, ...patch } : r)); setActive(a => ({ ...a, ...patch })) }}
          onDelete={() => remove(active.id)}
        />
      )}

      {ventaPara && (
        <NuevaVentaModal
          contacts={rows || []} services={services} people={people}
          inicial={{
            contact: { id: ventaPara.id, label: ventaPara.name },
            revenue: Number(ventaPara.deal_value) > 0 ? String(ventaPara.deal_value) : '',
            closer: ventaPara.assigned_closer || '',
            setter: ventaPara.assigned_setter || '',
            service_id: ventaPara.service_id || '',
          }}
          aviso={`«${ventaPara.name}» está en una etapa ganada. Registra su venta para que cuente en lo ganado, en Ventas y en las comisiones. Si ya entró por Stripe o WooCommerce, cierra esta ventana: no la dupliques.`}
          onClose={() => setVentaPara(null)}
          onSave={guardarVenta}
        />
      )}
    </>
  )
}

// La próxima acción en la tarjeta: «Volver a llamar · mañana a las 10:00». En
// rojo si ya venció.
function ProximaEnTarjeta({ c, enLinea = false }) {
  const ahora = useAhora()
  if (!c.proxima_accion_at) return enLinea ? '—' : null
  const t = new Date(c.proxima_accion_at).getTime()
  const vencida = t < ahora
  return (
    <div className={'crm-kcard-proxima' + (vencida ? ' vencida' : '') + (enLinea ? ' en-linea' : '')} title={fechaCompleta(t)}>
      <Clock size={11} />{c.proxima_accion || 'Próxima acción'} · {cuandoLegible(aLocal(c.proxima_accion_at))}
    </div>
  )
}

// ── Alta manual ────────────────────────────────────────────────────────────
function NewContactModal({ rows, stages, services, onClose, onCreate }) {
  const [form, setForm] = useState({ ...EMPTY_CONTACT, status: stages[0]?.key || 'lead' })
  const [touched, setTouched] = useState(false)   // no gritar antes del primer intento
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const { errors, dup, ok } = validate(form, { rows })
  const shown = touched ? errors : {}

  async function submit(e) {
    e.preventDefault()
    setTouched(true)
    setError(null)
    if (!ok) return
    if (dup && !window.confirm(
      `Ya existe "${dup.name}" con ese email o teléfono. ¿Crear igualmente un contacto nuevo?`,
    )) return
    setSaving(true)
    try {
      await onCreate(form)
    } catch (err) {
      setError(err?.message || 'No se pudo guardar el contacto')
      setSaving(false)
    }
  }

  return (
    <Modal title="Nuevo contacto" onClose={onClose} wide>
      {/* noValidate: la validación es nuestra, no la del navegador. */}
      <form onSubmit={submit} noValidate>
        <ContactFields form={form} errors={shown} set={set} stages={stages} services={services} />

        {dup && (
          <FormNote tone="warn">
            Posible duplicado: <b>{dup.name}</b>
            {dup.company ? ` (${dup.company})` : ''} ya tiene ese email o teléfono.
          </FormNote>
        )}
        {touched && !ok && <FormNote>Revisa los campos marcados en rojo.</FormNote>}
        <FormNote>{error}</FormNote>

        <div className="helm-modal-actions">
          <button type="button" className="helm-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="helm-btn primary" disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar contacto'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ── Ficha ──────────────────────────────────────────────────────────────────
function ContactDrawer({
  contact, rows, stages, substages, services, people, sales, pipelines, citas = [], setCitas,
  persona = null, sesion = null,
  onClose, onMove, onMovePipeline, onSaved, onDelete, onVenta, webSeller = false, seguimiento = false,
}) {
  const [form, setForm] = useState(() => toForm(contact, stages))
  const [touched, setTouched] = useState(false)
  const [acts, setActs] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(false)

  // ── «Cambios para la web» (WebSeller) ───────────────────────────────────────
  // Lo que el cliente pide para su web: texto + adjuntos (archivos Y enlaces).
  // Vive en custom_fields.cambios_web para no tocar el esquema del contacto; se
  // guarda con su propio botón, fusionando sobre el resto de custom_fields.
  const cambiosGuardados = contact.custom_fields?.cambios_web || {}
  const [cambiosTexto, setCambiosTexto] = useState(cambiosGuardados.texto || '')
  const [cambiosAdj, setCambiosAdj] = useState(
    Array.isArray(cambiosGuardados.adjuntos) ? cambiosGuardados.adjuntos : [],
  )
  const [cambiosSaving, setCambiosSaving] = useState(false)
  const [cambiosSaved, setCambiosSaved] = useState(false)

  // ── Semáforo de cualificación ───────────────────────────────────────────────
  // Se guarda al pulsar (como la etapa), sin pasar por «Guardar cambios»: es lo
  // que el cold caller marca justo después de colgar. Pulsar el color que ya
  // está, o la ×, lo quita. Cuenta como actualización del lead (updated_at).
  const [semaforoGuardando, setSemaforoGuardando] = useState(false)
  async function marcarSemaforo(key) {
    const nuevo = contact.cualificacion === key ? null : key
    const antes = { cualificacion: contact.cualificacion ?? null, updated_at: contact.updated_at }
    const patch = { cualificacion: nuevo, updated_at: new Date().toISOString() }
    setSemaforoGuardando(true); setError(null)
    onSaved(patch)
    try {
      await updateRow('crm_contacts', contact.id, patch)
    } catch (err) {
      onSaved(antes)
      setError('No se pudo guardar el semáforo: ' + (err?.message || 'error'))
    } finally {
      setSemaforoGuardando(false)
    }
  }

  async function guardarCambiosWeb() {
    setCambiosSaving(true); setError(null)
    try {
      const custom_fields = {
        ...(contact.custom_fields || {}),
        cambios_web: { texto: cambiosTexto, adjuntos: cambiosAdj },
      }
      await updateRow('crm_contacts', contact.id, { custom_fields, updated_at: new Date().toISOString() })
      onSaved({ custom_fields })
      setCambiosSaved(true)
    } catch (err) {
      setError('No se pudieron guardar los cambios para la web: ' + (err?.message || 'error'))
    } finally {
      setCambiosSaving(false)
    }
  }
  // Formularios que ha rellenado este contacto. Cada uno abre su propia
  // pestaña con las respuestas: el equipo lee la ficha y el cuestionario en el
  // mismo sitio, sin salir del CRM.
  const [respuestas, setRespuestas] = useState([])
  const [dtab, setDtab] = useState('ficha')

  const set = (k, v) => { setForm(f => ({ ...f, [k]: v })); setSaved(false) }
  const { errors, ok } = validate(form, { rows, ignoreId: contact.id })
  const shown = touched ? errors : {}

  useEffect(() => { fetchActivities(contact.id).then(setActs) }, [contact.id])

  useEffect(() => {
    let vivo = true
    setRespuestas([]); setDtab('ficha')
    supabase.from('helm_form_responses')
      .select('id, answers, meta, submitted_at, helm_forms(title, fields)')
      .eq('contact_id', contact.id)
      .order('submitted_at', { ascending: true })
      .then(({ data, error: e }) => {
        // Sin la migración de formularios la tabla no existe: la ficha tiene
        // que seguir abriéndose igual, solo que sin pestañas.
        if (!vivo || e) return
        setRespuestas(data || [])
      })
    return () => { vivo = false }
  }, [contact.id])

  const stageKey = normalizeStage(contact.status, stages)
  const subs = substages[stageKey] || []
  const servicio = services.find(s => s.id === contact.service_id)

  // Lo que ha facturado este cliente. Se cruza por contact_id (ventas nuevas) y,
  // si no lo tienen, por el nombre — así las ventas antiguas también cuentan.
  const facturacion = useMemo(() => {
    const nombre = (contact.name || '').trim().toLowerCase()
    const suyas = sales.filter(v =>
      (v.contact_id && v.contact_id === contact.id)
      || (!v.contact_id && nombre && (v.client_name || '').trim().toLowerCase() === nombre))
    return {
      n: suyas.length,
      facturado: suyas.reduce((a, v) => a + (Number(v.revenue) || 0), 0),
      cobrado: suyas.reduce((a, v) => a + (Number(v.cash_collected) || 0), 0),
      ultima: suyas[0]?.date,
    }
  }, [sales, contact.id, contact.name])

  const toggleSub = (key) => {
    const list = Array.isArray(form.substages) ? form.substages : []
    set('substages', list.includes(key) ? list.filter(k => k !== key) : [...list, key])
  }

  // La etapa se cambia con las píldoras de arriba (efecto inmediato), así que
  // el formulario de abajo no la incluye: si no, habría dos mandos para lo mismo.
  async function saveFields() {
    setTouched(true)
    setError(null)
    if (!ok) return
    setSaving(true)
    try {
      const patch = { ...toRow(form, stages), updated_at: new Date().toISOString() }
      delete patch.status
      await updateRow('crm_contacts', contact.id, patch)
      onSaved(patch)
      setSaved(true)
    } catch (err) {
      setError(err?.message || 'No se pudieron guardar los cambios')
    } finally {
      setSaving(false)
    }
  }

  const dirty = JSON.stringify(toRow(form, stages)) !== JSON.stringify(toRow(toForm(contact, stages), stages))

  // Una pestaña por respuesta. Si el mismo formulario se ha rellenado varias
  // veces se numeran, que si no salen dos pestañas idénticas.
  const tabsFormularios = useMemo(() => {
    const vistos = {}
    const total = {}
    for (const r of respuestas) {
      const t = r.helm_forms?.title || 'Formulario'
      total[t] = (total[t] || 0) + 1
    }
    return respuestas.map(r => {
      const t = r.helm_forms?.title || 'Formulario'
      vistos[t] = (vistos[t] || 0) + 1
      return { key: r.id, label: total[t] > 1 ? `${t} · ${vistos[t]}` : t }
    })
  }, [respuestas])

  const respuestaActiva = respuestas.find(r => r.id === dtab) || null

  // La pestaña «Info»: lo que trae custom_fields (alta de la School,
  // prospección…) en campos con nombre, en vez de la línea de las notas. Solo
  // sale si hay algo más que el «De dónde vino».
  const info = useMemo(() => infoContacto(contact), [contact])
  const conInfo = info.some(b => b.key !== 'utm')

  return (
    <Drawer
      title={contact.name}
      sub={[contact.position, contact.company].filter(Boolean).join(' · ') || 'Contacto'}
      onClose={onClose}
      footer={
        dtab !== 'ficha' ? null : (
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <button className="helm-btn primary" onClick={saveFields} disabled={saving || (!dirty && !touched)} style={{ flex: 1, justifyContent: 'center' }}>
              {saving ? 'Guardando…' : saved && !dirty ? 'Guardado ✓' : 'Guardar cambios'}
            </button>
            <button className="helm-btn" onClick={onDelete} title="Eliminar contacto"><Trash2 size={15} /></button>
          </div>
        )
      }
    >
      {(tabsFormularios.length > 0 || conInfo) && (
        <Tabs
          value={dtab} onChange={setDtab}
          tabs={[
            { key: 'ficha', label: 'Ficha' },
            ...(conInfo ? [{ key: 'info', label: 'Info' }] : []),
            ...tabsFormularios,
          ]}
        />
      )}

      {dtab === 'info' && conInfo ? <InfoContacto bloques={info} />
        : respuestaActiva ? <RespuestaFormulario resp={respuestaActiva} /> : <>
      <div className="helm-drawer-stage">
        {stages.map(s => (
          <button
            key={s.key}
            className={'helm-stagepill ' + s.tone + (stageKey === s.key ? ' on' : '')}
            onClick={() => onMove(contact, s.key)}
          >{s.label}</button>
        ))}
      </div>

      {/* Cambiar de pipeline es raro pero necesario: un lead de ventas que
          acaba siendo una colaboración. Va aquí arriba, junto a la etapa,
          porque son la misma idea: dónde está este contacto. */}
      {pipelines.length > 1 && (
        <Field label="Pipeline">
          <Select
            value={contact.pipeline_id || (pipelines.find(p => p.isDefault) || pipelines[0]).id || ''}
            onChange={e => {
              const destino = e.target.value || null
              if (window.confirm('Mover el contacto a otro pipeline. Su etapa se ajustará a la equivalente. ¿Seguir?')) {
                onMovePipeline(contact, destino)
              }
            }}
          >
            {pipelines.map(p => <option key={p.id ?? 'virtual'} value={p.id ?? ''}>{p.name}</option>)}
          </Select>
        </Field>
      )}

      {/* Quién lo lleva y qué toca después: lo primero que se mira al abrirlo. */}
      <ProximaAccion contact={contact} onSaved={onSaved} />
      <PapelesLead contact={contact} people={people} onSaved={onSaved} />

      {/* Subetapas de la etapa en la que está ahora mismo. Selección múltiple. */}
      {subs.length > 0 && (
        <div className="helm-substages">
          <small>Subetapa</small>
          <div className="helm-pickers" style={{ marginBottom: 0 }}>
            {subs.map(s => (
              <button
                key={s.key} type="button"
                className={'helm-pick' + ((form.substages || []).includes(s.key) ? ' on' : '')}
                onClick={() => toggleSub(s.key)}
              >{s.label}</button>
            ))}
          </div>
        </div>
      )}

      {seguimiento && (
        <div className="helm-substages helm-semaforo">
          <small>Cualificación</small>
          <div className="helm-semaforo-botones" role="group" aria-label="Semáforo de cualificación">
            {SEMAFORO.map(s => (
              <button
                key={s.key} type="button"
                className={'helm-semaforo-btn ' + s.key + (contact.cualificacion === s.key ? ' on' : '')}
                onClick={() => marcarSemaforo(s.key)}
                disabled={semaforoGuardando}
                aria-pressed={contact.cualificacion === s.key}
                title={contact.cualificacion === s.key ? `${s.label} · pulsa para quitarlo` : s.label}
              >
                <span className="helm-semaforo-luz" />{s.label}
              </button>
            ))}
            {semaforoDe(contact) && (
              <button
                type="button" className="helm-semaforo-quitar"
                onClick={() => marcarSemaforo(contact.cualificacion)}
                disabled={semaforoGuardando}
                title="Quitar el semáforo" aria-label="Quitar el semáforo"
              ><X size={13} /></button>
            )}
          </div>
          <span className="helm-semaforo-act" title={fechaCompleta(ultimaActualizacion(contact))}>
            <Clock size={11} />Actualizado {haceCuanto(ultimaActualizacion(contact))}
          </span>
        </div>
      )}

      {/* Resumen comercial: qué tiene contratado y cuánto ha dejado. Es lo que
          pedía el informe al abrir un lead. */}
      <div className="helm-lead-summary">
        <div>
          <small>Servicio activo</small>
          <b>{servicio?.name || '—'}</b>
          {servicio?.duration_days ? <span>{servicio.duration_days} días</span> : null}
        </div>
        <div>
          <small>Facturado</small>
          <b>{money(facturacion.facturado)}</b>
          <span>{facturacion.n} venta{facturacion.n === 1 ? '' : 's'}</span>
        </div>
        <div>
          <small>Cobrado</small>
          <b>{money(facturacion.cobrado)}</b>
          {facturacion.ultima && <span>última: {fmtDate(facturacion.ultima)}</span>}
        </div>
      </div>

      {/* Accesos directos: lo que más se usa desde una ficha es llamar o escribir. */}
      <div className="helm-drawer-links">
        {contact.phone && <a className="helm-btn sm" href={`tel:${contact.phone}`}><Phone size={13} />Llamar</a>}
        {(contact.whatsapp || contact.phone) && (
          <a className="helm-btn sm" target="_blank" rel="noreferrer"
            href={`https://wa.me/${String(contact.whatsapp || contact.phone).replace(/\D/g, '')}`}>
            <Send size={13} />WhatsApp
          </a>
        )}
        {contact.email && <a className="helm-btn sm" href={`mailto:${contact.email}`}><Mail size={13} />Email</a>}
        {contact.instagram && (
          <a className="helm-btn sm" target="_blank" rel="noreferrer" href={`https://instagram.com/${contact.instagram}`}>
            <Instagram size={13} />Instagram
          </a>
        )}
        {contact.website && <a className="helm-btn sm" target="_blank" rel="noreferrer" href={contact.website}><Globe size={13} />Web</a>}
        {mapsDe(contact) && (
          <a className="helm-btn sm" target="_blank" rel="noopener noreferrer" href={mapsDe(contact)}>
            <MapPin size={13} />Google Maps
          </a>
        )}
        {servicio?.recursos?.map((r, i) => (
          <a key={i} className="helm-btn sm" target="_blank" rel="noreferrer" href={r.url}>
            <Package size={13} />{r.label || 'Recurso'}
          </a>
        ))}
      </div>

      <div className="helm-drawer-section">Registrar actividad</div>
      <RegistrarActividad
        contact={contact} stages={stages} people={people} yo={persona} sesion={sesion} citas={citas}
        onDone={({ patch, actividad, cita, citaMarcada }) => {
          onSaved(patch)
          setActs(a => [actividad, ...(a || [])])
          if (cita) setCitas?.(cs => [cita, ...cs])
          if (citaMarcada) setCitas?.(cs => cs.map(k => (k.id === citaMarcada.id ? { ...k, status: citaMarcada.status } : k)))
        }}
        onVenta={() => onVenta?.({ ...contact })}
      />

      <div className="helm-drawer-section">Citas</div>
      <CitasContacto contact={contact} citas={citas} onCitas={(fn) => setCitas?.(fn)} people={people} />

      <div className="helm-drawer-section">Datos del contacto</div>
      <ContactFields form={form} errors={shown} set={set} showStage={false} stages={stages} services={services} />

      {touched && !ok && <FormNote>Revisa los campos marcados en rojo.</FormNote>}
      <FormNote>{error}</FormNote>

      {webSeller && (
        <>
          <div className="helm-drawer-section">Cambios para la web</div>
          <p className="helm-settings-note" style={{ marginTop: -4 }}>
            Lo que el cliente pide para su web: escríbelo y adjunta archivos o enlaces
            (logos, textos, referencias de Drive…).
          </p>
          <Textarea
            value={cambiosTexto}
            onChange={e => { setCambiosTexto(e.target.value); setCambiosSaved(false) }}
            rows={3}
            placeholder="Qué quiere cambiar, qué textos, qué colores, qué fotos…"
          />
          <Adjuntos
            clientId={contact.client_id}
            carpeta={`crm/cambios-web/${contact.id}`}
            value={cambiosAdj}
            onChange={(v) => { setCambiosAdj(v); setCambiosSaved(false) }}
            enlaces
          />
          <button
            type="button"
            className="helm-btn sm primary"
            style={{ marginTop: 8 }}
            onClick={guardarCambiosWeb}
            disabled={cambiosSaving}
          >
            {cambiosSaving ? 'Guardando…' : cambiosSaved ? 'Guardado ✓' : 'Guardar cambios para la web'}
          </button>
        </>
      )}

      <div className="helm-drawer-section">Historial</div>
      <div className="helm-timeline">
        {acts == null ? <div className="helm-col-empty">Cargando…</div>
          : acts.length === 0 ? <div className="helm-col-empty">Sin actividad todavía.</div>
          : acts.map(a => (
            <div key={a.id} className="helm-tl-item">
              <span className="helm-chip">{ACT_TYPES.find(t => t.key === a.type)?.label || a.type}</span>
              <div className="helm-tl-body">
                {a.title && a.description ? <><b className="helm-tl-tit">{a.title}</b><div>{a.description}</div></>
                  : <div>{a.description || a.title || '—'}</div>}
                <small>
                  {fmtDate(a.performed_at)}
                  {a.performed_by ? ` · ${withRole(a.performed_by, a.performed_by_role)}` : ''}
                </small>
              </div>
            </div>
          ))}
      </div>
      </>}
    </Drawer>
  )
}

// La fecha de la última actualización, al pie de la tarjeta. La de hoy se
// destaca: de un vistazo se ve qué se ha trabajado ya en el día.
function Actualizado({ c }) {
  const t = ultimaActualizacion(c)
  const texto = haceCuanto(t)
  if (!texto) return null
  return (
    <div className={'helm-kcard-act' + (texto.startsWith('hoy') ? ' hoy' : '')} title={`Última actualización: ${fechaCompleta(t)}`}>
      <Clock size={11} />{texto}
    </div>
  )
}

// La pestaña «Info»: los bloques de ../crm/infoContacto, en solo lectura y con
// el mismo aspecto que las respuestas de un formulario.
function InfoContacto({ bloques }) {
  const pinta = (c) => {
    if (c.tipo === 'fecha') {
      const d = new Date(c.valor)
      return `${fmtDate(c.valor)} · ${d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`
    }
    if (c.tipo === 'enlace') return <a href={c.valor} target="_blank" rel="noopener noreferrer">{c.valor}</a>
    return c.valor
  }
  return bloques.map(b => (
    <div key={b.key}>
      <div className="helm-drawer-section">{b.titulo}</div>
      <div className="helm-form-resp">
        {b.campos.map(c => (
          <div key={c.key} className="helm-form-resp-item">
            <small>{c.label}</small>
            <div className={c.tipo === 'enlace' || b.key === 'utm' ? 'helm-form-resp-mono' : undefined}>{pinta(c)}</div>
          </div>
        ))}
      </div>
    </div>
  ))
}

// Las respuestas de un formulario, en solo lectura. El orden lo manda la
// plantilla (form.fields), no el objeto de respuestas: así el cuestionario se
// lee en el mismo orden en que lo rellenó el lead.
function RespuestaFormulario({ resp }) {
  const fields = resp.helm_forms?.fields || []
  const answers = resp.answers || {}
  const meta = resp.meta || {}

  const valor = (v) => {
    if (v == null || v === '') return '—'
    if (Array.isArray(v)) return v.length ? v.join(' · ') : '—'
    return String(v)
  }

  // De dónde llegó el lead. Solo se pinta lo que venga con contenido: en un
  // envío directo casi todo esto está vacío y no aporta nada verlo.
  const origen = [
    ['Campaña', meta.utm_campaign], ['Fuente', meta.utm_source], ['Medio', meta.utm_medium],
    ['Anuncio', meta.utm_content], ['Referrer', meta.referrer],
  ].filter(([, v]) => v)

  return (
    <>
      <div className="helm-form-resp-head">
        <div>
          <small>Recibido</small>
          <b>{fmtDate(resp.submitted_at)}</b>
        </div>
        {/* Cuando el formulario además reserva una llamada (la VSL de Hugo),
            la hora es lo primero que hay que ver al abrir la ficha. */}
        {meta.slot_start && (
          <div>
            <small>Llamada reservada</small>
            <b>{fmtDate(meta.slot_start)} · {new Date(meta.slot_start)
              .toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</b>
          </div>
        )}
        {meta.lead_tier && (
          <div>
            <small>Calidad del lead</small>
            <b>
              <span className={'helm-chip ' + (meta.lead_tier === 'A' ? 'green' : meta.lead_tier === 'B' ? 'amber' : '')}>
                {meta.lead_tier}
              </span>
              {Number.isFinite(Number(meta.lead_score)) ? ` ${Number(meta.lead_score)}/100` : ''}
            </b>
          </div>
        )}
      </div>

      <div className="helm-drawer-section">Respuestas</div>
      <div className="helm-form-resp">
        {fields.length === 0 ? (
          <div className="helm-col-empty">Este formulario ya no tiene preguntas definidas.</div>
        ) : fields.map(f => (
          <div key={f.key} className="helm-form-resp-item">
            <small>{f.label}</small>
            <div>{valor(answers[f.key])}</div>
          </div>
        ))}
      </div>

      {origen.length > 0 && (
        <>
          <div className="helm-drawer-section">De dónde vino</div>
          <div className="helm-form-resp">
            {origen.map(([k, v]) => (
              <div key={k} className="helm-form-resp-item">
                <small>{k}</small>
                <div className="helm-form-resp-mono">{v}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  )
}
