// HELM — Reels: publicar un reel en la cuenta de Instagram del perfil, ver los
// publicados con sus métricas, pasar a prueba los que superan la mediana y la
// cola de reels de prueba y sus variantes. Backend: api/reels.js (lógica en
// api/_lib/reels.js; el ciclo automático, en scripts/reels-ciclo.mjs).
// La primera pestaña, «Taller», es lo que pasa en el autopublicador del minipc
// (ReelsTaller.jsx): carga lo suyo y se ve aunque el perfil no tenga Instagram.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Upload, Download, FlaskConical, RotateCcw, X, ExternalLink, TrendingUp } from 'lucide-react'
import { reelsApi, trialReelsApi } from '../lib'
import { subePorTrozos } from '../subida'
import { Tabs, Field, Textarea, Input } from '../ui'
import ReelsTaller from './ReelsTaller.jsx'
import './reels.css'

const TABS = [
  { key: 'taller', label: 'Taller' },
  { key: 'publicados', label: 'Publicados' },
  { key: 'publicar', label: 'Publicar' },
  { key: 'cola', label: 'Prueba y variantes' },
  { key: 'recursos', label: 'Recursos' },
  { key: 'ajustes', label: 'Automático' },
]
const ESTADO = {
  pendiente: { label: 'Programado', c: '#7aa5f8' },
  publicando: { label: 'Publicando…', c: '#d9b66b' },
  publicado: { label: 'Publicado', c: '#4ade80' },
  dudoso: { label: 'No se sabe si salió', c: '#f59e0b' },
  fallo: { label: 'Falló', c: '#e4362b' },
  cancelado: { label: 'Cancelado', c: '#8d8d95' },
}
const ORIGEN = { subido: 'Subido desde HELM', ganador: 'Ganador → prueba', variante: 'Variante', 'auto-publicador': 'Auto-publicador' }
const n = (v) => (v == null ? '—' : Number(v).toLocaleString('es-ES'))
const fecha = (d) => (d ? new Date(d).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—')

function duracionDe(url) {
  return new Promise((resolve) => {
    const v = document.createElement('video')
    v.preload = 'metadata'
    v.onloadedmetadata = () => resolve(Number.isFinite(v.duration) ? v.duration : null)
    v.onerror = () => resolve(null)
    v.src = url
  })
}

export default function Reels({ clientId }) {
  const [tab, setTab] = useState('taller')
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const cargar = useCallback(() => {
    if (!clientId) return
    reelsApi.lista(clientId).then(d => { setDatos(d); setError('') }).catch(e => setError(e.message))
  }, [clientId])
  useEffect(() => { cargar() }, [cargar])
  // Mientras algo se está publicando, se refresca solo.
  useEffect(() => {
    if (!datos?.cola?.some(f => f.estado === 'publicando')) return undefined
    const t = setInterval(cargar, 8000)
    return () => clearInterval(t)
  }, [datos, cargar])

  if (!clientId) return <p className="rl-vacio">Elige un perfil.</p>
  // El Taller no depende de Instagram: se pinta aunque la lista de reels falle.
  if (!datos && tab !== 'taller') {
    return (
      <div className="rl">
        <Tabs tabs={TABS} value={tab} onChange={setTab} />
        <p className="rl-vacio">{error || 'Cargando…'}</p>
      </div>
    )
  }

  return (
    <div className="rl">
      {datos && tab !== 'taller' && <Cuenta cuenta={datos.cuenta} />}
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {error && tab !== 'taller' && <p className="rl-error">{error}</p>}
      {tab === 'taller' && <ReelsTaller clientId={clientId} />}
      {tab === 'publicados' && <Publicados clientId={clientId} datos={datos} recarga={cargar} setError={setError} />}
      {tab === 'publicar' && <Publicar clientId={clientId} datos={datos} recarga={cargar} alPublicar={() => setTab('cola')} />}
      {tab === 'cola' && <Cola clientId={clientId} datos={datos} recarga={cargar} setError={setError} />}
      {tab === 'recursos' && <Recursos clientId={clientId} datos={datos} recarga={cargar} />}
      {tab === 'ajustes' && <Ajustes clientId={clientId} datos={datos} recarga={cargar} />}
    </div>
  )
}

function Cuenta({ cuenta }) {
  if (!cuenta) return <p className="rl-aviso">Este perfil no tiene Instagram conectado. Conéctalo en Ajustes → Instagram para publicar y ver métricas.</p>
  return (
    <p className="rl-cuenta">
      Cuenta: <b>@{cuenta.username || '—'}</b>
      {cuenta.publicar === false && <span className="rl-aviso-inline"> · sin permiso de publicar: reconéctala en Ajustes con «Conectar con permiso de publicar»</span>}
    </p>
  )
}

// ── Publicados ─────────────────────────────────────────────────────────────

function Publicados({ clientId, datos, recarga, setError }) {
  const [orden, setOrden] = useState('fecha')
  const [ocupado, setOcupado] = useState(null)
  const reels = useMemo(() => {
    const r = [...datos.reels]
    if (orden === 'visitas') r.sort((a, b) => (b.visitas || 0) - (a.visitas || 0))
    return r
  }, [datos.reels, orden])

  async function descargar(r) {
    setOcupado(r.media_id)
    try {
      const blob = await reelsApi.descarga(clientId, r.media_id)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `reel-${r.media_id}.mp4`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    } catch (e) { setError(e.message) }
    setOcupado(null)
  }
  async function aPrueba(r) {
    if (!confirm('Se descarga en su carpeta del minipc y se programa como reel de prueba en Instagram. ¿Seguimos?')) return
    setOcupado(r.media_id)
    try { await reelsApi.aPrueba(clientId, r.media_id); recarga() } catch (e) { setError(e.message) }
    setOcupado(null)
  }

  if (!reels.length) return <p className="rl-vacio">Aún no hay reels con métricas. Se traen al sincronizar Instagram (Informe de contenido).</p>
  return (
    <>
      <div className="rl-barra">
        <p>
          Mediana de visitas: <b>{n(Math.round(datos.mediana || 0))}</b>. Los que la superan funcionan mejor que el 50 % del resto
          (solo se juzgan tras 48 h).
        </p>
        <label>Ordenar <select className="helm-select" value={orden} onChange={e => setOrden(e.target.value)}>
          <option value="fecha">Más recientes</option><option value="visitas">Más visitas</option>
        </select></label>
      </div>
      <div className="rl-tabla-env">
        <table className="rl-tabla">
          <thead><tr><th /><th>Publicado</th><th>Visitas</th><th>Alcance</th><th>Guard.</th><th>Comp.</th><th>Ret. media</th><th>Seg.</th><th /></tr></thead>
          <tbody>
            {reels.map(r => (
              <tr key={r.media_id} className={r.supera ? 'supera' : ''}>
                <td className="rl-mini">
                  {r.thumb_url ? <img src={r.thumb_url} alt="" loading="lazy" /> : <span />}
                  <span className="rl-cap" title={r.caption || ''}>{(r.caption || '').slice(0, 70) || '(sin texto)'}</span>
                </td>
                <td>{fecha(r.publicado_en)}</td>
                <td><b>{n(r.visitas)}</b>{r.supera && <TrendingUp size={13} className="rl-sube" aria-label="Supera la mediana" />}</td>
                <td>{n(r.alcance)}</td>
                <td>{n(r.guardados)}</td>
                <td>{n(r.compartidos)}</td>
                <td>{r.retencion_media != null ? `${Number(r.retencion_media).toFixed(1)} s` : "—"}</td>
                <td>{n(r.seguidores_ganados)}</td>
                <td className="rl-acc">
                  {r.permalink && <a className="rl-ico" href={r.permalink} target="_blank" rel="noreferrer" title="Ver en Instagram"><ExternalLink size={14} /></a>}
                  <button className="rl-ico" onClick={() => descargar(r)} disabled={ocupado === r.media_id} title="Descargar"><Download size={14} /></button>
                  {datos.manda && (r.enPrueba
                    ? <span className="rl-chip">En prueba</span>
                    : <button className="helm-btn rl-mini-btn" onClick={() => aPrueba(r)} disabled={ocupado === r.media_id || r.deHelm}><FlaskConical size={13} /> A prueba</button>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

// ── Publicar ───────────────────────────────────────────────────────────────

function Publicar({ clientId, datos, recarga, alPublicar }) {
  const [archivo, setArchivo] = useState(null)
  const [caption, setCaption] = useState('')
  const [trial, setTrial] = useState(false)
  const [estado, setEstado] = useState(null) // { fase, fraccion, error }
  const control = useRef(null)
  useEffect(() => () => control.current?.abort(), [])

  if (!datos.manda) return <p className="rl-vacio">Publicar es solo para quien manda en el perfil.</p>
  if (!datos.cuenta) return <p className="rl-vacio">Conecta Instagram en Ajustes para publicar.</p>

  async function publicar(e) {
    e.preventDefault()
    if (!archivo) return
    const cuenta = datos.cuenta?.username ? `@${datos.cuenta.username}` : 'la cuenta del perfil'
    if (!confirm(`Se va a publicar ${trial ? 'como REEL DE PRUEBA ' : ''}en ${cuenta}. Es público. ¿Publicar?`)) return
    const c = new AbortController()
    control.current = c
    try {
      setEstado({ fase: 'Preparando…', fraccion: 0 })
      const url = URL.createObjectURL(archivo)
      const duracion = await duracionDe(url)
      URL.revokeObjectURL(url)
      const d = await trialReelsApi.fuente(clientId, { nombre: archivo.name, bytes: archivo.size, tipo: archivo.type, duracion })
      const fuenteId = d.fuente?.id || d.fuenteId
      await subePorTrozos({
        url: trialReelsApi.urlTrozo(clientId, fuenteId), archivo, senal: c.signal,
        alProgreso: (fraccion) => setEstado({ fase: 'Subiendo…', fraccion }),
      })
      setEstado({ fase: 'Mandando a Instagram…', fraccion: 1 })
      await reelsApi.publicar(clientId, { fuenteId, caption, trial })
      setArchivo(null); setCaption(''); setEstado(null)
      recarga(); alPublicar()
    } catch (err) {
      if (!c.signal.aborted) setEstado({ error: err.message })
    }
  }

  return (
    <form className="rl-form" onSubmit={publicar}>
      <Field label="Vídeo (MP4 vertical 9:16, hasta 15 min)">
        <Input type="file" accept="video/mp4,video/quicktime" onChange={e => setArchivo(e.target.files?.[0] || null)} />
      </Field>
      <Field label="Texto del reel">
        <Textarea rows={6} maxLength={2200} value={caption} onChange={e => setCaption(e.target.value)} placeholder="El caption, con sus hashtags si los lleva" />
      </Field>
      <label className="rl-check">
        <input type="checkbox" checked={trial} onChange={e => setTrial(e.target.checked)} />
        Publicar como <b>reel de prueba</b> (primero solo lo ven quienes no siguen la cuenta)
      </label>
      {estado?.fase && (
        <div className="rl-progreso"><span style={{ width: `${Math.round((estado.fraccion || 0) * 100)}%` }} /><small>{estado.fase}</small></div>
      )}
      {estado?.error && <p className="rl-error">{estado.error}</p>}
      <button className="helm-btn primary" disabled={!archivo || Boolean(estado?.fase)}><Upload size={15} /> Publicar en Instagram</button>
      <small className="rl-nota">Instagram tarda unos minutos en procesar el vídeo. Lo ves en «Prueba y variantes» mientras se publica.</small>
    </form>
  )
}

// ── Cola: prueba y variantes ───────────────────────────────────────────────

function Cola({ clientId, datos, recarga, setError }) {
  const [filtro, setFiltro] = useState('todo')
  const filas = datos.cola.filter(f => filtro === 'todo' || (filtro === 'pendiente' ? f.estado === 'pendiente' : f.funciona === true))
  const accion = async (fn) => { try { await fn(); recarga() } catch (e) { setError(e.message) } }
  const pendientes = datos.cola.filter(f => f.estado === 'pendiente').length
  const funcionan = datos.cola.filter(f => f.funciona).length

  return (
    <>
      <div className="rl-barra">
        <p>
          <b>{pendientes}</b> programados · <b>{funcionan}</b> reels de prueba que funcionan
          {datos.medianaPrueba != null && <> · mediana de los de prueba: <b>{n(Math.round(datos.medianaPrueba))}</b> visitas</>}
        </p>
        <label>Ver <select className="helm-select" value={filtro} onChange={e => setFiltro(e.target.value)}>
          <option value="todo">Todo</option><option value="pendiente">Programados</option><option value="funciona">Que funcionan</option>
        </select></label>
      </div>
      {!filas.length ? <p className="rl-vacio">Nada en la cola todavía.</p> : (
        <div className="rl-tabla-env">
          <table className="rl-tabla">
            <thead><tr><th>Origen</th><th>Estado</th><th>Cuándo</th><th>Visitas</th><th>Carpeta</th><th /></tr></thead>
            <tbody>
              {filas.map(f => {
                const e = ESTADO[f.estado] || ESTADO.pendiente
                return (
                  <tr key={f.id} className={f.funciona ? 'supera' : ''}>
                    <td>{ORIGEN[f.origen]}{f.generacion > 0 && <small> · gen. {f.generacion}</small>}{f.trial && <small> · prueba</small>}</td>
                    <td><span className="rl-estado" style={{ '--c': e.c }}>{e.label}</span>{f.error && <small className="rl-err-fila" title={f.error}> {f.error.slice(0, 60)}</small>}</td>
                    <td>{fecha(f.estado === 'pendiente' ? f.publicar_en : f.publicado_en)}</td>
                    <td>{n(f.metricas?.visitas)}{f.funciona && <TrendingUp size={13} className="rl-sube" />}{f.variantes_hechas && <small> · 5 variantes</small>}</td>
                    <td className="rl-carpeta" title={f.carpeta || ''}>{(f.carpeta || '').split('/').slice(-2).join('/')}</td>
                    <td className="rl-acc">
                      {f.permalink && <a className="rl-ico" href={f.permalink} target="_blank" rel="noreferrer"><ExternalLink size={14} /></a>}
                      {datos.manda && f.estado === 'pendiente' && <button className="rl-ico" title="Cancelar" onClick={() => accion(() => reelsApi.cancelar(clientId, f.id))}><X size={14} /></button>}
                      {datos.manda && f.estado === 'fallo' && <button className="rl-ico" title="Reintentar" onClick={() => accion(() => reelsApi.reintentar(clientId, f.id))}><RotateCcw size={14} /></button>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

// ── Recursos: encargos de reels a montar en el minipc ─────────────────────

const ESTADO_ENCARGO = {
  subiendo: { label: 'Subiendo…', c: '#d9b66b' },
  referencia: { label: 'Bajando la referencia…', c: '#d9b66b' },
  listo: { label: 'Listo para montar', c: '#7aa5f8' },
  sin_referencia: { label: 'Listo (sin referencia)', c: '#f59e0b' },
  error: { label: 'Error', c: '#e4362b' },
  montado: { label: 'Montado', c: '#4ade80' },
}

function Recursos({ clientId, datos, recarga }) {
  const [enlace, setEnlace] = useState('')
  const [nota, setNota] = useState('')
  const [archivos, setArchivos] = useState([])
  const [estado, setEstado] = useState(null) // { fase, fraccion, error }
  const encargos = useMemo(() => datos.recursos || [], [datos.recursos])
  const enMarcha = encargos.some(e => e.estado === 'subiendo' || e.estado === 'referencia')
  useEffect(() => {
    if (!enMarcha) return undefined
    const t = setInterval(recarga, 6000)
    return () => clearInterval(t)
  }, [enMarcha, recarga])

  async function enviar(e) {
    e.preventDefault()
    if (!archivos.length) return
    try {
      setEstado({ fase: 'Preparando…', fraccion: 0 })
      const { encargo } = await reelsApi.recursoCrear(clientId, {
        enlace, nota, archivos: archivos.map(f => ({ nombre: f.name, bytes: f.size, tipo: f.type })),
      })
      const total = archivos.reduce((t, f) => t + f.size, 0)
      let hecho = 0
      for (let i = 0; i < archivos.length; i++) {
        const f = archivos[i]
        await subePorTrozos({
          url: reelsApi.urlRecurso(clientId, encargo.id, i), archivo: f,
          alProgreso: (_, { cargado }) => setEstado({ fase: `Subiendo ${i + 1} de ${archivos.length}…`, fraccion: (hecho + cargado) / total }),
        })
        hecho += f.size
      }
      setEnlace(''); setNota(''); setArchivos([]); setEstado(null)
      recarga()
    } catch (err) { setEstado({ error: err.message }) }
  }

  return (
    <>
      {datos.manda && (
        <form className="rl-form" onSubmit={enviar}>
          <p className="rl-nota">Sube fotos o vídeos y el enlace del reel que quieres imitar. HELM baja ese reel (su frase y su música) y deja el encargo en el minipc, en ~/auto-publicador/{datos.config?.carpeta || '<carpeta>'}/reels-a-montar/, para montarlo con Claude en local, sin gastar tokens.</p>
          <Field label="Enlace del reel de referencia">
            <Input type="url" value={enlace} onChange={e => setEnlace(e.target.value)} placeholder="https://www.instagram.com/reel/…" required />
          </Field>
          <Field label="Fotos y vídeos (en el orden en que deben salir)">
            <Input type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic,video/mp4,video/quicktime" onChange={e => setArchivos([...(e.target.files || [])])} />
          </Field>
          {archivos.length > 0 && <small className="rl-nota">{archivos.length} archivo(s) · {(archivos.reduce((t, f) => t + f.size, 0) / 1048576).toFixed(1)} MB</small>}
          <Field label="Nota para quien lo monta (opcional)">
            <Textarea rows={3} value={nota} onChange={e => setNota(e.target.value)} placeholder="Ej.: que la frase salga en blanco; usar el vídeo 2 al final" />
          </Field>
          {estado?.fase && <div className="rl-progreso"><span style={{ width: `${Math.round((estado.fraccion || 0) * 100)}%` }} /><small>{estado.fase}</small></div>}
          {estado?.error && <p className="rl-error">{estado.error}</p>}
          <button className="helm-btn primary" disabled={!archivos.length || !enlace.trim() || Boolean(estado?.fase)}><Upload size={15} /> Mandar al minipc</button>
        </form>
      )}
      {!encargos.length ? <p className="rl-vacio">Aún no hay encargos.</p> : (
        <div className="rl-tabla-env" style={{ marginTop: 16 }}>
          <table className="rl-tabla">
            <thead><tr><th>Pedido</th><th>Referencia</th><th>Recursos</th><th>Estado</th><th>Carpeta</th></tr></thead>
            <tbody>
              {encargos.map(x => {
                const e = ESTADO_ENCARGO[x.estado] || ESTADO_ENCARGO.listo
                return (
                  <tr key={x.id} className={x.estado === 'montado' ? 'supera' : ''}>
                    <td>{fecha(x.created_at)}</td>
                    <td><a href={x.enlace} target="_blank" rel="noreferrer">{x.referencia?.cuenta ? `@${x.referencia.cuenta}` : 'Ver reel'} <ExternalLink size={12} /></a></td>
                    <td>{(x.archivos || []).length}</td>
                    <td><span className="rl-estado" style={{ '--c': e.c }}>{e.label}</span>{x.error && <small className="rl-err-fila" title={x.error}> {x.error.slice(0, 50)}</small>}</td>
                    <td className="rl-carpeta" title={x.carpeta || ''}>{(x.carpeta || '').split('/').slice(-2).join('/')}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

// ── Automático ─────────────────────────────────────────────────────────────

function Ajustes({ clientId, datos, recarga }) {
  const [cfg, setCfg] = useState(datos.config)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  async function guardar(cambios) {
    setErr(''); setMsg('')
    try { const r = await reelsApi.config(clientId, cambios); setCfg(r.config); setMsg('Guardado.'); recarga() }
    catch (e) { setErr(e.message) }
  }
  if (!datos.manda) return <p className="rl-vacio">La automatización la configura quien manda en el perfil.</p>
  return (
    <div className="rl-form">
      <label className="rl-check">
        <input type="checkbox" checked={cfg.auto} onChange={e => guardar({ auto: e.target.checked })} />
        <span><b>Ciclo automático</b>: 3 veces al día pasa a prueba los reels que superan la mediana (hasta 3 por pasada) y,
          cuando un reel de prueba supera la mediana de los de prueba, saca 5 variantes y programa una al día durante 5 días.
          Publica solo, como reel de prueba.</span>
      </label>
      <Field label="Tope de reels al día en esta cuenta (Instagram corta en 50; cuenta también lo que publique el auto-publicador)">
        <Input type="number" min={1} max={45} defaultValue={cfg.tope_diario} onBlur={e => Number(e.target.value) !== cfg.tope_diario && guardar({ tope_diario: Number(e.target.value) })} />
      </Field>
      <Field label="Carpeta en el minipc (~/auto-publicador/…)">
        <Input defaultValue={cfg.carpeta || ''} placeholder="p. ej. silvestre.ai" onBlur={e => e.target.value.trim() !== (cfg.carpeta || '') && guardar({ carpeta: e.target.value.trim() })} />
      </Field>
      <small className="rl-nota">Cada reel de prueba va a ~/auto-publicador/{cfg.carpeta || '<carpeta>'}/reels-prueba/&lt;fecha&gt;-&lt;id&gt;/ con su vídeo, su texto y, si funciona, sus variantes.</small>
      {msg && <p className="rl-ok">{msg}</p>}
      {err && <p className="rl-error">{err}</p>}
    </div>
  )
}
