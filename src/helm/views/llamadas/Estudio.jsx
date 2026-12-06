// HELM — Llamadas → Estudio de llamadas: lo que se habló en cada llamada,
// sacado de las transcripciones de Fathom y analizado con la IA del perfil.
//
// Dos apartados: «Llamadas de venta» (objeciones, dolores, interés, próximos
// pasos) y «Llamadas de equipo» (decisiones, tareas por persona, bloqueos). Qué
// llamada es de qué tipo lo dice Fathom (invitados de fuera o no) y se puede
// cambiar a mano en la ficha.
//
// Fathom se conecta por perfil y por usuario: cada comercial pega SU clave y
// sus llamadas entran solas por un webhook (api/webhook/fathom.js). Backend:
// api/fathom.js. Los agregados se calculan en el servidor, sin IA.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Link2, Unlink, Download, Settings2, ExternalLink, RefreshCw, Search, ChevronDown,
  ChevronRight, Sparkles, PhoneCall, Users, AlertTriangle, CheckCircle2, Clock, X, Plus, Play,
} from 'lucide-react'
import { fathomApi } from '../../lib'
import { Drawer, Modal, Field, Input, Kpi, Panel, Empty } from '../../ui'
import MigracionPendiente from '../../MigracionPendiente'
import './estudio.css'

const RESULTADO = { cerrada: 'Cerrada', seguimiento: 'Seguimiento', perdida: 'Perdida', sin_decision: 'Sin decisión' }
const RESULTADO_TONO = { cerrada: 'green', seguimiento: 'amber', perdida: 'red', sin_decision: '' }
const INTERES = { caliente: 'Caliente', tibio: 'Tibio', frio: 'Frío' }
const INTERES_TONO = { caliente: 'green', tibio: 'amber', frio: '' }
const CATEGORIA = {
  precio: 'Precio', tiempo: 'Tiempo', confianza: 'Confianza', necesidad: 'Necesidad',
  decisor: 'Decisor', competencia: 'Competencia', otra: 'Otras',
}

const fechaCorta = (iso) => (iso ? new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : '—')
const fechaLarga = (iso) => (iso ? new Date(iso).toLocaleString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '')
const duracion = (seg) => {
  if (!seg) return '—'
  const m = Math.round(seg / 60)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
}
// Con quién fue: en venta, los de fuera; en equipo, todos menos quien graba.
const conQuien = (l) => {
  const inv = Array.isArray(l.invitees) ? l.invitees : []
  const fuera = inv.filter(i => i.is_external)
  const grabador = String(l.recorded_by?.email || '').toLowerCase()
  const lista = (l.tipo === 'venta' && fuera.length ? fuera : inv.filter(i => String(i.email || '').toLowerCase() !== grabador))
  const nombres = lista.map(i => i.name || i.email).filter(Boolean)
  return nombres.length > 2 ? `${nombres.slice(0, 2).join(', ')} y ${nombres.length - 2} más` : nombres.join(', ') || '—'
}

