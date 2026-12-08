// HELM — Business Scaling: «El Método Business Scaling · por Laurent Behot».
//
// El apartado de Conocimiento que va debajo de Onboarding. Es la app de
// formación de Laurent dentro de HELM:
//   Hoy        → lo primero al entrar: la clase que toca y lo que Laurent ha revisado.
//   Ruta       → las fases y sus clases. Cada clase: el audio de Laurent arriba,
//                el resumen, «Hoy haces» y «Te llevas», y debajo la herramienta:
//                Laurent A.I pregunta de una en una y escribe el entregable.
//   Dudas      → un chat para cualquier duda, que también entrega guías en PDF.
//   Mi negocio → todo lo construido, por fases, con su PDF.
//   Alumnos    → solo la plataforma: revisiones pendientes y progreso de cada perfil.
//
// Dónde vive cada cosa:
//   · El progreso (alumno, chats, clases hechas, calculadoras): helm_onboarding,
//     form 'scaling', autoguardado como el resto de formularios.
//   · Los entregables: la Biblioteca del perfil (etiquetas 'scaling' y
//     'scaling:<clase>'), que leen las clases siguientes, la Biblia y los agentes.
//   · Audios y notas de Laurent, y las revisiones: api/scaling.js (migración 144).
// Las clases: ../scaling/curso.js.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Sun, Map as IconoRuta, MessageCircleQuestion, Briefcase, Users, ArrowLeft, ArrowRight, Check, Loader2, Mic, MicOff,
  Send, Sparkles, FileDown, Pencil, Upload, Trash2, Headphones, CheckCircle2, Clock, AlertTriangle, BookOpen, Eye, PenLine, Lock, Flag,
} from 'lucide-react'
import { supabase, getOnboarding, saveOnboardingDraft, scalingApi } from '../lib'
import { Modal, FormNote } from '../ui'
import {
  MARCA, FASES, CLASES, claseDe, siguienteDe, progresoDe, ETIQUETA, nombreFase,
  calcNumero, calcPrecio, CALC_NUMERO_DEFECTO, CALC_PRECIO_DEFECTO,
} from '../scaling/curso'
import { abrirPDF, mdAHtml } from '../scaling/pdf'
import './businessScaling.css'

const FORM = 'scaling'

// El markdown de Laurent A.I, igual que en el PDF (tablas, pasos numerados,
// huecos [por definir]). mdAHtml escapa todo el texto antes de dar formato.
function Markdown({ text }) {
  return <div className="bs-md" dangerouslySetInnerHTML={{ __html: mdAHtml(text) }} />
}
const eur = (n) => (Number.isFinite(Number(n)) ? Number(n).toLocaleString('es-ES', { maximumFractionDigits: 0 }) + ' €' : '—')
const numero = (n) => (Number.isFinite(Number(n)) ? Number(n).toLocaleString('es-ES', { maximumFractionDigits: 0 }) : '—')
const fechaCorta = (f) => (f ? new Date(f).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : '')

// El timón de la marca: negro con el pomo de arriba en naranja.
export function Timon({ size = 28, color = 'currentColor' }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true" className="bs-timon">
      <g stroke={color} fill="none" strokeWidth="6" strokeLinecap="round">
        <circle cx="50" cy="50" r="25" />
        <line x1="50" y1="25" x2="50" y2="12" /><line x1="50" y1="75" x2="50" y2="90" />
        <line x1="25" y1="50" x2="10" y2="50" /><line x1="75" y1="50" x2="90" y2="50" />
        <line x1="32" y1="32" x2="22" y2="22" /><line x1="68" y1="68" x2="78" y2="78" />
        <line x1="32" y1="68" x2="22" y2="78" /><line x1="68" y1="32" x2="78" y2="22" />
      </g>
      <circle cx="50" cy="50" r="8" fill={color} />
      <circle cx="50" cy="9" r="7" fill={MARCA.naranja} />
      <g fill={color}>
        <circle cx="50" cy="91" r="5" /><circle cx="9" cy="50" r="5" /><circle cx="91" cy="50" r="5" />
        <circle cx="20" cy="20" r="5" /><circle cx="80" cy="80" r="5" /><circle cx="20" cy="80" r="5" /><circle cx="80" cy="20" r="5" />
      </g>
    </svg>
  )
}

function AvatarIA({ size = 34 }) {
  return <span className="bs-avatar" style={{ width: size, height: size }}><Timon size={size * 0.62} color="#fff" /><i /></span>
}

// ── Dictado por voz (Web Speech API, si el navegador la tiene) ───────────
function useDictado(onTexto) {
  const [oyendo, setOyendo] = useState(false)
  const rec = useRef(null)
  const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null
  const parar = useCallback(() => { try { rec.current?.stop() } catch { /* ya parado */ } setOyendo(false) }, [])
  const empezar = useCallback(() => {
    if (!SR) return
    const r = new SR()
    r.lang = 'es-ES'; r.continuous = true; r.interimResults = false
    r.onresult = (e) => {
      const t = Array.from(e.results).slice(e.resultIndex).filter(x => x.isFinal).map(x => x[0].transcript).join(' ')
      if (t.trim()) onTexto(t.trim())
    }
    r.onend = () => setOyendo(false)
    r.onerror = () => setOyendo(false)
    rec.current = r
    r.start(); setOyendo(true)
  }, [SR, onTexto])
  useEffect(() => () => { try { rec.current?.stop() } catch { /* nada */ } }, [])
  return { puede: Boolean(SR), oyendo, empezar, parar }
}

