// HELM — Redes: cada perfil conecta su X, YouTube, TikTok y LinkedIn, y HELM
// publica en ellas los mismos reels que van a Instagram (la cola de Reels).
//
//   · Cuentas    conectar / desconectar cada red (OAuth de la propia red).
//   · Publicar   elegir reels de la cola y redes → borradores con el texto ya
//                adaptado a cada red → revisar y aprobar la tanda de una vez
//                (en TikTok, con su pantalla obligatoria: TiktokTanda.jsx).
//   · Historial  lo aprobado, lo publicado y lo que falló.
//
// Backend: api/redes.js (lógica en api/_lib/redes/). Publica el timer
// helm-redes-publica (scripts/redes-publica.mjs).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ExternalLink, Link2, Unlink, RefreshCw } from 'lucide-react'
import { redesApi } from '../lib'
import { Tabs } from '../ui'
import { longitudX, LIMITES } from '../../../api/_lib/redes/texto.js'
import { OpcionesTiktok, CreadorTiktok, ConsentimientoTiktok } from '../redes/TiktokTanda.jsx'
import { useCreatorInfo, opcionesVacias, faltaEnTiktok, ahora } from '../redes/tiktok.js'
import './redes.css'

const TABS = [
  { key: 'cuentas', label: 'Cuentas' },
  { key: 'publicar', label: 'Publicar' },
  { key: 'historial', label: 'Historial' },
]

