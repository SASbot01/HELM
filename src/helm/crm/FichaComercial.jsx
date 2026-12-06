// HELM — CRM · lo comercial de la ficha de un lead: quién lo lleva (caller,
// setter y closer), cuál es su próxima acción y sus citas con su estado.
//
// Todo se guarda al tocarlo (como la etapa y el semáforo), sin pasar por
// «Guardar cambios»: es lo que se marca con el teléfono todavía en la mano.
//
// Los papeles se guardan por NOMBRE en las columnas que ya tenía el contacto
// (assigned_cold_caller, assigned_setter, assigned_closer), igual que la venta
// guarda closer y setter: así un cierre se puede atribuir a los dos a la vez y
// sigue diciendo quién fue aunque esa persona se dé de baja.
import { useState } from 'react'
import { CalendarPlus, Check, X, AlertTriangle, Clock } from 'lucide-react'
import { supabase, insertRow, updateRow } from '../lib'
import { mananaALas, cuandoLegible } from './actividad.js'
import { citaSinResultado } from './vistas.js'
import { useAhora } from './ahora.js'

const PAPELES = [
  { campo: 'assigned_cold_caller', label: 'Caller', roles: ['call_caller', 'cold_caller'] },
  { campo: 'assigned_setter', label: 'Setter', roles: ['setter'] },
  { campo: 'assigned_closer', label: 'Closer', roles: ['closer'] },
]

const ESTADOS_CITA = [
  { key: 'agendada', label: 'Agendada' },
  { key: 'hecha', label: 'Hecha' },
  { key: 'no_show', label: 'No-show' },
  { key: 'cancelada', label: 'Cancelada' },
]

const pad = (n) => String(n).padStart(2, '0')
const aLocal = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const fechaCita = (iso) => new Date(iso).toLocaleString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function PapelesLead({ contact, people = [], onSaved }) {
  const [guardando, setGuardando] = useState(null)
  const [error, setError] = useState(null)
  const activos = people.filter(p => p.active !== false)

  async function cambiar(campo, valor) {
    const antes = { [campo]: contact[campo] ?? null }
    const patch = { [campo]: valor || null, updated_at: new Date().toISOString() }
    setGuardando(campo); setError(null)
    onSaved(patch)
    try { await updateRow('crm_contacts', contact.id, patch) } catch (err) {
      onSaved(antes)
      setError('No se pudo guardar: ' + (err?.message || 'error'))
    } finally { setGuardando(null) }
  }

  return (
    <div className="crm-papeles">
      {PAPELES.map(p => {
        // Primero los de ese oficio; si no hay, todo el equipo.
        const delOficio = activos.filter(x => p.roles.includes(x.role))
        const lista = delOficio.length ? [...delOficio, ...activos.filter(x => !p.roles.includes(x.role))] : activos
        const actual = String(contact[p.campo] || '')
        return (
          <label key={p.campo} className="crm-papel">
            <span>{p.label}</span>
            <select
              className="helm-input" value={actual} disabled={guardando === p.campo}
              onChange={e => cambiar(p.campo, e.target.value)}
            >
              <option value="">—</option>
              {actual && !lista.some(x => x.name === actual) && <option value={actual}>{actual}</option>}
              {lista.map(x => <option key={x.id} value={x.name}>{x.name}</option>)}
            </select>
          </label>
        )
      })}
      {error && <small className="helm-field-err">{error}</small>}
    </div>
  )
}