// ── Chat con Laurent A.I (el de cada clase y el de Dudas) ─────────────────
function Chat({ mensajes, onEnviar, ocupado, placeholder, vacio, renderMensaje }) {
  const [texto, setTexto] = useState('')
  const fin = useRef(null)
  const anade = useCallback((t) => setTexto(x => (x ? x.trimEnd() + ' ' : '') + t), [])
  const dictado = useDictado(anade)
  useEffect(() => { fin.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [mensajes.length, ocupado])
  const enviar = () => {
    const t = texto.trim()
    if (!t || ocupado) return
    dictado.parar(); setTexto(''); onEnviar(t)
  }
  return (
    <div className="bs-chat">
      <div className="bs-chat-cab"><AvatarIA /><div><b>{MARCA.ia}</b><span>{MARCA.iaSub}</span></div></div>
      <div className="bs-chat-lista">
        {!mensajes.length && !ocupado && vacio}
        {mensajes.map((m, i) => (
          <div key={i} className={'bs-msg ' + (m.role === 'user' ? 'yo' : 'ia')}>
            {renderMensaje ? renderMensaje(m, i) : (m.role === 'user' ? <p>{m.content}</p> : <Markdown text={m.content} />)}
          </div>
        ))}
        {ocupado && <div className="bs-msg ia escribe"><Loader2 size={14} className="spin" /> {MARCA.ia} está escribiendo…</div>}
        <div ref={fin} />
      </div>
      <div className="bs-chat-entrada">
        <textarea
          value={texto} rows={2} placeholder={placeholder}
          onChange={e => setTexto(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar() } }}
        />
        {dictado.puede && (
          <button type="button" className={'bs-icono' + (dictado.oyendo ? ' on' : '')} title={dictado.oyendo ? 'Parar el dictado' : 'Dictar por voz'}
            onClick={dictado.oyendo ? dictado.parar : dictado.empezar}>
            {dictado.oyendo ? <MicOff size={17} /> : <Mic size={17} />}
          </button>
        )}
        <button type="button" className="bs-enviar" onClick={enviar} disabled={ocupado || !texto.trim()} aria-label="Enviar"><Send size={16} /></button>
      </div>
    </div>
  )
}

// ── Audio de la clase ─────────────────────────────────────────────────────
function Audio({ titulo, material, editar, onSubir, onQuitar }) {
  const [vel, setVel] = useState(1)
  const ref = useRef(null)
  const [subiendo, setSubiendo] = useState(false)
  const [error, setError] = useState(null)
  const input = useRef(null)
  useEffect(() => { if (ref.current) ref.current.playbackRate = vel }, [vel])
  async function sube(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setSubiendo(true); setError(null)
    try { await onSubir(f) } catch (err) { setError(err.message) } finally { setSubiendo(false) }
  }
  const url = material?.audio_url
  if (!url && !editar) return null
  return (
    <div className="bs-audio">
      <div className="bs-audio-cab">
        <Headphones size={18} />
        <div><b>{titulo}</b><span>{url ? `La explica ${MARCA.autor}` : 'Esta clase aún no tiene audio'}</span></div>
        {url && (
          <div className="bs-vel">
            {[1, 1.25, 1.5, 2].map(v => <button key={v} type="button" className={vel === v ? 'on' : ''} onClick={() => setVel(v)}>{String(v).replace('.', ',')}×</button>)}
          </div>
        )}
      </div>
      {url && <audio ref={ref} src={url} controls preload="metadata" />}
      {editar && (
        <div className="bs-audio-editar">
          <input ref={input} type="file" accept="audio/*" hidden onChange={sube} />
          <button type="button" className="helm-btn sm" onClick={() => input.current?.click()} disabled={subiendo}>
            {subiendo ? <Loader2 size={14} className="spin" /> : <Upload size={14} />} {url ? 'Cambiar audio' : 'Subir audio'}
          </button>
          {url && <button type="button" className="helm-btn sm" onClick={onQuitar}><Trash2 size={14} /> Quitar</button>}
          {material?.audio_nombre && <small>{material.audio_nombre}</small>}
          {error && <FormNote>{error}</FormNote>}
        </div>
      )}
    </div>
  )
}

// ── Calculadoras (0.2 y 1.7) ─────────────────────────────────────────────
function CampoNum({ label, value, onChange, suf }) {
  return (
    <label className="bs-campo">
      <span>{label}</span>
      <div><input type="number" inputMode="decimal" value={value ?? ''} onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value))} />{suf && <em>{suf}</em>}</div>
    </label>
  )
}

function Calculadora({ tipo, valores, onCambio, objetivo }) {
  if (tipo === 'numero') {
    const v = { ...CALC_NUMERO_DEFECTO, ...(objetivo ? { objetivo } : {}), ...valores }
    const r = calcNumero(v)
    const set = (k) => (x) => onCambio({ ...v, [k]: x })
    return (
      <div className="bs-calc">
        <h3>Tu número</h3>
        <div className="bs-calc-campos">
          <CampoNum label="Objetivo al mes" value={v.objetivo} onChange={set('objetivo')} suf="€" />
          <CampoNum label="Precio de tu oferta" value={v.precio} onChange={set('precio')} suf="€" />
          <CampoNum label="Cierre en llamada" value={v.cierre} onChange={set('cierre')} suf="%" />
          <CampoNum label="Conversaciones que agendan" value={v.agenda} onChange={set('agenda')} suf="%" />
          <CampoNum label="Mensajes que responden" value={v.respuesta} onChange={set('respuesta')} suf="%" />
          <CampoNum label="Días laborables" value={v.dias} onChange={set('dias')} />
        </div>
        <div className="bs-embudo">
          {[['Ventas al mes', r.ventas], ['Llamadas al mes', r.llamadas], ['Conversaciones', r.conversaciones], ['Mensajes al mes', r.mensajes]].map(([l, n], i) => (
            <div key={l} style={{ '--w': `${100 - i * 14}%` }}><b>{numero(n)}</b><span>{l}</span></div>
          ))}
        </div>
        <p className="bs-calc-dia">Tu número del día: <b>{numero(r.mensajesDia)} mensajes</b> · {numero(r.llamadasSemana)} llamadas a la semana</p>
      </div>
    )
  }
  if (tipo === 'precio') {
    const v = { ...CALC_PRECIO_DEFECTO, ...valores }
    const r = calcPrecio(v)
    const set = (k) => (x) => onCambio({ ...v, [k]: x })
    return (
      <div className="bs-calc">
        <h3>Tu precio por hora real</h3>
        <div className="bs-calc-campos">
          <CampoNum label="Precio de tu oferta" value={v.precio} onChange={set('precio')} suf="€" />
          <CampoNum label="Horas de entrega por cliente" value={v.horas} onChange={set('horas')} suf="h" />
          <CampoNum label="Horas extra (gestión, mensajes…)" value={v.fijas} onChange={set('fijas')} suf="h" />
          <CampoNum label="Lo que vale el resultado al cliente" value={v.valor} onChange={set('valor')} suf="€" />
        </div>
        <div className="bs-calc-res">
          <div><b>{eur(r.porHora)}</b><span>por hora real</span></div>
          <div><b>{String(r.proporcion).replace('.', ',')}×</b><span>vale el resultado frente al precio</span></div>
        </div>
      </div>
    )
  }
  return null
}

