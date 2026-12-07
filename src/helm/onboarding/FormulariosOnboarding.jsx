// HELM — Onboarding › Formularios: los cinco, en orden (De dónde partes, Qué
// vas a vender, Tu cliente ideal, Tu oferta y Tu estrategia de contenido; ver
// ./formularios.js). Se rellenan aquí y sus
// respuestas se guardan en la Biblioteca (helm_library, en contexto), que la
// IA del perfil lee siempre. Con «Actualizar la Biblia» entran también en las
// dos Biblias, que es lo que leen el resto de agentes.
//
// Mientras se rellena, lo escrito se guarda en este navegador (localStorage)
// para no perderlo si se cierra a medias; al guardar en la Biblioteca se borra.
// Lo que ya se contestó en el Alta (y en el otro formulario) aparece puesto en
// las preguntas vacías, marcado para revisarlo.
import { useEffect, useMemo, useRef, useState } from 'react'
import { ClipboardList, Check, ArrowRight, Sparkles, Loader2, AlertTriangle, BookOpen } from 'lucide-react'
import { supabase, insertRow, updateRow, getOnboarding, onboardingApi } from '../lib'
import { Modal, FormNote } from '../ui'
import { OptionRow } from './Campos'
import { ONBOARDING_ALTA } from './alta'
import { ONBOARDING_CONTENIDO, countAnswered } from './schema'
import { buildDossier } from './knowledge'
import { FORMULARIOS_ONBOARDING, aTexto, deTexto, rellenar, respondida, avisos } from './formularios'
import './formularios.css'

const etiquetaDe = (f) => `onboarding:${f.key}`
const QUE_REFUERZA = { partida: 'tu punto de partida', foco: 'tu foco', avatar: 'el cliente ideal', oferta: 'la oferta', estrategia: 'tu estrategia de contenido' }
const claveBorrador = (clientId, f) => `helm-onb-form:${clientId}:${f.key}`

function leerBorrador(clientId, f) {
  try { return JSON.parse(localStorage.getItem(claveBorrador(clientId, f)) || 'null') } catch { return null }
}
function escribirBorrador(clientId, f, r) {
  try { localStorage.setItem(claveBorrador(clientId, f), JSON.stringify(r)) } catch { /* sin sitio: da igual */ }
}
function borrarBorrador(clientId, f) {
  try { localStorage.removeItem(claveBorrador(clientId, f)) } catch { /* nada */ }
}

const contadas = (f, r) => f.preguntas.filter(p => respondida(r?.[p.key])).length