const RED = {
  x: { nombre: 'X', c: '#e7e7ea', que: 'Publica el vídeo con un texto de hasta 280 caracteres.', revision: 'Hace falta una app en el portal de desarrolladores de X con acceso de escritura (plan de pago por uso).' },
  youtube: { nombre: 'YouTube Shorts', c: '#ff4e45', que: 'Sube el reel como Short con su título y descripción.', revision: 'Hasta que Google apruebe la app, lo que sube HELM queda en privado y hay unas 6 subidas al día en total.' },
  tiktok: { nombre: 'TikTok', c: '#25f4ee', que: 'Publica directamente en la cuenta (Direct Post), con la pantalla de TikTok.', revision: 'Hasta que TikTok audite la app, solo se puede publicar en privado («Solo yo»).' },
  linkedin: { nombre: 'LinkedIn', c: '#5a9bf6', que: 'Publica el vídeo en tu perfil o en tu página de empresa.', revision: 'Las páginas de empresa necesitan que LinkedIn apruebe la Community Management API.' },
}
const ESTADO = {
  borrador: { label: 'Borrador', c: '#a3a3ad' },
  aprobado: { label: 'Programado', c: '#7aa5f8' },
  publicando: { label: 'Publicando…', c: '#d9b66b' },
  publicado: { label: 'Publicado', c: '#4cc38a' },
  dudoso: { label: 'No se sabe si salió', c: '#f0943a' },
  fallo: { label: 'Falló', c: '#f0616a' },
  cancelado: { label: 'Cancelado', c: '#8d8d95' },
}
const PRIV_YT = { public: 'Público', unlisted: 'No listado', private: 'Privado' }
const fecha = (d) => (d ? new Date(d).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—')
const Estado = ({ e }) => <span className="rd-estado" style={{ '--c': ESTADO[e]?.c }}>{ESTADO[e]?.label || e}</span>

// Lo que mide el contador de cada red (como lo cuenta la red).
function medida(red, texto) {
  if (red === 'x') return { n: longitudX(texto), max: LIMITES.x.texto }
  if (red === 'youtube') return { n: [...texto].length, max: LIMITES.youtube.descripcion }
  if (red === 'tiktok') return { n: texto.length, max: LIMITES.tiktok.texto }
  return { n: texto.length, max: LIMITES.linkedin.texto }
}

// `sinCuentas`: dentro de Contenido › YouTube solo se publica; las cuentas
// se conectan en Ajustes › Redes sociales (CuentasRedes, abajo).
export default function Redes({ clientId, sinCuentas = false, onNavigate }) {
  const [tab, setTab] = useState(sinCuentas ? 'publicar' : 'cuentas')
  const [estado, setEstado] = useState(null)
  const [error, setError] = useState('')
  const cargar = useCallback(() => {
    if (!clientId) return
    redesApi.status(clientId).then(d => { setEstado({ ...(d || {}), redes: Array.isArray(d?.redes) ? d.redes : [] }); setError('') }).catch(e => setError(e.message))
  }, [clientId])
  useEffect(() => { cargar() }, [cargar])

  if (!clientId) return <p className="rd-vacio">Elige un perfil.</p>
  if (!estado) return <p className="rd-vacio">{error || 'Cargando…'}</p>
  const conectadas = estado.redes.filter(r => r.conectada).map(r => r.red)

  const pestanas = sinCuentas ? TABS.filter(t => t.key !== 'cuentas') : TABS
  return (
    <div className="rd">
      <Tabs tabs={pestanas} value={tab} onChange={setTab} />
      {sinCuentas && conectadas.length === 0 && (
        <p className="rd-intro">
          Aún no hay ninguna red conectada. Se conectan en{' '}
          {onNavigate ? <button type="button" className="helm-linkbtn" onClick={() => onNavigate('ajustes')}>Ajustes › Redes sociales</button> : 'Ajustes › Redes sociales'}.
        </p>
      )}
      {tab === 'cuentas' && <Cuentas clientId={clientId} estado={estado} recargar={cargar} />}
      {tab === 'publicar' && <Publicar clientId={clientId} conectadas={conectadas} estado={estado} irA={setTab} />}
      {tab === 'historial' && <Historial clientId={clientId} />}
    </div>
  )
}

// Las cuentas de X, YouTube, TikTok y LinkedIn, sueltas: las enseña Ajustes ›
// Redes sociales, junto a Instagram.
export function CuentasRedes({ clientId }) {
  const [estado, setEstado] = useState(null)
  const [error, setError] = useState('')
  const cargar = useCallback(() => {
    if (!clientId) return
    redesApi.status(clientId).then(d => { setEstado({ ...(d || {}), redes: Array.isArray(d?.redes) ? d.redes : [] }); setError('') }).catch(e => setError(e.message))
  }, [clientId])
  useEffect(() => { cargar() }, [cargar])
  if (!estado) return <p className="rd-vacio">{error || 'Cargando…'}</p>
  return <div className="rd"><Cuentas clientId={clientId} estado={estado} recargar={cargar} /></div>
}

// ── Cuentas ──────────────────────────────────────────────────────────────────
function Cuentas({ clientId, estado, recargar }) {
  const q = new URLSearchParams(window.location.search)
  const redVuelta = q.get('red')
  const [msg, setMsg] = useState(() => (q.get('conexion') === 'ok' ? `${RED[redVuelta]?.nombre || 'La red'} conectada.` : ''))
  const [error, setError] = useState(() => (q.get('conexion') === 'error' ? q.get('msg') || 'No se pudo conectar.' : ''))
  const [busy, setBusy] = useState('')
  useEffect(() => {
    // Quita ?red=…&conexion=… de la barra para que un F5 no repita el aviso.
    if (redVuelta) window.history.replaceState(null, '', window.location.pathname)
  }, [redVuelta])

  const hacer = async (red, fn, ok) => {
    setBusy(red); setError(''); setMsg('')
    try { await fn(); if (ok) setMsg(ok); recargar() } catch (e) { setError(e.message) }
    setBusy('')
  }
  const conectar = (red) => hacer(red, async () => { window.location.href = (await redesApi.authUrl(clientId, red)).url })
  const desconectar = (red) => {
    if (!confirm(`¿Desconectar ${RED[red].nombre} de este perfil? Lo programado y sin publicar en esa red se cancela.`)) return
    hacer(red, () => redesApi.unlink(clientId, red), `${RED[red].nombre} desconectada.`)
  }

  return (
    <div className="rd-cuentas">
      <p className="rd-intro">
        Conecta las cuentas de este perfil y HELM publicará en ellas los mismos reels que van a Instagram.
        Cada red pide permiso en su propia página: HELM nunca ve tu contraseña y puedes retirar el permiso
        aquí o desde la propia red cuando quieras.
      </p>
      {msg && <div className="rd-ok">{msg}</div>}
      {error && <div className="rd-error">{error}</div>}
      {/* Las redes cuya app aún no está dada de alta en el servidor no se
          pueden conectar: se juntan en una línea en vez de enseñar tarjetas
          con un botón que no hace nada («Integraciones a medias», 1-dic). */}
      {estado.redes.some(r => !r.appConfigurada && !r.conectada) && (
        <p className="rd-nota" style={{ margin: '0 0 12px' }}>
          Próximamente: {estado.redes.filter(r => !r.appConfigurada && !r.conectada).map(r => RED[r.red].nombre).join(', ')}.
          {' '}Se podrán conectar cuando su app esté dada de alta en el servidor.
        </p>
      )}
      <div className="rd-grid">
        {estado.redes.filter(r => r.appConfigurada || r.conectada).map(r => (
          <div key={r.red} className="rd-card" style={{ '--c': RED[r.red].c }}>
            <div className="rd-card-head">
              <b>{RED[r.red].nombre}</b>
              <span className={'rd-badge' + (r.conectada ? ' on' : '')}>{r.conectada ? 'Conectada' : r.appConfigurada ? 'Sin conectar' : 'App sin configurar'}</span>
            </div>
            <p className="rd-que">{RED[r.red].que}</p>
            {r.conectada && r.cuenta && (
              <div className="rd-cuenta">
                {r.cuenta.foto && <img src={r.cuenta.foto} alt="" />}
                <div>
                  <b>{r.cuenta.nombre || r.cuenta.usuario || 'Cuenta'}</b>
                  <small>{[r.cuenta.usuario && r.red === 'x' ? `@${r.cuenta.usuario}` : r.cuenta.usuario, r.conectadaEn && `desde el ${new Date(r.conectadaEn).toLocaleDateString('es-ES')}`].filter(Boolean).join(' · ')}</small>
                </div>
              </div>
            )}
            {r.avisos?.map(a => <div key={a} className="rd-aviso">{a}</div>)}
            {r.conectada && r.red === 'linkedin' && <AutorLinkedin clientId={clientId} r={r} recargar={recargar} />}
            {r.conectada && r.red === 'youtube' && <PrivacidadYoutube clientId={clientId} r={r} recargar={recargar} />}
            {!r.appConfigurada && <small className="rd-nota">Falta dar de alta la app de {RED[r.red].nombre} en el servidor (claves en variables de entorno).</small>}
            <small className="rd-nota">{RED[r.red].revision}</small>
            <div className="rd-acc">
              {r.conectada ? (
                <>
                  <button className="helm-btn" disabled={Boolean(busy)} onClick={() => conectar(r.red)}><RefreshCw size={14} /> Reconectar</button>
                  <button className="helm-btn" disabled={Boolean(busy)} onClick={() => desconectar(r.red)}><Unlink size={14} /> Desconectar</button>
                </>
              ) : (
                <button className="helm-btn primary" disabled={!r.appConfigurada || Boolean(busy)} onClick={() => conectar(r.red)}>
                  <Link2 size={14} /> {busy === r.red ? 'Un momento…' : `Conectar ${RED[r.red].nombre}`}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <p className="rd-legal">
        Al conectar aceptas las <a href="/legal/condiciones" target="_blank" rel="noreferrer">condiciones</a> y
        la <a href="/legal/privacidad" target="_blank" rel="noreferrer">política de privacidad</a> de HELM.
        YouTube: además, las <a href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">Condiciones de servicio de YouTube</a> y
        la <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">Política de privacidad de Google</a>.
      </p>
    </div>
  )
}

function AutorLinkedin({ clientId, r, recargar }) {
  const opciones = [{ urn: r.cuenta?.id, nombre: `Mi perfil (${r.cuenta?.nombre || 'persona'})` }, ...(r.organizaciones || [])].filter(o => o.urn)
  if (opciones.length < 2 && !r.paginas) return null
  return (
    <label className="rd-campo">
      <span>Publicar en</span>
      <select className="helm-input" value={r.autor || r.cuenta?.id || ''} onChange={e => redesApi.config(clientId, 'linkedin', { autor: e.target.value }).then(recargar).catch(err => alert(err.message))}>
        {opciones.map(o => <option key={o.urn} value={o.urn}>{o.nombre}</option>)}
      </select>
      {r.paginas && opciones.length < 2 && <small className="rd-nota">Esta cuenta no administra ninguna página de empresa.</small>}
    </label>
  )
}

function PrivacidadYoutube({ clientId, r, recargar }) {
  return (
    <label className="rd-campo">
      <span>Privacidad por defecto</span>
      <select className="helm-input" value={r.privacidad} onChange={e => redesApi.config(clientId, 'youtube', { privacidad: e.target.value }).then(recargar).catch(err => alert(err.message))}>
        {Object.entries(PRIV_YT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
    </label>
  )
}

// ── Publicar ─────────────────────────────────────────────────────────────────
function Publicar({ clientId, conectadas, estado, irA }) {
  const [reels, setReels] = useState(null)
  const [pubs, setPubs] = useState([])
  const [elegidos, setElegidos] = useState(() => new Set())
  const [redes, setRedes] = useState(() => new Set())
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const cargar = useCallback(() => {
    Promise.all([redesApi.reels(clientId), redesApi.publicaciones(clientId)])
      .then(([a, b]) => { setReels(a.reels); setPubs(b.publicaciones) })
      .catch(e => setError(e.message))
  }, [clientId])
  useEffect(() => { cargar() }, [cargar])

  const toggle = (set, setter, k) => { const n = new Set(set); n.has(k) ? n.delete(k) : n.add(k); setter(n) }
  const borradores = useMemo(() => pubs.filter(p => p.estado === 'borrador'), [pubs])

  async function preparar() {
    setBusy(true); setError(''); setMsg('')
    try {
      const r = await redesApi.preparar(clientId, [...redes], [...elegidos].map(colaId => ({ colaId })))
      setMsg(`${r.creadas.length} borradores listos para revisar${r.repetidas ? ` (${r.repetidas} ya estaban)` : ''}.`)
      setElegidos(new Set())
      cargar()
    } catch (e) { setError(e.message) }
    setBusy(false)
  }

  if (!conectadas.length) {
    return (
      <div className="rd-vacio">
        Este perfil no tiene ninguna red conectada. <button className="helm-btn" onClick={() => irA('cuentas')}>Conectar cuentas</button>
      </div>
    )
  }
  if (!reels) return <p className="rd-vacio">{error || 'Cargando reels…'}</p>

  return (
    <div className="rd-publicar">
      <section className="rd-paso">
        <h3>1 · Elige reels y redes</h3>
        <p className="rd-nota">Son los reels de la cola de Instagram de este perfil. Cada uno sale en cada red con su texto adaptado; lo revisas en el paso 2.</p>
        <div className="rd-redes-elige">
          {conectadas.map(r => (
            <label key={r} className="rd-check"><input type="checkbox" checked={redes.has(r)} onChange={() => toggle(redes, setRedes, r)} /> {RED[r].nombre}</label>
          ))}
        </div>
        <div className="rd-lista">
          {reels.length === 0 && <p className="rd-nota">La cola de Reels está vacía.</p>}
          {reels.map(r => (
            <label key={r.id} className={'rd-reel' + (r.existe ? '' : ' off')}>
              <input type="checkbox" disabled={!r.existe} checked={elegidos.has(r.id)} onChange={() => toggle(elegidos, setElegidos, r.id)} />
              <div>
                <b>{r.nombre}</b>
                <small>{r.trial ? 'Prueba' : 'Normal'} · Instagram: {r.estado === 'publicado' ? `publicado ${fecha(r.publicadoEn)}` : r.estado === 'pendiente' ? `programado ${fecha(r.publicarEn)}` : r.estado}
                  {Object.keys(r.redes).length > 0 && ` · ya en ${Object.entries(r.redes).map(([k, v]) => `${RED[k].nombre} (${ESTADO[v]?.label.toLowerCase()})`).join(', ')}`}
                  {!r.existe && ' · el archivo ya no está en el minipc'}</small>
                <span className="rd-cap">{String(r.caption || '').slice(0, 160)}</span>
              </div>
            </label>
          ))}
        </div>
        <button className="helm-btn primary" disabled={busy || !elegidos.size || !redes.size} onClick={preparar}>
          Preparar {elegidos.size * redes.size || ''} borradores
        </button>
      </section>
      {msg && <div className="rd-ok">{msg}</div>}
      {error && <div className="rd-error">{error}</div>}
      <Revisar clientId={clientId} borradores={borradores} reels={reels} estado={estado} recargar={cargar} irA={irA} />
    </div>
  )
}

// Paso 2: revisar y aprobar la tanda de borradores de una vez.
function Revisar({ clientId, borradores, reels, estado, recargar, irA }) {
  const porId = useMemo(() => Object.fromEntries(reels.map(r => [r.id, r])), [reels])
  const hayTiktok = borradores.some(b => b.red === 'tiktok')
  const { info, error: errTT } = useCreatorInfo(clientId, hayTiktok)
  const [edit, setEdit] = useState({})
  const [duraciones, setDuraciones] = useState({})
  const [cuando, setCuando] = useState('')
  const [espaciar, setEspaciar] = useState(0)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [errores, setErrores] = useState([])
  const ytPriv = estado.redes.find(r => r.red === 'youtube')?.privacidad || 'public'

  // Lo editado de cada borrador (texto, título, opciones). Lo no tocado sale de
  // su valor inicial: en TikTok, opciones vacías (nada elegido por defecto).
  const inicial = (b) => ({ texto: b.texto || '', titulo: b.titulo || '', opciones: b.red === 'tiktok' ? opcionesVacias() : b.red === 'youtube' ? { privacidad: ytPriv } : {}, incluir: true })
  const porBorrador = Object.fromEntries(borradores.map(b => [b.id, b]))
  const valor = (b) => edit[b.id] || inicial(b)
  const setE = (id, cambio) => setEdit(p => ({ ...p, [id]: { ...(p[id] || inicial(porBorrador[id])), ...cambio } }))
  const tiktoks = borradores.filter(b => b.red === 'tiktok')
  const [todos, setTodos] = useState(opcionesVacias())

  const incluidos = borradores.filter(b => valor(b).incluir)
  const problemas = incluidos.map(b => {
    const e = valor(b)
    const m = medida(b.red, e.texto)
    if (m.n > m.max) return { id: b.id, motivo: `${RED[b.red].nombre}: el texto pasa de ${m.max}` }
    if (b.red === 'tiktok') {
      const f = faltaEnTiktok(e.opciones, info, duraciones[b.cola_id])
      if (f) return { id: b.id, motivo: `TikTok: ${f}` }
    }
    return null
  }).filter(Boolean)
  const marcaEnTanda = incluidos.some(b => b.red === 'tiktok' && valor(b).opciones.comercial && valor(b).opciones.contenidoDeMarca)

  async function aprobar() {
    setBusy(true); setMsg(''); setErrores([])
    const base = cuando ? new Date(cuando).getTime() : ahora()
    // Espaciar: cada reel (no cada red) sale `espaciar` horas después del anterior.
    const orden = [...new Set(incluidos.map(b => b.cola_id))]
    try {
      const r = await redesApi.aprobar(clientId, incluidos.map(b => ({
        id: b.id,
        texto: valor(b).texto,
        titulo: valor(b).titulo,
        opciones: b.red === 'tiktok' ? { ...valor(b).opciones, consentimiento: true } : valor(b).opciones,
        publicarEn: new Date(base + orden.indexOf(b.cola_id) * espaciar * 3600_000).toISOString(),
      })))
      setMsg(`${r.aprobadas} publicaciones programadas.`)
      setErrores(r.errores || [])
      recargar()
    } catch (e) { setErrores([{ error: e.message }]) }
    setBusy(false)
  }
  const cancelar = (id) => redesApi.cancelar(clientId, id).then(recargar).catch(e => alert(e.message))

  if (!borradores.length) {
    return (
      <section className="rd-paso">
        <h3>2 · Revisa y aprueba</h3>
        <p className="rd-nota">No hay borradores. Lo ya aprobado está en <button className="rd-link" onClick={() => irA('historial')}>Historial</button>.</p>
      </section>
    )
  }

  // Agrupado por reel: el vídeo una vez y debajo cada red.
  const grupos = []
  for (const b of borradores) {
    let g = grupos.find(x => x.cola === b.cola_id)
    if (!g) { g = { cola: b.cola_id, items: [] }; grupos.push(g) }
    g.items.push(b)
  }

  return (
    <section className="rd-paso">
      <h3>2 · Revisa y aprueba ({borradores.length})</h3>
      {hayTiktok && <CreadorTiktok info={info} error={errTT} />}
      {tiktoks.length > 1 && info && (
        <details className="rd-todos">
          <summary>Mismas opciones de TikTok para los {tiktoks.length} vídeos</summary>
          <OpcionesTiktok op={todos} setOp={setTodos} info={info} />
          <button className="helm-btn" disabled={Boolean(faltaEnTiktok(todos, info))}
            onClick={() => tiktoks.forEach(b => setE(b.id, { opciones: { ...todos } }))}>Aplicar a todos</button>
        </details>
      )}
      {grupos.map(g => {
        const reel = porId[g.cola] || {}
        return (
          <div key={g.cola || g.items[0].id} className="rd-grupo">
            <div className="rd-preview">
              {reel.videoUrl
                ? <video src={reel.videoUrl} controls preload="metadata" playsInline onLoadedMetadata={e => { const d = e.currentTarget.duration; setDuraciones(p => ({ ...p, [g.cola]: d })) }} />
                : <div className="rd-sinvideo">Sin vista previa</div>}
              <small>{reel.nombre}{duraciones[g.cola] ? ` · ${Math.round(duraciones[g.cola])} s` : ''}</small>
            </div>
            <div className="rd-items">
              {g.items.map(b => {
                const e = valor(b)
                const m = medida(b.red, e.texto)
                return (
                  <div key={b.id} className={'rd-item' + (e.incluir ? '' : ' off')} style={{ '--c': RED[b.red].c }}>
                    <div className="rd-item-head">
                      <label className="rd-check"><input type="checkbox" checked={e.incluir} onChange={ev => setE(b.id, { incluir: ev.target.checked })} /> <b>{RED[b.red].nombre}</b></label>
                      <button className="rd-link" onClick={() => cancelar(b.id)}>Descartar</button>
                    </div>
                    {b.red === 'youtube' && (
                      <>
                        <label className="rd-campo"><span>Título ({[...e.titulo].length}/100)</span>
                          <input className="helm-input" maxLength={100} value={e.titulo} onChange={ev => setE(b.id, { titulo: ev.target.value })} /></label>
                        <label className="rd-campo"><span>Privacidad</span>
                          <select className="helm-input" value={e.opciones.privacidad} onChange={ev => setE(b.id, { opciones: { privacidad: ev.target.value } })}>
                            {Object.entries(PRIV_YT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                          </select></label>
                      </>
                    )}
                    <label className="rd-campo">
                      <span>{b.red === 'youtube' ? 'Descripción' : 'Texto'} <em className={m.n > m.max ? 'rd-err' : ''}>{m.n}/{m.max}</em></span>
                      <textarea className="helm-input" rows={b.red === 'x' ? 3 : 5} value={e.texto} onChange={ev => setE(b.id, { texto: ev.target.value })} />
                    </label>
                    {b.red === 'tiktok' && info && <OpcionesTiktok op={e.opciones} setOp={op => setE(b.id, { opciones: op })} info={info} />}
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}
      <div className="rd-aprobar">
        <label className="rd-campo"><span>Cuándo</span>
          <input type="datetime-local" className="helm-input" value={cuando} onChange={e => setCuando(e.target.value)} />
          <small className="rd-nota">Vacío = en cuanto pase el publicador (cada 10 min).</small></label>
        <label className="rd-campo"><span>Entre un reel y el siguiente</span>
          <select className="helm-input" value={espaciar} onChange={e => setEspaciar(Number(e.target.value))}>
            <option value={0}>Todos a la vez</option>
            {[1, 2, 3, 4, 6, 8, 12, 24].map(h => <option key={h} value={h}>{h} h</option>)}
          </select></label>
        <div>
          {problemas.map(p => <div key={p.id} className="rd-err">{p.motivo}</div>)}
          {incluidos.some(b => b.red === 'tiktok') && <ConsentimientoTiktok marca={marcaEnTanda} />}
          <button className="helm-btn primary" disabled={busy || !incluidos.length || problemas.length > 0 || (hayTiktok && !info)} onClick={aprobar}>
            {busy ? 'Aprobando…' : `Aprobar y publicar ${incluidos.length}`}
          </button>
          {msg && <div className="rd-ok">{msg}</div>}
          {errores.map((x, i) => <div key={i} className="rd-err">{x.error}</div>)}
        </div>
      </div>
    </section>
  )
}

// ── Historial ────────────────────────────────────────────────────────────────
function Historial({ clientId }) {
  const [pubs, setPubs] = useState(null)
  const [error, setError] = useState('')
  const cargar = useCallback(() => redesApi.publicaciones(clientId).then(d => setPubs(d.publicaciones.filter(p => p.estado !== 'borrador'))).catch(e => setError(e.message)), [clientId])
  useEffect(() => { cargar() }, [cargar])
  useEffect(() => {
    if (!pubs?.some(p => p.estado === 'publicando')) return undefined
    const t = setInterval(cargar, 10_000)
    return () => clearInterval(t)
  }, [pubs, cargar])
  const accion = (fn, id, pregunta) => { if (pregunta && !confirm(pregunta)) return; fn(clientId, id).then(cargar).catch(e => alert(e.message)) }

  if (!pubs) return <p className="rd-vacio">{error || 'Cargando…'}</p>
  if (!pubs.length) return <p className="rd-vacio">Todavía no se ha programado nada en estas redes.</p>
  return (
    <div className="rd-tabla-env">
      <table className="rd-tabla">
        <thead><tr><th>Red</th><th>Texto</th><th>Estado</th><th>Cuándo</th><th /></tr></thead>
        <tbody>
          {pubs.map(p => (
            <tr key={p.id}>
              <td><b style={{ color: RED[p.red].c }}>{RED[p.red].nombre}</b></td>
              <td className="rd-cap">{p.titulo ? <b>{p.titulo} · </b> : null}{String(p.texto || '').slice(0, 120)}
                {p.error && <div className="rd-err">{p.error}</div>}
                {p.red === 'youtube' && p.resultado?.privacidad && p.resultado.privacidad !== (p.opciones?.privacidad || 'public') && (
                  <div className="rd-aviso-inline">YouTube lo ha dejado en «{PRIV_YT[p.resultado.privacidad]}» (app sin auditar).</div>
                )}
              </td>
              <td><Estado e={p.estado} /></td>
              <td>{fecha(p.publicado_en || p.publicar_en)}</td>
              <td className="rd-acc-fila">
                {p.permalink && <a className="rd-ico" href={p.permalink} target="_blank" rel="noreferrer" title="Ver"><ExternalLink size={14} /></a>}
                {['aprobado', 'fallo', 'dudoso'].includes(p.estado) && <button className="rd-link" onClick={() => accion(redesApi.cancelar, p.id)}>Cancelar</button>}
                {p.estado === 'fallo' && <button className="rd-link" onClick={() => accion(redesApi.reintentar, p.id)}>Reintentar</button>}
                {p.estado === 'dudoso' && <button className="rd-link" onClick={() => accion(redesApi.reintentar, p.id, `Puede que ya se publicara en ${RED[p.red].nombre}. Míralo allí antes. ¿Reintentar igualmente?`)}>Reintentar</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