// ── Lector del documento entero, antes de descargarlo ────────────────────
function Lector({ titulo, texto, onCerrar, onPDF }) {
  const [copiado, setCopiado] = useState(false)
  return (
    <Modal title={titulo} onClose={onCerrar} wide>
      <div className="bs-lector">
        <div className="bs-lector-marca"><Timon size={22} /> <span>{MARCA.firma}</span></div>
        <Markdown text={texto} />
      </div>
      <div className="bs-lector-pie">
        <button type="button" className="helm-btn" onClick={() => { navigator.clipboard?.writeText(texto); setCopiado(true) }}>{copiado ? <Check size={14} /> : null} {copiado ? 'Copiado' : 'Copiar texto'}</button>
        <button type="button" className="helm-btn primary bs-negro" onClick={onPDF}><FileDown size={14} /> Descargar PDF</button>
      </div>
    </Modal>
  )
}

// ── El entregable de una clase ───────────────────────────────────────────
function Entregable({ clientId, clase, fila, revision, onGuardado, onPedirRevision }) {
  const [editando, setEditando] = useState(false)
  const [texto, setTexto] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState(null)
  const [leer, setLeer] = useState(false)
  const [pidiendo, setPidiendo] = useState(null) // null | texto del mensaje
  const titulo = String(fila.title || '').replace(/^\d+\.\d+\s*·\s*/, '')
  const pdf = () => abrirPDF({ titulo, sub: `Clase ${clase.id} · ${clase.titulo}`, partes: [{ md: fila.content }] })

  async function guardar() {
    setGuardando(true); setError(null)
    try { await scalingApi.guardar(clientId, clase.id, titulo, texto); onGuardado({ ...fila, content: texto }); setEditando(false) } catch (e) { setError(e.message) } finally { setGuardando(false) }
  }
  async function pedir() {
    setGuardando(true); setError(null)
    try { await onPedirRevision(pidiendo || ''); setPidiendo(null) } catch (e) { setError(e.message) } finally { setGuardando(false) }
  }

  return (
    <div className="bs-entregable">
      <div className="bs-entregable-cab">
        <div><span className="bs-eyebrow">Tu entregable</span><h3>{titulo}</h3></div>
        {revision && (
          <span className={'bs-rev ' + revision.estado}>
            {revision.estado === 'pendiente' ? <><Clock size={13} /> En revisión</> : revision.estado === 'aprobada' ? <><CheckCircle2 size={13} /> Aprobado por Laurent</> : <><AlertTriangle size={13} /> Laurent pide cambios</>}
          </span>
        )}
      </div>
      {revision?.comentario && revision.estado !== 'pendiente' && <blockquote className="bs-comentario"><b>Laurent:</b> {revision.comentario}</blockquote>}
      {editando ? (
        <textarea className="bs-editor" value={texto} onChange={e => setTexto(e.target.value)} rows={16} />
      ) : (
        <div className="bs-entregable-cuerpo" onClick={() => setLeer(true)} role="button" tabIndex={0}><Markdown text={fila.content} /></div>
      )}
      {error && <FormNote>{error}</FormNote>}
      <div className="bs-entregable-pie">
        {editando ? (
          <>
            <button type="button" className="helm-btn" onClick={() => setEditando(false)}>Cancelar</button>
            <button type="button" className="helm-btn primary bs-negro" onClick={guardar} disabled={guardando}>{guardando ? <Loader2 size={14} className="spin" /> : <Check size={14} />} Guardar</button>
          </>
        ) : (
          <>
            <button type="button" className="helm-btn sm" onClick={() => setLeer(true)}><Eye size={14} /> Leer completo</button>
            <button type="button" className="helm-btn sm" onClick={() => { setTexto(fila.content); setEditando(true) }}><Pencil size={14} /> Editar</button>
            <button type="button" className="helm-btn sm" onClick={pdf}><FileDown size={14} /> PDF</button>
            {revision?.estado !== 'pendiente' && <button type="button" className="helm-btn sm" onClick={() => setPidiendo('')}><PenLine size={14} /> Pedir revisión a Laurent</button>}
          </>
        )}
      </div>
      {pidiendo != null && (
        <Modal title="Pedir revisión a Laurent" onClose={() => setPidiendo(null)}>
          <p className="bs-lead">Laurent verá este entregable tal como está ahora. Si quieres, déjale un mensaje.</p>
          <textarea className="bs-editor" rows={4} value={pidiendo} onChange={e => setPidiendo(e.target.value)} placeholder="¿Qué te gustaría que mirase?" />
          <div className="bs-entregable-pie">
            <button type="button" className="helm-btn" onClick={() => setPidiendo(null)}>Cancelar</button>
            <button type="button" className="helm-btn primary bs-negro" onClick={pedir} disabled={guardando}>{guardando ? <Loader2 size={14} className="spin" /> : <Send size={14} />} Enviar a Laurent</button>
          </div>
        </Modal>
      )}
      {leer && <Lector titulo={titulo} texto={fila.content} onCerrar={() => setLeer(false)} onPDF={pdf} />}
    </div>
  )
}

