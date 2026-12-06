// HELM — CRM · acciones en lote sobre los contactos marcados en la lista.
//
// Mover de etapa, asignar (responsable, caller, setter o closer), poner o
// quitar una etiqueta, descargar CSV y borrar. Borrar es solo para quien manda
// en el perfil y pide confirmarlo dos veces (la segunda, escribiendo cuántos).
// Sirve también para limpiar las fichas de prueba y los duplicados (vista
// «Pruebas y duplicados»).
import { useState } from 'react'
import { X, Download, Trash2, Tag, ArrowRightLeft, UserPlus } from 'lucide-react'
import { supabase } from '../lib'
import { descargaCSV } from './csv'

const TROZO = 100
const trozos = (lista) => {
  const out = []
  for (let i = 0; i < lista.length; i += TROZO) out.push(lista.slice(i, i + TROZO))
  return out
}

const CAMPOS_ASIGNAR = [
  { campo: 'assigned_to', label: 'Responsable' },
  { campo: 'assigned_cold_caller', label: 'Caller' },
  { campo: 'assigned_setter', label: 'Setter' },
  { campo: 'assigned_closer', label: 'Closer' },
]

export default function AccionesLote({
  seleccion, stages, people = [], services, pipelines, puedeBorrar, actor, onAplicado, onBorrados, onLimpiar,
}) {
  const [etapa, setEtapa] = useState('')
  const [campo, setCampo] = useState('assigned_to')
  const [persona, setPersona] = useState('')
  const [etiqueta, setEtiqueta] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [msg, setMsg] = useState(null)
  const n = seleccion.length
  const ids = seleccion.map(c => c.id)
  const activos = people.filter(p => p.active !== false)

  async function actualizar(patch, texto) {
    setTrabajando(true); setMsg(null)
    const ahora = new Date().toISOString()
    const completo = { ...patch, updated_at: ahora, ...(patch.status ? { actor_id: actor?.id || null, actor_nombre: actor?.nombre || null, actor_at: ahora } : {}) }
    try {
      for (const t of trozos(ids)) {
        const { error } = await supabase.from('crm_contacts').update(completo).in('id', t)
        if (error) throw error
      }
      onAplicado(ids.map(id => [id, completo]))
      setMsg({ ok: true, texto })
    } catch (err) {
      setMsg({ ok: false, texto: 'No se pudo: ' + (err?.message || 'error') })
    } finally { setTrabajando(false) }
  }

  async function etiquetar(poner) {
    const t = etiqueta.trim()
    if (!t) return
    setTrabajando(true); setMsg(null)
    const cambios = []
    try {
      // Cada contacto tiene sus etiquetas: aquí no vale un update común.
      for (const c of seleccion) {
        const actuales = Array.isArray(c.tags) ? c.tags : []
        const tags = poner ? [...new Set([...actuales, t])] : actuales.filter(x => x !== t)
        if (tags.length === actuales.length && tags.every((x, i) => x === actuales[i])) continue
        const { error } = await supabase.from('crm_contacts').update({ tags }).eq('id', c.id)
        if (error) throw error
        cambios.push([c.id, { tags }])
      }
      onAplicado(cambios)
      setMsg({ ok: true, texto: `${poner ? 'Puesta' : 'Quitada'} «${t}» en ${cambios.length} contacto${cambios.length === 1 ? '' : 's'}` })
      setEtiqueta('')
    } catch (err) {
      onAplicado(cambios)
      setMsg({ ok: false, texto: 'No se pudo: ' + (err?.message || 'error') })
    } finally { setTrabajando(false) }
  }

  async function borrar() {
    if (!window.confirm(`¿Borrar ${n} contacto${n === 1 ? '' : 's'} con su historial? No se puede deshacer.`)) return
    const escrito = window.prompt(`Para confirmar, escribe el número de contactos que vas a borrar (${n}).`)
    if (String(escrito || '').trim() !== String(n)) { setMsg({ ok: false, texto: 'No coincide: no se ha borrado nada.' }); return }
    setTrabajando(true); setMsg(null)
    try {
      for (const t of trozos(ids)) {
        const { error } = await supabase.from('crm_contacts').delete().in('id', t)
        if (error) throw error
      }
      onBorrados(ids)
    } catch (err) {
      setMsg({ ok: false, texto: 'No se pudo borrar: ' + (err?.message || 'error') })
    } finally { setTrabajando(false) }
  }

  return (
    <div className="crm-lote" role="toolbar" aria-label="Acciones con los contactos marcados">
      <div className="crm-lote-n">
        <b>{n}</b> marcado{n === 1 ? '' : 's'}
        <button type="button" className="helm-linkbtn" onClick={onLimpiar}><X size={13} />Quitar marca</button>
      </div>

      <div className="crm-lote-grupo">
        <ArrowRightLeft size={14} />
        <select className="helm-input" value={etapa} onChange={e => setEtapa(e.target.value)} aria-label="Etapa">
          <option value="">Mover a etapa…</option>
          {stages.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
        <button type="button" className="helm-btn sm" disabled={!etapa || trabajando}
          onClick={() => actualizar({ status: etapa, substages: [] }, `Movidos a «${stages.find(s => s.key === etapa)?.label}»`)}
        >Mover</button>
      </div>

      <div className="crm-lote-grupo">
        <UserPlus size={14} />
        <select className="helm-input" value={campo} onChange={e => setCampo(e.target.value)} aria-label="Papel">
          {CAMPOS_ASIGNAR.map(c => <option key={c.campo} value={c.campo}>{c.label}</option>)}
        </select>
        <select className="helm-input" value={persona} onChange={e => setPersona(e.target.value)} aria-label="Persona">
          <option value="">¿A quién?</option>
          <option value="__nadie__">Nadie (quitar)</option>
          {activos.map(p => <option key={p.id} value={p.name}>{p.name}</option>)}
        </select>
        <button type="button" className="helm-btn sm" disabled={!persona || trabajando}
          onClick={() => actualizar({ [campo]: persona === '__nadie__' ? (campo === 'assigned_to' ? '' : null) : persona },
            persona === '__nadie__' ? 'Asignación quitada' : `Asignados a ${persona}`)}
        >Asignar</button>
      </div>

      <div className="crm-lote-grupo">
        <Tag size={14} />
        <input className="helm-input" value={etiqueta} onChange={e => setEtiqueta(e.target.value)} placeholder="Etiqueta" aria-label="Etiqueta" />
        <button type="button" className="helm-btn sm" disabled={!etiqueta.trim() || trabajando} onClick={() => etiquetar(true)}>Poner</button>
        <button type="button" className="helm-btn sm" disabled={!etiqueta.trim() || trabajando} onClick={() => etiquetar(false)}>Quitar</button>
      </div>

      <div className="crm-lote-grupo">
        <button type="button" className="helm-btn sm" onClick={() => descargaCSV(seleccion, { stages, services, pipelines }, 'contactos-marcados')}>
          <Download size={13} />CSV
        </button>
        {puedeBorrar && (
          <button type="button" className="helm-btn sm danger" disabled={trabajando} onClick={borrar}>
            <Trash2 size={13} />Borrar
          </button>
        )}
      </div>

      {msg && <div className={'crm-lote-msg' + (msg.ok ? ' ok' : ' mal')}>{msg.texto}</div>}
    </div>
  )
}