// Los enlaces vienen de Fathom (datos de fuera): solo https, nunca un «javascript:».
const enlaceSeguro = (u) => (typeof u === 'string' && /^https:\/\//i.test(u) ? u : null)

function Badge({ tone, children, title }) {
  return <span className={'helm-badge ' + (tone || '')} title={title}>{children}</span>
}

// «Pendiente» puede ser dos cosas: en la cola de verdad (se analizará sola) o
// esperando a que alguien la mande (lo que pasó del tope al importar, o lo que
// quedó a medias si se reinició el servidor). El servidor dice cuál es cuál.
function EstadoAnalisis({ l, cola }) {
  if (l.analisis_estado === 'hecho') return null
  if (l.analisis_estado === 'error') return <Badge tone="red" title={l.analisis_error || ''}>Sin analizar</Badge>
  if (cola?.actual === l.id) return <Badge><Clock size={11} /> Analizando…</Badge>
  if (cola?.enCola?.includes(l.id)) return <Badge><Clock size={11} /> En cola</Badge>
  return <Badge title="Dale a «Analizar pendientes»">Pendiente</Badge>
}

// ── Conectar una cuenta (también la usa Ajustes) ────────────────────────────

export function ConexionFathom({ clientId, onConectada, otra = false }) {
  const [apiKey, setApiKey] = useState('')
  const [etiqueta, setEtiqueta] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function conectar(e) {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      const r = await fathomApi.link(clientId, apiKey.trim(), etiqueta.trim() || undefined)
      setApiKey(''); setEtiqueta('')
      onConectada?.(r)
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  return (
    <form className="ell-conexion" onSubmit={conectar}>
      <div className="ell-conexion-campos">
        <Field label={otra ? 'Clave de API de otra cuenta de Fathom' : 'Clave de API de Fathom'}>
          <Input type="password" value={apiKey} autoComplete="off" required
            onChange={e => setApiKey(e.target.value)} placeholder="Pégala aquí" />
        </Field>
        <Field label="De quién es (opcional)" hint="Para reconocerla: «Ana · ventas»">
          <Input value={etiqueta} maxLength={80} onChange={e => setEtiqueta(e.target.value)} placeholder="Se rellena con el email de Fathom" />
        </Field>
      </div>
      <button className="helm-btn primary" disabled={busy || !apiKey.trim()}>
        <Link2 size={15} /> {busy ? 'Comprobando con Fathom…' : 'Conectar'}
      </button>
      <small className="helm-settings-note">
        Sácala en Fathom → Settings → API Access → Generate API key. Es por usuario: ve las llamadas que
        grabó esa persona y las que le compartieron, así que cada comercial puede conectar la suya.
        Se comprueba con Fathom antes de guardarse y se queda en el servidor: el navegador no la ve.
        Ojo: todo lo que ve esa cuenta entra en <b>este</b> perfil, así que conéctala solo en el perfil de
        su negocio. Cada llamada se analiza con la IA del perfil (si la agencia la paga con créditos, gasta créditos).
      </small>
      {error && <div className="helm-formerror">{error}</div>}
    </form>
  )
}

// ── Gestionar cuentas ──────────────────────────────────────────────────────

function GestionarModal({ clientId, cuentas, onClose, onCambio, onConectada, onAviso }) {
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(null)
  const [error, setError] = useState(null)

  async function desconectar(c) {
    if (!confirm(`¿Desconectar ${c.etiqueta}? Las llamadas que ya entraron se quedan; las nuevas de esa cuenta dejarán de llegar.`)) return
    setBusy(c.cuenta); setError(null); setMsg(null)
    try {
      const r = await fathomApi.unlink(clientId, c.cuenta)
      const texto = r.aviso || `${c.etiqueta} desconectada.`
      setMsg(texto)
      // También arriba, en la vista: si era la última cuenta, este modal se
      // cierra y el aviso (p. ej. «bórralo a mano en Fathom») no se perdería.
      onAviso?.(texto)
      onCambio()
    } catch (err) { setError(err.message) }
    setBusy(null)
  }

  return (
    <Modal title="Cuentas de Fathom" onClose={onClose} wide>
      {cuentas.length === 0 ? <Empty>Ninguna cuenta conectada.</Empty> : (
        <div className="helm-settings-list">
          {cuentas.map(c => (
            <div key={c.cuenta} className="helm-settings-row">
              <div>
                <b>{c.etiqueta}</b>
                <small>
                  {[c.email, c.last4 && `clave ····${c.last4}`, `${c.llamadas} llamadas`,
                    c.lastImportAt ? `importada ${fechaCorta(c.lastImportAt)}` : 'sin importar aún'].filter(Boolean).join(' · ')}
                </small>
              </div>
              <div className="helm-settings-actions">
                <button className="helm-btn" onClick={() => desconectar(c)} disabled={busy != null}>
                  <Unlink size={15} /> {busy === c.cuenta ? 'Desconectando…' : 'Desconectar'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="ell-sep" />
      <h4 className="ell-h4">Añadir otra cuenta</h4>
      <ConexionFathom clientId={clientId} otra={cuentas.length > 0} onConectada={(r) => { setMsg(`Conectada ${r.etiqueta}. Trayendo sus llamadas de los últimos 30 días…`); onConectada?.(r) }} />
      {msg && <div className="helm-settings-ok">{msg}</div>}
      {error && <div className="helm-formerror">{error}</div>}
    </Modal>
  )
}

// ── La vista ───────────────────────────────────────────────────────────────

export default function Estudio({ clientId, activa = true }) {
  const [status, setStatus] = useState(null)
  const [estudio, setEstudio] = useState(null)
  const [lista, setLista] = useState(null)
  const [cola, setCola] = useState({ enCola: [], actual: null })
  const [cursores, setCursores] = useState(null)
  const [fatal, setFatal] = useState(null)
  const [tipo, setTipo] = useState('venta')
  const [abierta, setAbierta] = useState(null)
  const [gestionar, setGestionar] = useState(false)
  const [importando, setImportando] = useState(false)
  const [msg, setMsg] = useState(null)
  const [error, setError] = useState(null)

  // Si ya hay datos en pantalla, un fallo al refrescar (un 429, un corte, un
  // reinicio del servidor) es un aviso arriba, no tirar la vista entera (ni la
  // ficha abierta). La pantalla de error es solo para la primera carga.
  const cargado = useRef(false)
  // Cadena de promesas y no async/await: así el setState queda en el .then y
  // el efecto que la llama no lo hace «en síncrono» (regla de react-hooks).
  const cargar = useCallback(() => Promise.all([fathomApi.status(clientId), fathomApi.estudio(clientId), fathomApi.lista(clientId)])
    .then(([st, es, li]) => {
      setStatus(st); setEstudio(es); setLista(li.llamadas || []); setCola(li.cola || { enCola: [], actual: null }); setFatal(null)
      // Sin cuentas, la vista vuelve a la bienvenida: el modal no debe reabrirse solo después.
      if (!st.linked) setGestionar(false)
      cargado.current = true
    })
    .catch(err => {
      if (err.status === 503 && /migraci/i.test(err.message)) setFatal('migracion')
      else if (cargado.current) setError(`No se pudo actualizar: ${err.message}`)
      else setFatal(err.message)
    }), [clientId])

  useEffect(() => { cargar() }, [cargar])

  // Mientras este perfil tenga algo en la cola de verdad, se mira cada 15 s (el
  // análisis va en segundo plano y con el modelo local tarda un rato). Lo
  // «pendiente» que nadie está analizando no se refresca: no va a cambiar solo.
  // Ni con la pestaña oculta (la del navegador o la de Llamadas).
  const trabajando = cola.enCola.length > 0 || Boolean(cola.actual)
  useEffect(() => {
    if (!trabajando || !activa) return undefined
    const t = setInterval(() => { if (!document.hidden) cargar() }, 15_000)
    return () => clearInterval(t)
  }, [trabajando, activa, cargar])

  async function importar(dias = 30, extra = {}) {
    setImportando(true); setError(null); setMsg(null); setCursores(null)
    try {
      const r = await fathomApi.importar(clientId, dias, extra)
      setMsg([
        `${r.revisadas} llamadas revisadas en Fathom (últimos ${r.dias} días): ${r.nuevas} nuevas, ${r.actualizadas} ya estaban.`,
        r.revisadas ? `· ${r.venta} de venta y ${r.equipo} de equipo; ${r.enlazadas} enlazadas con tu calendario.` : null,
        r.analizando ? `· Analizando las ${r.analizando} más recientes: irán apareciendo en un rato.` : null,
        r.sinAnalizar ? `· ${r.sinAnalizar} más quedan pendientes: analízalas cuando quieras con «Analizar pendientes».` : null,
        r.incompleto ? '· Había más de las que caben de una vez: dale a «Seguir importando».' : null,
        ...(r.errores || []).map(e => `· ⚠ ${e}`),
      ].filter(Boolean).join('\n'))
      if (r.incompleto && r.cursores && Object.keys(r.cursores).length) setCursores({ dias: r.dias, cursores: r.cursores })
      await cargar()
    } catch (err) { setError(err.message) }
    setImportando(false)
  }

  async function analizarPendientes() {
    setError(null)
    try {
      const r = await fathomApi.analizar(clientId)
      setMsg(r.encoladas ? `Analizando ${r.encoladas} llamadas.` : 'No hay llamadas pendientes de analizar.')
      await cargar()
    } catch (err) { setError(err.message) }
  }

  // El contador sale del estudio (hasta 1000), no de la lista (300): que cuadre con el KPI.
  const cuenta = useMemo(() => {
    const acc = { venta: estudio?.venta?.total, equipo: estudio?.equipo?.total }
    for (const t of ['venta', 'equipo']) if (acc[t] == null) acc[t] = (lista || []).filter(l => l.tipo === t).length
    return acc
  }, [lista, estudio])
  const visibles = useMemo(() => (lista || []).filter(l => l.tipo === tipo), [lista, tipo])

  if (fatal === 'migracion') return <MigracionPendiente seccion="Estudio de llamadas" archivo="migrations/138_llamadas_fathom.sql" />
  if (fatal) return <div className="helm-formerror">{fatal}</div>
  if (!status || !lista) return <Empty>Cargando…</Empty>

  // Sin cuentas ni llamadas: qué es esto y cómo se conecta, sin salir de aquí.
  if (!status.linked && lista.length === 0) {
    return (
      <div className="ell">
        <div className="helm-panel ell-bienvenida">
          <div className="ell-bienvenida-ico"><Sparkles size={20} /></div>
          <h2>Estudia lo que se dice en tus llamadas</h2>
          <p>
            Conecta Fathom y cada llamada que grabes entra aquí sola, con su transcripción. HELM la separa en
            <b> llamadas de venta</b> (con alguien de fuera) y <b>llamadas de equipo</b>, y saca de cada una lo
            importante: las objeciones y los dolores que más se repiten, el interés del cliente y los próximos
            pasos; o, en las de equipo, las decisiones, las tareas de cada persona y lo que está bloqueado.
          </p>
          <ConexionFathom clientId={clientId} onConectada={async () => { await cargar(); importar(30) }} />
          {msg && <div className="helm-settings-ok ell-msg">{msg}</div>}
        </div>
      </div>
    )
  }

  const e = estudio?.[tipo]
  const pendientes = (estudio?.venta?.pendientes || 0) + (estudio?.equipo?.pendientes || 0)
  const errores = (estudio?.venta?.errores || 0) + (estudio?.equipo?.errores || 0)
  // Pendientes que nadie está analizando (las de la cola ya van solas).
  const sueltas = Math.max(0, pendientes - cola.enCola.length - (cola.actual ? 1 : 0))

  return (
    <div className="ell">
      <div className="ell-cabecera">
        <div className="ell-cuentas">
          {status.cuentas.length === 0
            ? <span className="ell-nota"><AlertTriangle size={13} /> Sin cuentas conectadas: las llamadas nuevas no entrarán.</span>
            : status.cuentas.map(c => (
              <span key={c.cuenta} className="helm-chip green" title={c.email || ''}>
                <CheckCircle2 size={12} /> {c.etiqueta}
                <small>{c.lastImportAt ? ` · importada ${fechaCorta(c.lastImportAt)}` : ''}</small>
              </span>
            ))}
        </div>
        <div className="ell-acciones">
          {trabajando && (
            <span className="ell-nota"><Clock size={13} /> Analizando {cola.enCola.length + (cola.actual ? 1 : 0)}…</span>
          )}
          {!trabajando && (sueltas > 0 || errores > 0) && (
            <button className="helm-btn" onClick={analizarPendientes} title="Lanza el análisis de las que faltan o fallaron (las más recientes primero)">
              <RefreshCw size={15} /> {sueltas > 0 ? `Analizar ${sueltas + errores} pendientes` : `Reintentar ${errores} con error`}
            </button>
          )}
          <button className="helm-btn" onClick={() => setGestionar(true)}><Settings2 size={15} /> Gestionar</button>
          {status.cuentas.length > 0 && (
            <button className="helm-btn primary" onClick={() => importar(30)} disabled={importando}>
              <Download size={15} className={importando ? 'helm-spin' : undefined} />
              {importando ? 'Importando…' : 'Importar últimas llamadas'}
            </button>
          )}
        </div>
      </div>

      {msg && (
        <div className="helm-settings-ok ell-msg ell-msg-cerrable">
          <span>{msg}</span>
          <button type="button" className="ell-cerrar" onClick={() => setMsg(null)} aria-label="Cerrar"><X size={14} /></button>
        </div>
      )}
      {cursores && (
        <div className="ell-msg">
          <button className="helm-btn" disabled={importando} onClick={() => importar(cursores.dias, { cursores: cursores.cursores })}>
            <Download size={15} /> Seguir importando
          </button>
        </div>
      )}
      {error && (
        <div className="helm-formerror ell-msg ell-msg-cerrable">
          <span>{error}</span>
          <button type="button" className="ell-cerrar" onClick={() => setError(null)} aria-label="Cerrar"><X size={14} /></button>
        </div>
      )}

      <div className="helm-segmented ell-seg">
        <button type="button" className={tipo === 'venta' ? 'on' : ''} onClick={() => setTipo('venta')}>
          <PhoneCall size={14} /> Llamadas de venta <b>{cuenta.venta}</b>
        </button>
        <button type="button" className={tipo === 'equipo' ? 'on' : ''} onClick={() => setTipo('equipo')}>
          <Users size={14} /> Llamadas de equipo <b>{cuenta.equipo}</b>
        </button>
      </div>

      {visibles.length === 0 ? (
        <Empty>
          {tipo === 'venta'
            ? 'Aún no hay llamadas de venta. Entran solas al terminar de grabar en Fathom, o tráelas con «Importar últimas llamadas».'
            : 'Aún no hay llamadas de equipo. Son las que solo tienen invitados de tu dominio.'}
        </Empty>
      ) : (
        <>
          {tipo === 'venta' ? <ResumenVenta e={e} onAbrir={setAbierta} /> : <ResumenEquipo e={e} onAbrir={setAbierta} />}
          <Panel title={tipo === 'venta' ? 'Llamadas de venta' : 'Llamadas de equipo'}>
            <ListaLlamadas items={visibles} cola={cola} onAbrir={setAbierta} />
          </Panel>
        </>
      )}

      {gestionar && (
        <GestionarModal clientId={clientId} cuentas={status.cuentas}
          onClose={() => setGestionar(false)} onCambio={() => cargar()} onAviso={setMsg}
          onConectada={async (r) => { await cargar(); if (r?.cuenta != null) importar(30, { cuenta: r.cuenta }) }} />
      )}
      {abierta && (
        <DetalleDrawer clientId={clientId} id={abierta} onClose={() => setAbierta(null)} onCambio={cargar} />
      )}
    </div>
  )
}

// Una barra de reparto: cada trozo, su parte del total.
function Reparto({ titulo, datos, etiquetas, tonos }) {
  const total = Object.values(datos || {}).reduce((a, b) => a + b, 0)
  return (
    <div className="ell-reparto">
      <div className="ell-reparto-tit">{titulo}</div>
      {total === 0 ? <small className="ell-nota">Sin datos aún</small> : (
        <>
          <div className="ell-barra">
            {Object.entries(datos).filter(([, n]) => n > 0).map(([k, n]) => (
              <span key={k} className={'ell-trozo ' + (tonos[k] || 'neutro')} style={{ flex: n }} title={`${etiquetas[k]}: ${n}`} />
            ))}
          </div>
          <div className="ell-leyenda">
            {Object.entries(datos).map(([k, n]) => (
              <span key={k}><i className={'ell-punto ' + (tonos[k] || 'neutro')} />{etiquetas[k]} <b>{n}</b></span>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

const LinkLlamada = ({ l, onAbrir }) => (
  <button className="ell-ref" onClick={() => onAbrir(l.id)} title={l.title}>{l.title} · {fechaCorta(l.starts_at)}</button>
)

function ResumenVenta({ e, onAbrir }) {
  if (!e) return null
  // Con nada analizado aún, una lista vacía no es «ninguna objeción»: es que falta.
  const aun = e.analizadas === 0 ? 'Se verá cuando termine el análisis de las llamadas.' : null
  return (
    <>
      <div className="helm-grid helm-kpis ell-kpis">
        <Kpi label="Llamadas de venta" value={e.total} sub={`${e.analizadas} analizadas${e.duracionMediaSeg ? ` · ${duracion(e.duracionMediaSeg)} de media` : ''}`} />
        <Kpi label="Con próximo paso" value={e.pctProximoPaso == null ? '—' : `${e.pctProximoPaso} %`} sub={`${e.conProximoPaso} de ${e.analizadas}`} accent />
        <Kpi label="Cerradas" value={e.porResultado.cerrada} sub={`${e.porResultado.seguimiento} en seguimiento`} />
        <Kpi label="Interés caliente" value={e.porInteres.caliente} sub={`${e.porInteres.tibio} tibias · ${e.porInteres.frio} frías`} />
      </div>
      <div className="helm-panel ell-repartos">
        <Reparto titulo="Resultado" datos={e.porResultado} etiquetas={RESULTADO} tonos={RESULTADO_TONO} />
        <Reparto titulo="Interés" datos={e.porInteres} etiquetas={INTERES} tonos={INTERES_TONO} />
      </div>
      <div className="ell-columnas">
        <Panel title="Objeciones que más salen">
          {e.objeciones.length === 0 ? <Empty>{aun || 'Ninguna objeción en las llamadas analizadas.'}</Empty> : (
            <ul className="ell-ranking">
              {e.objeciones.map(o => (
                <li key={o.categoria}>
                  <div className="ell-ranking-cab"><b>{CATEGORIA[o.categoria] || o.categoria}</b><span className="ell-n">{o.n}</span></div>
                  {o.ejemplos.map((ej, i) => (
                    <div key={i} className="ell-ejemplo">«{ej.texto}» <LinkLlamada l={ej.llamada} onAbrir={onAbrir} /></div>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Dolores que más salen">
          {e.dolores.length === 0 ? <Empty>{aun || 'Aún no hay dolores detectados.'}</Empty> : (
            <ul className="ell-ranking">
              {e.dolores.map((d, i) => (
                <li key={i}>
                  <div className="ell-ranking-cab"><span>{d.texto}</span><span className="ell-n">{d.n}</span></div>
                  <div className="ell-ejemplo">{d.llamadas.map(l => <LinkLlamada key={l.id} l={l} onAbrir={onAbrir} />)}</div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <Panel title="Próximos pasos pendientes">
        {e.proximosPasos.length === 0 ? <Empty>{aun || 'Nada pendiente en las llamadas del último mes que siguen abiertas.'}</Empty> : (
          <ul className="ell-pasos">
            {e.proximosPasos.map((p, i) => (
              <li key={i}>
                <b>{p.que}</b>
                <small>{[p.quien, p.cuando, p.cliente].filter(Boolean).join(' · ')}</small>
                <LinkLlamada l={p.llamada} onAbrir={onAbrir} />
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  )
}

function ResumenEquipo({ e, onAbrir }) {
  if (!e) return null
  const aun = e.analizadas === 0 ? 'Se verá cuando termine el análisis de las reuniones.' : null
  return (
    <>
      <div className="helm-grid helm-kpis ell-kpis">
        <Kpi label="Reuniones de equipo" value={e.total} sub={`${e.analizadas} analizadas`} />
        <Kpi label="Tareas abiertas" value={e.tareasAbiertas} sub="del último mes" accent />
        <Kpi label="Decisiones" value={e.nDecisiones ?? e.decisiones.length} sub="en las reuniones analizadas" />
        <Kpi label="Bloqueos" value={e.nBloqueos ?? e.bloqueos.length} sub="en las reuniones analizadas" />
      </div>
      <Panel title="Tareas abiertas">
        {e.porPersona.length === 0 ? <Empty>Sin tareas en las reuniones del último mes.</Empty> : (
          <div className="ell-personas">
            {e.porPersona.map(p => (
              <div key={p.quien} className="ell-persona">
                <div className="ell-ranking-cab"><b>{p.quien}</b><span className="ell-n">{p.n}</span></div>
                <ul className="ell-pasos">
                  {p.tareas.map((t, i) => (
                    <li key={i}>
                      <span>{t.que}{t.origen === 'fathom' && <Badge title="Tarea apuntada por Fathom">Fathom</Badge>}</span>
                      <small>{t.cuando}</small>
                      <LinkLlamada l={t.llamada} onAbrir={onAbrir} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Panel>
      <div className="ell-columnas">
        <Panel title="Decisiones">
          {e.decisiones.length === 0 ? <Empty>{aun || 'Aún no hay decisiones apuntadas.'}</Empty> : (
            <ul className="ell-pasos">{e.decisiones.map((d, i) => <li key={i}><span>{d.texto}</span><LinkLlamada l={d.llamada} onAbrir={onAbrir} /></li>)}</ul>
          )}
        </Panel>
        <Panel title="Bloqueos">
          {e.bloqueos.length === 0 ? <Empty>{aun || 'Nada bloqueado. Bien.'}</Empty> : (
            <ul className="ell-pasos">{e.bloqueos.map((d, i) => <li key={i}><span>{d.texto}</span><LinkLlamada l={d.llamada} onAbrir={onAbrir} /></li>)}</ul>
          )}
        </Panel>
      </div>
    </>
  )
}

function ListaLlamadas({ items, cola, onAbrir }) {
  return (
    <div className="ell-tabla-env">
      <table className="ell-tabla">
        <thead>
          <tr><th>Fecha</th><th>Llamada</th><th>Con quién</th><th>Duración</th><th>Análisis</th></tr>
        </thead>
        <tbody>
          {items.map(l => (
            <tr key={l.id} onClick={() => onAbrir(l.id)} tabIndex={0} role="button" aria-label={`Abrir ${l.title}`}
              onKeyDown={ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onAbrir(l.id) } }}>
              <td className="ell-fecha">{fechaCorta(l.starts_at)}</td>
              <td className="ell-titulo"><b>{l.title}</b>{l.analisis?.resumen && <small>{l.analisis.resumen}</small>}</td>
              <td>{conQuien(l)}</td>
              <td>{duracion(l.duracion_seg)}</td>
              <td className="ell-badges">
                <EstadoAnalisis l={l} cola={cola} />
                {l.tipo === 'venta' && l.analisis?.interes && <Badge tone={INTERES_TONO[l.analisis.interes]}>{INTERES[l.analisis.interes]}</Badge>}
                {l.tipo === 'venta' && l.analisis?.resultado && <Badge tone={RESULTADO_TONO[l.analisis.resultado]}>{RESULTADO[l.analisis.resultado]}</Badge>}
                {l.tipo === 'equipo' && l.analisis_estado === 'hecho' && <Badge>{(l.analisis?.tareas || []).length} tareas</Badge>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── Ficha de una llamada ───────────────────────────────────────────────────

function Lista({ titulo, items, render = (x) => x }) {
  if (!items?.length) return null
  return (
    <div className="ell-bloque">
      <h4 className="ell-h4">{titulo}</h4>
      <ul className="ell-puntos">{items.map((x, i) => <li key={i}>{render(x)}</li>)}</ul>
    </div>
  )
}

const paso = (p) => <>{p.que}{(p.quien || p.cuando) && <small> — {[p.quien, p.cuando].filter(Boolean).join(', ')}</small>}</>

function DetalleDrawer({ clientId, id, onClose, onCambio }) {
  const [d, setD] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [verTexto, setVerTexto] = useState(false)
  const [buscar, setBuscar] = useState('')
  const [verResumenFathom, setVerResumenFathom] = useState(false)

  const cargar = useCallback(() => fathomApi.detalle(clientId, id).then(r => { setD(r); setError(null) }).catch(err => setError(err.message)), [clientId, id])
  useEffect(() => { cargar() }, [cargar])

  // Mientras está en la cola, la ficha también se pone al día sola. Una
  // «pendiente» que no está en la cola (p. ej. tras reiniciar el servidor) no
  // va a cambiar sola: se deja relanzar con «Volver a analizar».
  const analizando = d?.llamada?.analisis_estado === 'pendiente' && Boolean(d?.enCola)
  const pendienteSuelta = d?.llamada?.analisis_estado === 'pendiente' && !d?.enCola
  useEffect(() => {
    if (!analizando) return undefined
    const t = setInterval(() => { if (!document.hidden) cargar() }, 10_000)
    return () => clearInterval(t)
  }, [analizando, cargar])

  async function cambiaTipo(tipo) {
    if (tipo === d.llamada.tipo) return
    setBusy(true); setError(null)
    try { await fathomApi.tipo(clientId, id, tipo); await cargar(); onCambio() } catch (err) { setError(err.message) }
    setBusy(false)
  }
  async function reanalizar() {
    setBusy(true); setError(null)
    try { await fathomApi.analizar(clientId, id); await cargar(); onCambio() } catch (err) { setError(err.message) }
    setBusy(false)
  }

  const lineas = useMemo(() => {
    const t = Array.isArray(d?.llamada?.transcript) ? d.llamada.transcript : []
    const q = buscar.trim().toLowerCase()
    return q ? t.filter(x => `${x.speaker} ${x.text}`.toLowerCase().includes(q)) : t
  }, [d, buscar])

  if (!d) {
    return <Drawer title="Llamada" onClose={onClose}>{error ? <div className="helm-formerror">{error}</div> : <Empty>Cargando…</Empty>}</Drawer>
  }
  const l = d.llamada
  const a = l.analisis || {}
  const tareasFathom = Array.isArray(l.action_items) ? l.action_items : []
  const total = Array.isArray(l.transcript) ? l.transcript.length : 0
  const fathomUrl = enlaceSeguro(l.share_url)

  return (
    <Drawer
      title={l.title}
      sub={[fechaLarga(l.starts_at), duracion(l.duracion_seg), l.recorded_by?.name && `grabada por ${l.recorded_by.name}`].filter(Boolean).join(' · ')}
      onClose={onClose}
      footer={
        <div className="helm-drawer-foot-row">
          <button className="helm-btn" onClick={reanalizar} disabled={busy || analizando}>
            <RefreshCw size={15} className={analizando ? 'helm-spin' : undefined} /> {analizando ? 'Analizando…' : 'Volver a analizar'}
          </button>
          {fathomUrl && (
            <a className="helm-btn primary" href={fathomUrl} target="_blank" rel="noreferrer"><ExternalLink size={15} /> Ver en Fathom</a>
          )}
        </div>
      }
    >
      <Field label="Tipo de llamada" hint={l.tipo_manual ? 'Cambiado a mano: Fathom ya no lo pisa.' : 'Lo decide Fathom según los invitados. Si no cuadra, cámbialo.'}>
        <div className="helm-segmented">
          <button type="button" disabled={busy} className={l.tipo === 'venta' ? 'on' : ''} onClick={() => cambiaTipo('venta')}>Venta</button>
          <button type="button" disabled={busy} className={l.tipo === 'equipo' ? 'on' : ''} onClick={() => cambiaTipo('equipo')}>Equipo</button>
        </div>
      </Field>

      {error && <div className="helm-formerror">{error}</div>}

      {l.analisis_estado === 'error' && (
        <div className="helm-settings-warn"><AlertTriangle size={15} /><span>No se pudo analizar: {l.analisis_error || 'error desconocido'}. Dale a «Volver a analizar».</span></div>
      )}
      {analizando && <div className="ell-nota"><Clock size={13} /> Analizando la transcripción… esto se actualiza solo.</div>}
      {pendienteSuelta && <div className="ell-nota"><Clock size={13} /> Pendiente de analizar. Dale a «Volver a analizar» para lanzarlo.</div>}

      {l.analisis_estado !== 'hecho' && l.summary_md && (
        <div className="ell-bloque">
          <button className="ell-plegar" onClick={() => setVerResumenFathom(v => !v)}>
            {verResumenFathom ? <ChevronDown size={15} /> : <ChevronRight size={15} />} Resumen de Fathom (en inglés)
          </button>
          {verResumenFathom && <p className="ell-resumen ell-resumen-fathom">{l.summary_md}</p>}
        </div>
      )}

      {l.analisis_estado === 'hecho' && (
        <>
          <div className="ell-bloque">
            <h4 className="ell-h4">Resumen</h4>
            <p className="ell-resumen">{a.resumen}</p>
            {a.recortado && <small className="ell-nota">La llamada era muy larga: se analizó el principio y el final.</small>}
          </div>
          {l.tipo === 'venta' ? (
            <>
              <div className="ell-badges ell-bloque">
                {a.cliente && <Badge>{a.cliente}</Badge>}
                {a.interes && <Badge tone={INTERES_TONO[a.interes]}>Interés {INTERES[a.interes].toLowerCase()}</Badge>}
                {a.resultado && <Badge tone={RESULTADO_TONO[a.resultado]}>{RESULTADO[a.resultado]}</Badge>}
                {a.precio_mencionado && <Badge>Precio: {a.precio_mencionado}</Badge>}
              </div>
              <Lista titulo="Dolores" items={a.dolores} />
              <Lista titulo="Objeciones" items={a.objeciones} render={o => <>{o.texto} <Badge>{CATEGORIA[o.categoria] || o.categoria}</Badge></>} />
              <Lista titulo="Próximos pasos" items={a.proximos_pasos} render={paso} />
              <Lista titulo="Frases del cliente" items={a.frases_clave} render={f => <i>«{f}»</i>} />
              <Lista titulo="Qué pudo hacerse mejor" items={a.mejoras_vendedor} />
            </>
          ) : (
            <>
              <Lista titulo="Decisiones" items={a.decisiones} />
              <Lista titulo="Tareas" items={a.tareas} render={paso} />
              <Lista titulo="Bloqueos" items={a.bloqueos} />
              {a.temas?.length > 0 && <div className="ell-badges ell-bloque">{a.temas.map((t, i) => <Badge key={i}>{t}</Badge>)}</div>}
            </>
          )}
        </>
      )}

      <Lista titulo="Tareas apuntadas por Fathom" items={tareasFathom}
        render={t => (
          <span className={t.completed ? 'ell-hecha' : ''}>
            {t.description}{t.assignee?.name && <small> — {t.assignee.name}</small>}
            {enlaceSeguro(t.playback_url) && (
              <a className="ell-momento" href={enlaceSeguro(t.playback_url)} target="_blank" rel="noreferrer"><Play size={11} /> ver momento</a>
            )}
          </span>
        )} />

      {(d.calendario || d.contacto) && (
        <div className="ell-bloque">
          <h4 className="ell-h4">Enlazada con</h4>
          {d.calendario && (
            <div className="ell-enlace"><PhoneCall size={13} /> En tu calendario: <b>{d.calendario.title}</b> · {fechaCorta(d.calendario.starts_at)}
              {d.calendario.outcome && <small className="ell-nota"> · Qué pasó: {d.calendario.outcome}</small>}
            </div>
          )}
          {d.contacto && <div className="ell-enlace"><Users size={13} /> Contacto del CRM: <b>{d.contacto.name}</b>{d.contacto.company ? ` · ${d.contacto.company}` : ''}</div>}
        </div>
      )}

      <div className="ell-bloque">
        <button className="ell-plegar" onClick={() => setVerTexto(v => !v)}>
          {verTexto ? <ChevronDown size={15} /> : <ChevronRight size={15} />} Transcripción ({total} intervenciones)
        </button>
        {verTexto && (total === 0 ? <Empty>Fathom no ha mandado la transcripción de esta llamada.</Empty> : (
          <>
            <div className="ell-buscar">
              <Search size={14} />
              <input className="helm-input" value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar en la transcripción…" />
              {buscar && <small>{lineas.length} de {total}</small>}
            </div>
            <div className="ell-transcripcion">
              {lineas.map((x, i) => (
                <p key={i}><span className="ell-ts">{x.timestamp}</span> <b>{x.speaker || '—'}:</b> {x.text}</p>
              ))}
            </div>
          </>
        ))}
      </div>
    </Drawer>
  )
}

// ── Tarjeta mínima para Ajustes → Integraciones ────────────────────────────
// El sitio de Fathom es Llamadas → Estudio; aquí solo el estado y conectar.
export function FathomCard({ clientId }) {
  const [status, setStatus] = useState(null)
  const [error, setError] = useState(null)
  const [msg, setMsg] = useState(null)
  const [anadir, setAnadir] = useState(false)
  const cargar = useCallback(() => fathomApi.status(clientId).then(setStatus).catch(err => { setError(err.message); setStatus({ linked: false, cuentas: [] }) }), [clientId])
  useEffect(() => { cargar() }, [cargar])

  if (!status) return <Panel title="Fathom"><div className="helm-empty">Cargando…</div></Panel>
  return (
    <Panel title="Fathom" action={status.linked ? <Badge tone="green">{status.cuentas.length === 1 ? '1 cuenta' : `${status.cuentas.length} cuentas`}</Badge> : <Badge>Sin conectar</Badge>}>
      <div className="helm-settings-body">
        <p className="helm-settings-lead">
          Las transcripciones de tus llamadas grabadas con Fathom, analizadas en <b>Llamadas → Estudio de llamadas</b>:
          objeciones, próximos pasos, tareas del equipo… Cada comercial puede conectar su cuenta.
        </p>
        {status.cuentas.map(c => (
          <div key={c.cuenta} className="helm-settings-row">
            <div><b>{c.etiqueta}</b><small>{[c.email, c.last4 && `clave ····${c.last4}`, `${c.llamadas} llamadas`].filter(Boolean).join(' · ')}</small></div>
          </div>
        ))}
        {anadir ? (
          <ConexionFathom clientId={clientId} otra={status.linked}
            onConectada={(r) => { setAnadir(false); setMsg(`Conectada ${r.etiqueta}. Trae sus llamadas desde Llamadas → Estudio → «Importar últimas llamadas».`); cargar() }} />
        ) : (
          <div><button className="helm-btn" onClick={() => setAnadir(true)}><Plus size={15} /> {status.linked ? 'Añadir otra cuenta' : 'Conectar Fathom'}</button></div>
        )}
        {msg && <div className="helm-settings-ok">{msg}</div>}
        {error && <div className="helm-formerror">{error}</div>}
      </div>
    </Panel>
  )
}