// ── Una clase ─────────────────────────────────────────────────────────────
function Clase({ clientId, clase, estado, cambiaClase, alumno, entregable, onEntregable, material, editar, onMaterial, revision, onPedirRevision, onVolver, onAbrir }) {
  const datos = estado.clases?.[clase.id] || {}
  const mensajes = datos.chat || []
  const [ocupado, setOcupado] = useState(false)
  const [creando, setCreando] = useState(false)
  const [error, setError] = useState(null)
  const [nota, setNota] = useState(null)
  const sig = siguienteDe(clase.id)
  const fase = FASES.find(f => f.n === clase.fase)

  const pregunta = useCallback(async (lista) => {
    setOcupado(true); setError(null)
    try {
      const r = await scalingApi.chat(clientId, clase.id, lista, alumno, datos.calc)
      cambiaClase(clase.id, d => ({ ...d, chat: [...lista, { role: 'assistant', content: r.texto }] }))
    } catch (e) { setError(e.message) } finally { setOcupado(false) }
  }, [clientId, clase.id, alumno, datos.calc, cambiaClase])

  async function crear() {
    setCreando(true); setError(null)
    try {
      const r = await scalingApi.entregable(clientId, clase.id, mensajes, alumno, datos.calc)
      onEntregable({ id: r.id, title: `${clase.id} · ${r.titulo}`, content: r.texto, tags: [ETIQUETA, `scaling:${clase.id}`] })
    } catch (e) { setError(e.message) } finally { setCreando(false) }
  }

  const hablado = mensajes.some(m => m.role === 'user')
  return (
    <div className="bs-clase">
      <button type="button" className="bs-volver" onClick={onVolver}><ArrowLeft size={15} /> Ruta</button>
      <div className="bs-clase-cab">
        <span className="bs-eyebrow">{nombreFase(fase)}{clase.cuando ? ` · ${clase.cuando}` : ''}</span>
        <h2><span className="bs-num">{clase.id}</span> {clase.titulo}</h2>
      </div>

      <Audio
        titulo={`Clase ${clase.id}`} material={material} editar={editar}
        onSubir={async (f) => { await scalingApi.subirAudio(clase.id, f); await onMaterial() }}
        onQuitar={async () => { await scalingApi.guardarMaterial(clase.id, { quitarAudio: true }); await onMaterial() }}
      />
      {(material?.nota || editar) && (
        <div className="bs-nota">
          <b>Nota de Laurent</b>
          {editar && nota != null ? (
            <>
              <textarea className="bs-editor" rows={3} value={nota} onChange={e => setNota(e.target.value)} />
              <div className="bs-entregable-pie">
                <button type="button" className="helm-btn sm" onClick={() => setNota(null)}>Cancelar</button>
                <button type="button" className="helm-btn sm primary bs-negro" onClick={async () => { await scalingApi.guardarMaterial(clase.id, { nota }); setNota(null); await onMaterial() }}>Guardar nota</button>
              </div>
            </>
          ) : (
            <p>{material?.nota || <i>Sin nota.</i>} {editar && <button type="button" className="bs-link" onClick={() => setNota(material?.nota || '')}>Editar</button>}</p>
          )}
        </div>
      )}

      <p className="bs-resumen">{clase.resumen}</p>
      <div className="bs-dos">
        <div><span className="bs-punto negro" /><b>Hoy haces</b><p>{clase.haces}</p></div>
        <div><span className="bs-punto naranja" /><b>Te llevas</b><p>{clase.llevas}</p></div>
      </div>

      {clase.calculadora && (
        <Calculadora tipo={clase.calculadora} valores={datos.calc} objetivo={alumno.objetivo}
          onCambio={(calc) => cambiaClase(clase.id, d => ({ ...d, calc }))} />
      )}

      <Chat
        mensajes={mensajes} ocupado={ocupado}
        placeholder="Escribe o dicta tu respuesta…"
        onEnviar={(t) => pregunta([...mensajes, { role: 'user', content: t }])}
        vacio={(
          <div className="bs-chat-vacio">
            <p>{MARCA.ia} te hará unas preguntas para construir contigo «{clase.entregable.titulo}».</p>
            <button type="button" className="helm-btn primary bs-negro" onClick={() => pregunta([])}><Sparkles size={14} /> Empezar</button>
          </div>
        )}
      />
      {error && <FormNote>{error}</FormNote>}

      {entregable ? (
        <>
          <Entregable clientId={clientId} clase={clase} fila={entregable} revision={revision} onGuardado={onEntregable} onPedirRevision={onPedirRevision} />
          {hablado && <button type="button" className="bs-link" onClick={crear} disabled={creando}>{creando ? 'Rehaciendo…' : 'Rehacer el entregable con la conversación'}</button>}
        </>
      ) : (
        <div className="bs-crear">
          <button type="button" className="helm-btn primary bs-negro" onClick={crear} disabled={!hablado || creando}>
            {creando ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />} Crear mi entregable
          </button>
          {!hablado && <small>Habla antes con {MARCA.ia}: el entregable sale de lo que le cuentes.</small>}
        </div>
      )}

      <div className="bs-clase-pie">
        <button type="button" className={'helm-btn' + (datos.hecha ? '' : ' primary bs-negro')}
          onClick={() => cambiaClase(clase.id, d => ({ ...d, hecha: !d.hecha, hechaAt: d.hecha ? null : new Date().toISOString() }))}>
          {datos.hecha ? <><CheckCircle2 size={15} /> Hecha</> : <><Check size={15} /> Marcar como hecha</>}
        </button>
        {sig && <button type="button" className="helm-btn" onClick={() => onAbrir(sig.id)}>Siguiente: {sig.id} {sig.titulo} <ArrowRight size={15} /></button>}
      </div>
    </div>
  )
}

// ── Ruta ──────────────────────────────────────────────────────────────────
function Escala({ objetivo, hechas, total }) {
  const pct = total ? Math.round((hechas / total) * 100) : 0
  return (
    <div className="bs-escala">
      <div className="bs-escala-barra"><i style={{ width: `${pct}%` }} /><b style={{ left: `${pct}%` }} /></div>
      <div className="bs-escala-pie"><span>0 €</span><span>{hechas} de {total} clases</span><span>{eur(objetivo || 10000)} al mes</span></div>
    </div>
  )
}