export default function FormulariosOnboarding({ clientId }) {
  const [hechos, setHechos] = useState({})     // key → fila de la Biblioteca
  const [abierto, setAbierto] = useState(null)
  const [biblia, setBiblia] = useState(null)   // null | 'empresa' | 'contenido' | 'ok' | Error

  useEffect(() => {
    if (!FORMULARIOS_ONBOARDING.length) return
    let vivo = true
    // La Biblioteca del perfil (pocas filas), filtrada aquí por la etiqueta.
    supabase.from('helm_library').select('id, title, content, tags, updated_at')
      .eq('client_id', clientId)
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

  // Las respuestas guardadas de cada formulario, para rellenar el otro.
  const respuestasDe = useMemo(() => {
    const out = {}
    for (const f of FORMULARIOS_ONBOARDING) if (hechos[f.key]) out[f.key] = deTexto(f, hechos[f.key].content)
    return out
  }, [hechos])

  // Regenera las dos Biblias. El servidor añade al dossier estos formularios
  // (los lee de la Biblioteca); aquí va lo de siempre: el alta y, si lo hay,
  // el formulario de contenido antiguo.
  async function actualizarBiblia() {
    setBiblia('empresa')
    try {
      const [alta, contenido] = await Promise.all([
        getOnboarding(clientId, 'alta').catch(() => null),
        getOnboarding(clientId, 'contenido').catch(() => null),
      ])
      const dossier = [
        countAnswered(ONBOARDING_ALTA, alta?.answers || {}).done ? buildDossier(ONBOARDING_ALTA, alta.answers) : '',
        countAnswered(ONBOARDING_CONTENIDO, contenido?.answers || {}).done ? buildDossier(ONBOARDING_CONTENIDO, contenido.answers) : '',
      ].filter(Boolean).join('\n\n')
      await onboardingApi.generate(clientId, 'empresa', dossier, { form: 'formularios' })
      setBiblia('contenido')
      await onboardingApi.generate(clientId, 'contenido', dossier, { form: 'formularios' })
      setBiblia('ok')
    } catch (err) {
      setBiblia(err instanceof Error ? err : new Error(String(err)))
    }
  }

  if (!FORMULARIOS_ONBOARDING.length) return null
  const algunoHecho = Object.keys(hechos).length > 0
  const generando = biblia === 'empresa' || biblia === 'contenido'

  return (
    <div className="helm-onb-forms">
      <div className="helm-drawer-section" style={{ marginTop: 0 }}>Formularios</div>
      <p className="helm-settings-lead">
        Van en orden, y cada uno rellena huecos del siguiente: de dónde partes, qué vas a vender, tu cliente ideal, tu oferta y tu estrategia de contenido. Lo que respondas va a la Biblioteca, que la IA lee siempre que trabaja para este perfil.
      </p>
      <div className="helm-onb-cards">
        {FORMULARIOS_ONBOARDING.map((f, i) => {
          const fila = hechos[f.key]
          const n = fila ? contadas(f, respuestasDe[f.key]) : contadas(f, leerBorrador(clientId, f))
          return (
            <button key={f.key} type="button" className="helm-onb-card helm-onbf-card" onClick={() => setAbierto(f)}>
              <div className="helm-onb-card-ico"><ClipboardList size={18} /></div>
              <h3>{i + 1} · {f.titulo}</h3>
              <p>{f.desc}</p>
              <div className="helm-onbf-card-pie">
                <span className="helm-onb-card-tag">
                  {fila ? <><Check size={12} /> En la Biblioteca</> : n ? <>A medias, sin guardar</> : <>{f.preguntas.length} preguntas · {f.minutos} min</>}
                </span>
                <span className="helm-onbf-card-n">{n}/{f.preguntas.length} <ArrowRight size={12} /></span>
              </div>
            </button>
          )
        })}
      </div>
      {algunoHecho && (
        <div className="helm-onbf-biblia">
          <BookOpen size={16} />
          <p>
            {biblia === 'ok' ? 'Biblias actualizadas: los agentes ya trabajan con lo que has definido en estos formularios.'
              : biblia instanceof Error ? `No se pudo actualizar la Biblia: ${biblia.message}`
              : generando ? `Redactando la Biblia de ${biblia === 'empresa' ? 'la empresa' : 'contenido'}… tarda un par de minutos.`
              : 'Para que también los usen el setter, los guiones, las portadas y el resto de agentes, actualiza la Biblia. Si la habías retocado a mano, la versión anterior queda guardada en Archivos.'}
          </p>
          <button type="button" className="helm-btn" disabled={generando} onClick={actualizarBiblia}>
            {generando ? <><Loader2 size={14} className="helm-spin" /> Actualizando…</> : 'Actualizar la Biblia'}
          </button>
        </div>
      )}
      {abierto && (
        <RellenarFormulario
          clientId={clientId} form={abierto} fila={hechos[abierto.key] || null} otros={respuestasDe}
          onClose={() => setAbierto(null)}
          onGuardado={(fila) => { setHechos(h => ({ ...h, [abierto.key]: fila })); setBiblia(null) }}
        />
      )}
    </div>
  )
}

function RellenarFormulario({ clientId, form, fila, otros, onClose, onGuardado }) {
  const borrador = useRef(leerBorrador(clientId, form))
  const [r, setR] = useState(() => borrador.current || (fila ? deTexto(form, fila.content) : {}))
  const [deAlta, setDeAlta] = useState([])       // claves rellenadas desde el Alta u otro formulario
  const [guardando, setGuardando] = useState(false)
  const [guardado, setGuardado] = useState(false)
  const [error, setError] = useState(null)
  const [pidiendo, setPidiendo] = useState(null) // clave de la pregunta que está proponiendo la IA
  const [errIa, setErrIa] = useState({})

  // Lo que ya está contestado en el Alta o en el otro formulario, en las vacías.
  // Solo una vez al abrir: `otros` cambia al guardar y no hay que volver a rellenar.
  const otrosAlAbrir = useRef(otros)
  useEffect(() => {
    let vivo = true
    getOnboarding(clientId, 'alta').catch(() => null).then(alta => {
      if (!vivo) return
      setR(prev => {
        const { respuestas, puestas } = rellenar(form, prev, { alta: alta?.answers || {}, otros: otrosAlAbrir.current })
        if (puestas.length) setDeAlta(puestas)
        return respuestas
      })
    })
    return () => { vivo = false }
  }, [clientId, form])

  function set(k, v) {
    setGuardado(false)
    setDeAlta(d => d.filter(x => x !== k))
    setR(prev => {
      const next = { ...prev, [k]: v }
      escribirBorrador(clientId, form, next)
      return next
    })
  }

  async function proponer(p) {
    if (respondida(r[p.key]) && !window.confirm('Ya hay algo escrito. ¿Lo cambio por lo que proponga la IA?')) return
    setPidiendo(p.key); setErrIa(e => ({ ...e, [p.key]: null }))
    try {
      const { texto } = await onboardingApi.sugerir(clientId, form.key, p.key, r)
      set(p.key, texto || '')
    } catch (err) {
      setErrIa(e => ({ ...e, [p.key]: err?.message || 'No se pudo proponer' }))
    } finally {
      setPidiendo(null)
    }
  }

  async function guardar(e) {
    e.preventDefault()
    setError(null)
    if (!contadas(form, r)) return setError('Contesta al menos una pregunta antes de guardar.')
    setGuardando(true)
    const content = aTexto(form, r)
    try {
      const datos = {
        kind: 'documento', title: form.titulo, content, in_context: true,
        tags: ['onboarding', etiquetaDe(form)], updated_at: new Date().toISOString(),
      }
      const nueva = fila
        ? { ...fila, ...(await updateRow('helm_library', fila.id, datos)), ...datos }
        : await insertRow('helm_library', { client_id: clientId, ...datos })
      borrarBorrador(clientId, form)
      onGuardado(nueva)
      setGuardado(true)
    } catch (err) {
      setError('No se pudo guardar en la Biblioteca: ' + (err?.message || 'error'))
    } finally {
      setGuardando(false)
    }
  }

  const n = contadas(form, r)
  const total = form.preguntas.length
  const lista = avisos(form, r)
  let num = 0

  return (
    <Modal title={form.titulo} onClose={onClose} wide>
      <form onSubmit={guardar} noValidate className="helm-onbf">
        <div className="helm-onbf-cabeza">
          <div className="helm-onb-progress">
            <div className="helm-onb-progress-bar"><span style={{ '--p': total ? n / total : 0 }} /></div>
            <span className="helm-onb-progress-txt">{n} de {total} · unos {form.minutos} min</span>
          </div>
          <p className="helm-onbf-lead">{form.desc}</p>
          {borrador.current && <p className="helm-onbf-nota">Hemos recuperado lo que dejaste sin guardar en este navegador.</p>}
          {deAlta.length > 0 && (
            <p className="helm-onbf-nota">{deAlta.length === 1 ? 'Una respuesta viene' : `${deAlta.length} respuestas vienen`} de lo que ya contestaste (Alta u otro formulario). Están marcadas: revísalas.</p>
          )}
        </div>

        {form.secciones.map(s => (
          <section key={s.titulo} className="helm-onb-section helm-onbf-seccion">
            <div className="helm-onb-section-head">
              <h3>{s.titulo}</h3>
              {s.desc && <p>{s.desc}</p>}
            </div>
            {s.preguntas.map(p => {
              num += 1
              const id = `onbf-${form.key}-${p.key}`
              return (
                <div key={p.key} className={'helm-onb-q helm-onbf-q' + (respondida(r[p.key]) ? ' done' : '')}>
                  <label htmlFor={id} id={`${id}-l`}>
                    <span className={'helm-onbf-n' + (p.tipo === 'ia' ? ' ia' : '')}>{p.tipo === 'ia' ? <Sparkles size={11} /> : num}</span>
                    {p.label}
                    {deAlta.includes(p.key) && <span className="helm-onbf-tag">Ya contestado</span>}
                  </label>
                  {p.ayuda && <small className="helm-onbf-ayuda">{p.ayuda}</small>}
                  <Campo p={p} id={id} value={r[p.key]} onChange={v => set(p.key, v)} />
                  {p.tipo === 'ia' && (
                    <div className="helm-onbf-ia">
                      <button type="button" className="helm-btn" disabled={pidiendo === p.key} onClick={() => proponer(p)}>
                        {pidiendo === p.key ? <><Loader2 size={14} className="helm-spin" /> Pensando…</> : <><Sparkles size={14} /> Proponer con IA</>}
                      </button>
                      {errIa[p.key] && <small className="helm-field-err">{errIa[p.key]}</small>}
                    </div>
                  )}
                  {p.ejemplo && <div className="helm-onbf-ej"><b>Ejemplo:</b> {p.ejemplo}</div>}
                </div>
              )
            })}
          </section>
        ))}

        {lista.length > 0 && (
          <section className="helm-onbf-avisos">
            <h4><AlertTriangle size={15} /> Para que {QUE_REFUERZA[form.key] || 'esto'} quede más fuerte</h4>
            <ul>{lista.map(a => <li key={a}>{a}</li>)}</ul>
          </section>
        )}

        <FormNote>{error}</FormNote>
        <div className="helm-modal-actions helm-onbf-acciones">
          {guardado && <span className="helm-onb-save"><Check size={13} /> Guardado en la Biblioteca</span>}
          <button type="button" className="helm-btn" onClick={onClose}>{guardado ? 'Cerrar' : 'Cancelar'}</button>
          <button type="submit" className="helm-btn primary" disabled={guardando}>
            {guardando ? 'Guardando…' : fila ? 'Actualizar en la Biblioteca' : 'Guardar en la Biblioteca'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function Campo({ p, id, value, onChange }) {
  switch (p.tipo) {
    case 'opciones':
      return <div role="group" aria-labelledby={`${id}-l`}><OptionRow options={p.opciones} value={value} onChange={onChange} single /></div>
    case 'varias':
      return <div role="group" aria-labelledby={`${id}-l`}><OptionRow options={p.opciones} value={value} onChange={onChange} /></div>
    case 'escala':
      return (
        <div className="helm-onb-scale-row helm-onbf-escala" role="group" aria-labelledby={`${id}-l`}>
          {[1, 2, 3, 4, 5].map(k => (
            <button
              key={k} type="button" aria-pressed={Number(value) === k}
              className={'helm-onb-scale-n' + (Number(value) === k ? ' on' : '')}
              onClick={() => onChange(Number(value) === k ? '' : k)}
            >{k}</button>
          ))}
        </div>
      )
    case 'linea':
      return <input id={id} className="helm-input" maxLength={500} value={value || ''} onChange={e => onChange(e.target.value)} />
    default: // 'texto' e 'ia'
      return (
        <textarea
          id={id} className="helm-input helm-onb-area" rows={p.tipo === 'ia' ? 4 : 3} maxLength={4000}
          value={value || ''} onChange={e => onChange(e.target.value)}
        />
      )
  }
}
