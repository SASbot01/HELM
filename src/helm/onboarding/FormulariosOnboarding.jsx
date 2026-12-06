// HELM — Onboarding › Formularios: se rellenan aquí y sus respuestas se
// guardan solas en la Biblioteca (helm_library), en el contexto de la IA.
// Los formularios salen de ./formularios.js; sin ninguno, no se pinta nada.
import { useEffect, useState } from 'react'
import { ClipboardList, Check, ArrowRight } from 'lucide-react'
import { supabase, insertRow, updateRow } from '../lib'
import { Modal, Field, Input, Textarea, Select, FormNote } from '../ui'
import { FORMULARIOS_ONBOARDING, aTexto, deTexto } from './formularios'

const etiquetaDe = (f) => `onboarding:${f.key}`

export default function FormulariosOnboarding({ clientId }) {
  const [hechos, setHechos] = useState({})     // key → fila de la Biblioteca
  const [abierto, setAbierto] = useState(null)

  useEffect(() => {
    if (!FORMULARIOS_ONBOARDING.length) return
    let vivo = true
    supabase.from('helm_library').select('id, title, content, tags, updated_at')
      .eq('client_id', clientId).contains('tags', ['onboarding'])
      .then(({ data }) => {
        if (!vivo) return
        const m = {}
        for (const f of FORMULARIOS_ONBOARDING) {
          const fila = (data || []).find(d => Array.isArray(d.tags) && d.tags.includes(etiquetaDe(f)))
          if (fila) m[f.key] = fila
        }
        setHechos(m)
      })
    return () => { vivo = false }
  }, [clientId])

  if (!FORMULARIOS_ONBOARDING.length) return null

  return (
    <div className="helm-onb-forms">
      <div className="helm-drawer-section" style={{ marginTop: 0 }}>Formularios</div>
      <p className="helm-settings-lead">Lo que respondas aquí va directo a la Biblioteca: la IA lo lee siempre que trabaja para este perfil.</p>
      <div className="helm-onb-cards">
        {FORMULARIOS_ONBOARDING.map(f => (
          <button key={f.key} type="button" className="helm-onb-card" onClick={() => setAbierto(f)}>
            <div className="helm-onb-card-ico"><ClipboardList size={18} /></div>
            <b>{f.titulo}</b>
            {f.desc && <small>{f.desc}</small>}
            <span className="helm-onb-card-tag">
              {hechos[f.key] ? <><Check size={12} />En la Biblioteca</> : <>Rellenar<ArrowRight size={12} /></>}
            </span>
          </button>
        ))}
      </div>
      {abierto && (
        <RellenarFormulario
          clientId={clientId} form={abierto} fila={hechos[abierto.key] || null}
          onClose={() => setAbierto(null)}
          onGuardado={(fila) => { setHechos(h => ({ ...h, [abierto.key]: fila })); setAbierto(null) }}
        />
      )}
    </div>
  )
}

function RellenarFormulario({ clientId, form, fila, onClose, onGuardado }) {
  const [r, setR] = useState(() => (fila ? deTexto(form, fila.content) : {}))
  const [tocado, setTocado] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState(null)
  const set = (k, v) => setR(x => ({ ...x, [k]: v }))
  const faltan = (form.preguntas || []).filter(p => p.obligatoria && !String(r[p.key] || '').trim())

  async function guardar(e) {
    e.preventDefault()
    setTocado(true); setError(null)
    if (faltan.length) return
    setGuardando(true)
    const content = aTexto(form, r)
    try {
      const datos = {
        kind: 'documento', title: form.titulo, content, in_context: true,
        tags: ['onboarding', etiquetaDe(form)], updated_at: new Date().toISOString(),
      }
      const guardada = fila
        ? { ...fila, ...(await updateRow('helm_library', fila.id, datos)), ...datos }
        : await insertRow('helm_library', { client_id: clientId, ...datos })
      onGuardado(guardada)
    } catch (err) {
      setError('No se pudo guardar en la Biblioteca: ' + (err?.message || 'error'))
      setGuardando(false)
    }
  }

  return (
    <Modal title={form.titulo} onClose={onClose} wide>
      <form onSubmit={guardar} noValidate>
        {form.desc && <p className="helm-settings-lead">{form.desc}</p>}
        {(form.preguntas || []).map(p => (
          <Field
            key={p.key} label={p.label + (p.obligatoria ? ' *' : '')} hint={p.ayuda}
            error={tocado && p.obligatoria && !String(r[p.key] || '').trim() ? 'Esta hace falta' : null}
          >
            {p.tipo === 'texto' ? <Textarea rows={4} value={r[p.key] || ''} onChange={e => set(p.key, e.target.value)} />
              : p.tipo === 'opciones' ? (
                <Select value={r[p.key] || ''} onChange={e => set(p.key, e.target.value)}>
                  <option value="">—</option>
                  {(p.opciones || []).map(o => <option key={o} value={o}>{o}</option>)}
                </Select>
              ) : <Input value={r[p.key] || ''} onChange={e => set(p.key, e.target.value)} />}
          </Field>
        ))}
        <FormNote>{error}</FormNote>
        <div className="helm-modal-actions">
          <button type="button" className="helm-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="helm-btn primary" disabled={guardando}>
            {guardando ? 'Guardando…' : fila ? 'Actualizar en la Biblioteca' : 'Guardar en la Biblioteca'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