function Ruta({ estado, material, onAbrir, alumno, editar }) {
  const p = progresoDe(estado)
  return (
    <div className="bs-ruta">
      <Escala objetivo={alumno.objetivo} hechas={p.hechas} total={p.total} />
      {[...FASES.filter(f => !f.transversal), ...FASES.filter(f => f.transversal)].map(f => (
        <section key={f.n} className={'bs-fase' + (f.pendiente ? ' pendiente' : '') + (f.transversal ? ' transversal' : '')}>
          <div className="bs-fase-cab">
            <span className="bs-fase-n">{f.n}</span>
            <div><h3>{f.pendiente ? `Fase ${f.n}` : f.titulo}</h3><p>{f.lema}</p></div>
            {!f.pendiente && <span className="bs-fase-cuenta">{f.clases.filter(c => estado.clases?.[c.id]?.hecha).length}/{f.clases.length}</span>}
            {f.pendiente && <Lock size={15} />}
          </div>
          {!f.pendiente && (
            <div className="bs-fase-clases">
              {f.clases.map(c => {
                const hecha = estado.clases?.[c.id]?.hecha
                const toca = p.toca?.id === c.id
                return (
                  <button key={c.id} type="button" className={'bs-fila' + (hecha ? ' hecha' : '') + (toca ? ' toca' : '')} onClick={() => onAbrir(c.id)}>
                    <span className="bs-fila-n">{hecha ? <Check size={13} /> : c.id}</span>
                    <span className="bs-fila-t">{c.titulo}</span>
                    {material[c.id]?.audio_url ? <Headphones size={14} className="bs-fila-ico" /> : (editar && <small className="bs-sin-audio">sin audio</small>)}
                    {c.cuando && !hecha && <small className="bs-sin-audio">{c.cuando}</small>}
                    {toca && <em>Te toca</em>}
                  </button>
                )
              })}
            </div>
          )}
          {f.hito && <p className="bs-hito"><Flag size={13} /> <b>{f.transversal ? 'Hito' : 'Hito para avanzar'}:</b> {f.hito}</p>}
        </section>
      ))}
    </div>
  )
}

// ── Hoy ───────────────────────────────────────────────────────────────────
function Hoy({ estado, alumno, revisiones, onAbrir, onIr }) {
  const p = progresoDe(estado)
  const hora = new Date().getHours()
  const saludo = hora >= 6 && hora < 14 ? 'Buenos días' : hora >= 14 && hora < 21 ? 'Buenas tardes' : 'Buenas noches'
  const vistas = revisiones.filter(r => r.estado !== 'pendiente' && r.revisada_at).slice(0, 3)
  return (
    <div className="bs-hoy">
      <h2>{saludo}{alumno.nombre ? `, ${alumno.nombre}` : ''}.</h2>
      {p.toca ? (
        <button type="button" className="bs-toca" onClick={() => onAbrir(p.toca.id)}>
          <span className="bs-eyebrow">Hoy te toca</span>
          <b>{p.toca.id} · {p.toca.titulo}</b>
          <p>{p.toca.haces}</p>
          <span className="bs-toca-ir">Empezar <ArrowRight size={16} /></span>
        </button>
      ) : (
        <div className="bs-toca"><span className="bs-eyebrow">Ruta completada</span><b>Has hecho todas las clases disponibles.</b><p>Las siguientes fases llegan pronto.</p></div>
      )}
      <div className="bs-hoy-cifras">
        <div><b>{p.hechas}/{p.total}</b><span>clases hechas</span></div>
        <div><b>{eur(alumno.objetivo)}</b><span>tu objetivo al mes</span></div>
        <div><b>{revisiones.filter(r => r.estado === 'pendiente').length}</b><span>en revisión</span></div>
      </div>
      {vistas.length > 0 && (
        <div className="bs-hoy-revs">
          <h3>Laurent ha revisado</h3>
          {vistas.map(r => (
            <button key={r.id} type="button" className="bs-fila" onClick={() => onAbrir(r.clase)}>
              {r.estado === 'aprobada' ? <CheckCircle2 size={15} className="ok" /> : <AlertTriangle size={15} className="aviso" />}
              <span className="bs-fila-t">{r.clase} · {claseDe(r.clase)?.titulo} — {r.estado === 'aprobada' ? 'aprobado' : 'pide cambios'}</span>
              <small>{fechaCorta(r.revisada_at)}</small>
            </button>
          ))}
        </div>
      )}
      <button type="button" className="bs-link" onClick={() => onIr('dudas')}><MessageCircleQuestion size={14} /> ¿Atascado? Pregúntale a {MARCA.ia}</button>
    </div>
  )
}

// ── Dudas ─────────────────────────────────────────────────────────────────
const EJEMPLOS = [
  'Hazme una guía paso a paso para mi primer DM en frío',
  '¿Cómo sé si mi nicho es demasiado amplio?',
  '¿Qué pongo en la garantía de mi oferta?',
  'Dame un guion para pedir entrevistas a mi avatar',
  '¿Cuántos mensajes tengo que mandar al día?',
  'Resúmeme mi oferta en un párrafo',
]

function Dudas({ clientId, estado, cambiaEstado, alumno }) {
  const mensajes = estado.dudas || []
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState(null)
  const [leer, setLeer] = useState(null)
  async function enviar(t) {
    const lista = [...mensajes, { role: 'user', content: t }]
    cambiaEstado(e => ({ ...e, dudas: lista }))
    setOcupado(true); setError(null)
    try {
      const r = await scalingApi.dudas(clientId, lista.map(({ role, content }) => ({ role, content })), alumno)
      cambiaEstado(e => ({ ...e, dudas: [...lista, { role: 'assistant', content: r.texto, documento: r.documento || null }] }))
    } catch (e) { setError(e.message) } finally { setOcupado(false) }
  }
  const pdfDe = (m) => abrirPDF({ titulo: m.documento?.titulo || 'Guía de Business Scaling', partes: [{ md: m.content }] })
  return (
    <div className="bs-dudas">
      <Chat
        mensajes={mensajes} ocupado={ocupado} onEnviar={enviar}
        placeholder="Pregunta lo que quieras del método o de tu negocio…"
        vacio={(
          <div className="bs-chat-vacio">
            <p>Qué puedes pedirme:</p>
            <div className="bs-ejemplos">{EJEMPLOS.map(e => <button key={e} type="button" onClick={() => enviar(e)}>{e}</button>)}</div>
          </div>
        )}
        renderMensaje={(m) => (m.role === 'user' ? <p>{m.content}</p> : m.documento ? (
          <div className="bs-doc">
            <div className="bs-doc-cab"><BookOpen size={15} /><b>{m.documento.titulo}</b></div>
            <div className="bs-doc-vista" onClick={() => setLeer(m)} role="button" tabIndex={0}><Markdown text={m.content} /></div>
            <div className="bs-entregable-pie">
              <button type="button" className="helm-btn sm" onClick={() => setLeer(m)}><Eye size={14} /> Leer completo</button>
              <button type="button" className="helm-btn sm primary bs-negro" onClick={() => pdfDe(m)}><FileDown size={14} /> Descargar PDF</button>
            </div>
          </div>
        ) : (
          <>
            <Markdown text={m.content} />
            <button type="button" className="bs-link" onClick={() => pdfDe({ ...m, documento: { titulo: 'Respuesta de Business Scaling' } })}><FileDown size={13} /> Convertir en PDF</button>
          </>
        ))}
      />
      {error && <FormNote>{error}</FormNote>}
      {mensajes.length > 0 && <button type="button" className="bs-link" onClick={() => cambiaEstado(e => ({ ...e, dudas: [] }))}>Empezar una conversación nueva</button>}
      {leer && <Lector titulo={leer.documento.titulo} texto={leer.content} onCerrar={() => setLeer(null)} onPDF={() => pdfDe(leer)} />}
    </div>
  )
}