export function ProximaAccion({ contact, onSaved }) {
  const [editando, setEditando] = useState(false)
  const [texto, setTexto] = useState(contact.proxima_accion || '')
  const [cuando, setCuando] = useState(aLocal(contact.proxima_accion_at) || mananaALas(10))
  const [error, setError] = useState(null)
  const ahora = useAhora()
  const t = contact.proxima_accion_at ? new Date(contact.proxima_accion_at).getTime() : null
  const vencida = t != null && t < ahora

  async function guardar(patch) {
    const antes = { proxima_accion: contact.proxima_accion ?? null, proxima_accion_at: contact.proxima_accion_at ?? null }
    const conFecha = { ...patch, updated_at: new Date().toISOString() }
    onSaved(conFecha)
    setError(null)
    try { await updateRow('crm_contacts', contact.id, conFecha); setEditando(false) } catch (err) {
      onSaved(antes)
      setError('No se pudo guardar: ' + (err?.message || 'error'))
    }
  }

  if (editando) {
    return (
      <div className="crm-proxima editando">
        <input className="helm-input" value={texto} onChange={e => setTexto(e.target.value)} placeholder="Qué toca (llamar, enviar propuesta…)" autoFocus />
        <input className="helm-input" type="datetime-local" value={cuando} onChange={e => setCuando(e.target.value)} />
        <button type="button" className="helm-btn sm primary" onClick={() => guardar({
          proxima_accion: texto.trim() || 'Volver a contactar',
          proxima_accion_at: cuando ? new Date(cuando).toISOString() : null,
        })}><Check size={13} />Guardar</button>
        <button type="button" className="helm-btn sm" onClick={() => setEditando(false)}><X size={13} /></button>
        {error && <small className="helm-field-err">{error}</small>}
      </div>
    )
  }
  return (
    <div className={'crm-proxima' + (vencida ? ' vencida' : '') + (t ? '' : ' vacia')}>
      <Clock size={14} />
      {t ? (
        <span><b>{contact.proxima_accion || 'Próxima acción'}</b> {cuandoLegible(aLocal(contact.proxima_accion_at))}{vencida ? ' · vencida' : ''}</span>
      ) : <span>Sin próxima acción</span>}
      <button type="button" className="helm-linkbtn" onClick={() => { setTexto(contact.proxima_accion || ''); setCuando(aLocal(contact.proxima_accion_at) || mananaALas(10)); setEditando(true) }}>
        {t ? 'Cambiar' : 'Poner una'}
      </button>
      {t && (
        <button type="button" className="helm-linkbtn" onClick={() => guardar({ proxima_accion: null, proxima_accion_at: null })}>Hecha</button>
      )}
      {error && <small className="helm-field-err">{error}</small>}
    </div>
  )
}

export function CitasContacto({ contact, citas = [], onCitas, people = [] }) {
  const [nueva, setNueva] = useState(false)
  const [cuando, setCuando] = useState(mananaALas(10))
  const [error, setError] = useState(null)
  const ahora = useAhora()

  async function estado(cita, status) {
    setError(null)
    onCitas(cs => cs.map(c => c.id === cita.id ? { ...c, status } : c))
    const { error: e } = await supabase.from('helm_calls')
      .update({ status, updated_at: new Date().toISOString() }).eq('id', cita.id)
    if (e) {
      onCitas(cs => cs.map(c => c.id === cita.id ? { ...c, status: cita.status } : c))
      setError('No se pudo cambiar el estado: ' + e.message)
    }
  }

  async function crear() {
    setError(null)
    try {
      const ini = new Date(cuando)
      const closer = people.find(p => p.active !== false && String(p.name).trim() === String(contact.assigned_closer || '').trim())
      const fila = await insertRow('helm_calls', {
        client_id: contact.client_id,
        title: `Cita · ${contact.name}`,
        starts_at: ini.toISOString(),
        ends_at: new Date(ini.getTime() + 30 * 60_000).toISOString(),
        status: 'agendada', contact_id: contact.id, source: 'manual',
        assignee_id: closer?.id || null,
        attendees: contact.email ? [{ email: contact.email, name: contact.name }] : [],
      })
      onCitas(cs => [fila, ...cs])
      setNueva(false)
    } catch (err) { setError('No se pudo crear la cita: ' + (err?.message || 'error')) }
  }

  return (
    <div className="crm-citas">
      {citas.length === 0 && !nueva && <div className="crm-citas-vacio">Sin citas con este contacto.</div>}
      {citas.slice(0, 6).map(c => {
        const sinRes = citaSinResultado(c, ahora)
        return (
          <div key={c.id} className={'crm-cita' + (sinRes ? ' sin-resultado' : '')}>
            <div className="crm-cita-cab">
              <b>{fechaCita(c.starts_at)}</b>
              <span>{c.title}</span>
              {sinRes && <em><AlertTriangle size={12} />Sin resultado registrado</em>}
            </div>
            <div className="helm-segmented estado crm-cita-estados">
              {ESTADOS_CITA.map(e => (
                <button
                  key={e.key} type="button"
                  className={(c.status || 'agendada') === e.key ? 'on ' + e.key : e.key}
                  onClick={() => estado(c, e.key)}
                >{e.label}</button>
              ))}
            </div>
          </div>
        )
      })}
      {nueva ? (
        <div className="crm-proxima editando">
          <input className="helm-input" type="datetime-local" value={cuando} onChange={e => setCuando(e.target.value)} />
          <button type="button" className="helm-btn sm primary" onClick={crear}><Check size={13} />Crear cita</button>
          <button type="button" className="helm-btn sm" onClick={() => setNueva(false)}><X size={13} /></button>
        </div>
      ) : (
        <button type="button" className="helm-btn sm" onClick={() => setNueva(true)}><CalendarPlus size={13} />Nueva cita</button>
      )}
      {error && <small className="helm-field-err">{error}</small>}
    </div>
  )
}