// ── Mi negocio ────────────────────────────────────────────────────────────
function MiNegocio({ estado, entregables, onAbrir, alumno }) {
  const con = FASES.filter(f => !f.pendiente)
  const todos = CLASES.filter(c => entregables[c.id])
  const todoPDF = () => abrirPDF({
    titulo: alumno.nombre ? `El negocio de ${alumno.nombre}` : 'Mi negocio',
    sub: `${todos.length} entregables`,
    partes: todos.map(c => ({ titulo: `${c.id} · ${String(entregables[c.id].title).replace(/^\d+\.\d+\s*·\s*/, '')}`, md: entregables[c.id].content })),
  })
  return (
    <div className="bs-negocio">
      <div className="bs-fases-grid">
        {con.map(f => {
          const h = f.clases.filter(c => estado.clases?.[c.id]?.hecha).length
          return (
            <div key={f.n} className="bs-fase-card">
              <span className="bs-fase-n">{f.n}</span><b>{f.titulo}</b>
              <div className="bs-barra"><i style={{ width: `${f.clases.length ? (h / f.clases.length) * 100 : 0}%` }} /></div>
              <small>{h} de {f.clases.length}</small>
            </div>
          )
        })}
      </div>
      <div className="bs-negocio-cab">
        <h3>Lo que has construido</h3>
        {todos.length > 0 && <button type="button" className="helm-btn sm primary bs-negro" onClick={todoPDF}><FileDown size={14} /> Todo mi negocio en PDF</button>}
      </div>
      {!todos.length && <p className="bs-lead">Aún no tienes entregables. Empieza por la clase que te toca en Hoy.</p>}
      {con.map(f => {
        const suyos = f.clases.filter(c => entregables[c.id])
        if (!suyos.length) return null
        return (
          <section key={f.n} className="bs-negocio-fase">
            <h4>{nombreFase(f)}</h4>
            {suyos.map(c => (
              <div key={c.id} className="bs-fila">
                <span className="bs-fila-n">{c.id}</span>
                <button type="button" className="bs-fila-t bs-link-fila" onClick={() => onAbrir(c.id)}>{String(entregables[c.id].title).replace(/^\d+\.\d+\s*·\s*/, '')}</button>
                <button type="button" className="helm-btn sm" onClick={() => abrirPDF({ titulo: String(entregables[c.id].title).replace(/^\d+\.\d+\s*·\s*/, ''), sub: `Clase ${c.id} · ${c.titulo}`, partes: [{ md: entregables[c.id].content }] })}><FileDown size={13} /> PDF</button>
              </div>
            ))}
          </section>
        )
      })}
      <p className="bs-nota-pie">Tus entregables también están en la Biblioteca: la IA de HELM y tus agentes ya trabajan con ellos.</p>
    </div>
  )
}

// ── Alumnos (solo la plataforma) ─────────────────────────────────────────
function Alumnos({ material, onMaterial }) {
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState(null)
  const [abierta, setAbierta] = useState(null)
  const [comentario, setComentario] = useState('')
  const cargar = useCallback(() => scalingApi.alumnos().then(setDatos).catch(e => setError(e.message)), [])
  useEffect(() => { cargar() }, [cargar])
  async function revisar(estado) {
    try { await scalingApi.revisar(abierta.id, estado, comentario); setAbierta(null); setComentario(''); cargar() } catch (e) { setError(e.message) }
  }
  const pendientes = (datos?.revisiones || []).filter(r => r.estado === 'pendiente')
  return (
    <div className="bs-alumnos">
      {error && <FormNote>{error}</FormNote>}
      <Audio titulo="Audio de bienvenida" material={material.bienvenida} editar
        onSubir={async (f) => { await scalingApi.subirAudio('bienvenida', f); await onMaterial() }}
        onQuitar={async () => { await scalingApi.guardarMaterial('bienvenida', { quitarAudio: true }); await onMaterial() }} />
      <h3>Revisiones pendientes {pendientes.length > 0 && <span className="bs-badge">{pendientes.length}</span>}</h3>
      {!datos && !error && <p className="bs-lead"><Loader2 size={14} className="spin" /> Cargando…</p>}
      {datos && !pendientes.length && <p className="bs-lead">No hay nada pendiente.</p>}
      {pendientes.map(r => (
        <button key={r.id} type="button" className="bs-fila" onClick={() => { setAbierta(r); setComentario('') }}>
          <Clock size={14} /><span className="bs-fila-t"><b>{r.nombre || 'Perfil'}</b> · {r.clase} {claseDe(r.clase)?.titulo}</span><small>{fechaCorta(r.created_at)}</small>
        </button>
      ))}
      <h3>Alumnos</h3>
      {datos && !datos.alumnos.length && <p className="bs-lead">Ningún perfil ha empezado todavía.</p>}
      {datos?.alumnos.length > 0 && (
        <table className="bs-tabla">
          <thead><tr><th>Perfil</th><th>Alumno</th><th>Progreso</th><th>Le toca</th><th>Objetivo</th><th>Última vez</th></tr></thead>
          <tbody>
            {datos.alumnos.map(a => (
              <tr key={a.clientId}>
                <td>{a.slug ? <a href={`/${a.slug}/scaling`}>{a.nombre}</a> : a.nombre}</td><td>{a.alumno || '—'}</td>
                <td><div className="bs-barra"><i style={{ width: `${a.total ? (a.hechas / a.total) * 100 : 0}%` }} /></div><small>{a.hechas}/{a.total}</small></td>
                <td>{a.toca}</td><td>{a.objetivo ? eur(a.objetivo) : '—'}</td><td>{fechaCorta(a.ultima)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {abierta && (
        <Modal title={`${abierta.nombre || 'Perfil'} · ${abierta.clase} ${claseDe(abierta.clase)?.titulo || ''}`} onClose={() => setAbierta(null)} wide>
          {abierta.mensaje && <blockquote className="bs-comentario"><b>Mensaje:</b> {abierta.mensaje}</blockquote>}
          <div className="bs-lector"><Markdown text={abierta.entregable_texto} /></div>
          <textarea className="bs-editor" rows={4} value={comentario} onChange={e => setComentario(e.target.value)} placeholder="Tu comentario para el alumno" />
          <div className="bs-entregable-pie">
            <button type="button" className="helm-btn" onClick={() => revisar('cambios')}><AlertTriangle size={14} /> Pedir cambios</button>
            <button type="button" className="helm-btn primary bs-negro" onClick={() => revisar('aprobada')}><CheckCircle2 size={14} /> Aprobar</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

// ── Onboarding de la app (la primera vez) ────────────────────────────────
function Bienvenida({ material, alumno, onListo }) {
  const [paso, setPaso] = useState(0)
  const [nombre, setNombre] = useState(alumno.nombre || '')
  const [objetivo, setObjetivo] = useState(alumno.objetivo || 10000)
  const pasos = [
    {
      t: `Bienvenido a ${MARCA.nombre}`,
      c: (
        <>
          <p className="bs-lead">Un método paso a paso para vender tu servicio high ticket. Laurent te lo explica y tú lo construyes, clase a clase, con su IA al lado.</p>
          {material.bienvenida?.audio_url && <audio src={material.bienvenida.audio_url} controls preload="metadata" className="bs-audio-bienvenida" />}
        </>
      ),
    },
    {
      t: 'Cómo funciona cada clase',
      c: (
        <ol className="bs-pasos">
          <li><Headphones size={16} /><div><b>Escuchas a Laurent.</b> Un audio corto con lo que hay que hacer y por qué.</div></li>
          <li><Sparkles size={16} /><div><b>Lo construyes con {MARCA.ia}.</b> Te pregunta de una en una, escribiendo o dictando, hasta tenerlo claro.</div></li>
          <li><BookOpen size={16} /><div><b>Te llevas el entregable.</b> Se guarda solo en Mi negocio. Lo descargas en PDF y se lo mandas a Laurent para que lo revise.</div></li>
        </ol>
      ),
    },
    {
      t: 'Qué hay en cada pestaña',
      c: (
        <ul className="bs-pasos">
          <li><Sun size={16} /><div><b>Hoy:</b> la clase que te toca.</div></li>
          <li><IconoRuta size={16} /><div><b>Ruta:</b> todas las fases y clases, en orden.</div></li>
          <li><MessageCircleQuestion size={16} /><div><b>Dudas:</b> pregunta lo que quieras y pide guías en PDF. ¿Atascado? Aquí lo resuelves.</div></li>
          <li><Briefcase size={16} /><div><b>Mi negocio:</b> todo lo que has construido.</div></li>
        </ul>
      ),
    },
    {
      t: 'Tu objetivo',
      c: (
        <div className="bs-calc-campos">
          <label className="bs-campo"><span>¿Cómo te llamas?</span><div><input value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Tu nombre" /></div></label>
          <CampoNum label="¿Cuánto quieres facturar al mes?" value={objetivo} onChange={setObjetivo} suf="€" />
        </div>
      ),
    },
  ]
  const ultimo = paso === pasos.length - 1
  return (
    <Modal title="" onClose={() => onListo(null)}>
      <div className="bs-bienvenida">
        <div className="bs-bienvenida-marca"><Timon size={34} /><div><b>{MARCA.nombre}</b><span>por {MARCA.autor}</span></div></div>
        <h2>{pasos[paso].t}</h2>
        {pasos[paso].c}
        <div className="bs-puntos">{pasos.map((_, i) => <i key={i} className={i === paso ? 'on' : ''} />)}</div>
        <div className="bs-entregable-pie">
          {paso > 0 && <button type="button" className="helm-btn" onClick={() => setPaso(paso - 1)}>Atrás</button>}
          <button type="button" className="helm-btn primary bs-negro"
            onClick={() => (ultimo ? onListo({ nombre: nombre.trim(), objetivo: Number(objetivo) || null }) : setPaso(paso + 1))}>
            {ultimo ? 'Empezar' : 'Siguiente'} <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </Modal>
  )
}

// ── La vista ──────────────────────────────────────────────────────────────
export default function BusinessScaling({ clientId, esPlataforma }) {
  const [estado, setEstado] = useState(null)
  const [material, setMaterial] = useState({})
  const [entregables, setEntregables] = useState({})
  const [revisiones, setRevisiones] = useState([])
  const [tab, setTab] = useState('hoy')
  const [abierta, setAbierta] = useState(null)
  const [modo, setModo] = useState('editar')       // solo plataforma: 'editar' | 'alumno'
  const [verBienvenida, setVerBienvenida] = useState(false)
  const [error, setError] = useState(null)
  const [guardado, setGuardado] = useState('idle')
  const temporizador = useRef(null)
  const ultimo = useRef(null)
  const editar = esPlataforma && modo === 'editar'

  const cargaMaterial = useCallback(() => scalingApi.material().then(r => setMaterial(r.material || {})).catch(() => {}), [])
  const cargaRevisiones = useCallback(() => scalingApi.revisiones(clientId).then(r => setRevisiones(r.revisiones || [])).catch(() => {}), [clientId])

  useEffect(() => {
    let vivo = true
    Promise.all([
      getOnboarding(clientId, FORM),
      supabase.from('helm_library').select('id, title, content, tags, updated_at').eq('client_id', clientId),
    ]).then(([doc, lib]) => {
      if (!vivo) return
      const e = doc?.answers && typeof doc.answers === 'object' ? doc.answers : {}
      setEstado({ clases: {}, dudas: [], alumno: {}, ...e })
      if (!e.alumno?.visto) setVerBienvenida(true)
      const m = {}
      for (const f of lib.data || []) {
        if (!Array.isArray(f.tags) || !f.tags.includes(ETIQUETA)) continue
        const t = f.tags.find(x => typeof x === 'string' && /^scaling:\d+\.\d+$/.test(x))
        if (t) m[t.slice(8)] = f
      }
      setEntregables(m)
    }).catch(e => vivo && setError(e.message))
    cargaMaterial(); cargaRevisiones()
    return () => { vivo = false }
  }, [clientId, cargaMaterial, cargaRevisiones])

  // Las revisiones las contesta Laurent desde otra sesión: se vuelven a mirar
  // al cambiar de pestaña.
  useEffect(() => { if (tab !== 'alumnos') cargaRevisiones() }, [tab, cargaRevisiones])

  // Autoguardado: el documento entero, 1 s después del último cambio.
  const guarda = useCallback((siguiente) => {
    ultimo.current = siguiente
    setGuardado('guardando')
    clearTimeout(temporizador.current)
    temporizador.current = setTimeout(async () => {
      try { await saveOnboardingDraft(clientId, ultimo.current, FORM, { conservarEstado: true }); setGuardado('ok') } catch { setGuardado('error') }
    }, 1000)
  }, [clientId])
  useEffect(() => () => {
    clearTimeout(temporizador.current)
    if (ultimo.current) saveOnboardingDraft(clientId, ultimo.current, FORM, { conservarEstado: true }).catch(() => {})
  }, [clientId])

  const cambiaEstado = useCallback((fn) => setEstado(e => { const n = fn(e); guarda(n); return n }), [guarda])
  const cambiaClase = useCallback((id, fn) => cambiaEstado(e => ({ ...e, clases: { ...e.clases, [id]: fn(e.clases?.[id] || {}) } })), [cambiaEstado])

  const alumno = useMemo(() => ({ nombre: estado?.alumno?.nombre || '', objetivo: estado?.alumno?.objetivo || null }), [estado?.alumno])
  const revDe = (id) => revisiones.find(r => r.clase === id) || null
  const abrir = (id) => { setAbierta(id); setTab('ruta'); window.scrollTo?.({ top: 0, behavior: 'smooth' }) }

  if (error) return <FormNote>{error}</FormNote>
  if (!estado) return <p className="bs-lead"><Loader2 size={14} className="spin" /> Cargando Business Scaling…</p>

  const clase = abierta ? claseDe(abierta) : null
  const TABS = [
    { key: 'hoy', label: 'Hoy', icon: Sun },
    { key: 'ruta', label: 'Ruta', icon: IconoRuta },
    { key: 'dudas', label: 'Dudas', icon: MessageCircleQuestion },
    { key: 'negocio', label: 'Mi negocio', icon: Briefcase },
    ...(editar ? [{ key: 'alumnos', label: 'Alumnos', icon: Users }] : []),
  ]

  return (
    <div className="bs">
      <div className="bs-cab">
        <div className="bs-marca"><Timon size={30} /><div><b>{MARCA.nombre}</b><span>por {MARCA.autor}</span></div></div>
        <div className="bs-cab-der">
          {guardado === 'guardando' && <small className="bs-guardado"><Loader2 size={12} className="spin" /> Guardando</small>}
          {guardado === 'error' && <small className="bs-guardado err">No se ha guardado</small>}
          <button type="button" className="bs-link" onClick={() => setVerBienvenida(true)}>Cómo funciona</button>
          {esPlataforma && (
            <div className="bs-modo" role="group" aria-label="Modo">
              <button type="button" className={modo === 'editar' ? 'on' : ''} onClick={() => setModo('editar')}>Editar</button>
              <button type="button" className={modo === 'alumno' ? 'on' : ''} onClick={() => { setModo('alumno'); if (tab === 'alumnos') setTab('hoy') }}>Ver como alumno</button>
            </div>
          )}
        </div>
      </div>
      {esPlataforma && modo === 'alumno' && (
        <div className="bs-franja">Estás viendo la app como un alumno. <button type="button" onClick={() => setModo('editar')}>Volver a editar</button></div>
      )}

      <nav className="bs-tabs">
        {TABS.map(t => (
          <button key={t.key} type="button" className={'bs-tab' + (tab === t.key ? ' on' : '')} onClick={() => { setTab(t.key); if (t.key === 'ruta') setAbierta(null) }}>
            <t.icon size={15} /> {t.label}
          </button>
        ))}
      </nav>

      {tab === 'hoy' && <Hoy estado={estado} alumno={alumno} revisiones={revisiones} onAbrir={abrir} onIr={setTab} />}
      {tab === 'ruta' && !clase && <Ruta estado={estado} material={material} onAbrir={abrir} alumno={alumno} editar={editar} />}
      {tab === 'ruta' && clase && (
        <Clase
          key={clase.id}
          clientId={clientId} clase={clase} estado={estado} cambiaClase={cambiaClase} alumno={alumno}
          entregable={entregables[clase.id] || null}
          onEntregable={(fila) => setEntregables(m => ({ ...m, [clase.id]: fila }))}
          material={material[clase.id]} editar={editar} onMaterial={cargaMaterial}
          revision={revDe(clase.id)}
          onPedirRevision={async (mensaje) => { await scalingApi.pedirRevision(clientId, clase.id, mensaje); await cargaRevisiones() }}
          onVolver={() => setAbierta(null)} onAbrir={abrir}
        />
      )}
      {tab === 'dudas' && <Dudas clientId={clientId} estado={estado} cambiaEstado={cambiaEstado} alumno={alumno} />}
      {tab === 'negocio' && <MiNegocio estado={estado} entregables={entregables} onAbrir={abrir} alumno={alumno} />}
      {tab === 'alumnos' && editar && <Alumnos material={material} onMaterial={cargaMaterial} />}

      {verBienvenida && (
        <Bienvenida material={material} alumno={alumno} onListo={(datos) => {
          setVerBienvenida(false)
          cambiaEstado(e => ({ ...e, alumno: { ...e.alumno, ...(datos || {}), visto: true } }))
        }} />
      )}
    </div>
  )
}
