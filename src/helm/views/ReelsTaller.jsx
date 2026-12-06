// HELM — Reels · Taller: todo lo que está pasando con los reels del perfil, en
// una sola vista y SOLO LECTURA. Lo que se está editando ahora, lo que va a
// salir (con su vídeo y su título), las colas, lo publicado en los últimos 7
// días y lo que hay que mirar a mano. Se refresca solo cada minuto.
// Backend: GET /api/reels?action=taller (api/_lib/reels-taller.js); los vídeos
// y las miniaturas llegan con enlaces firmados (action=taller-media).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Scissors, CalendarClock, Layers, CheckCircle2, AlertTriangle, Play, X, ExternalLink, RefreshCw, Clapperboard, Eye,
} from 'lucide-react'
import { reelsApi } from '../lib'
import './reelsTaller.css'

const SECCIONES = [
  { key: 'edicion', label: 'En edición', Icono: Scissors },
  { key: 'proximas', label: 'Próximas', Icono: CalendarClock },
  { key: 'cola', label: 'En cola', Icono: Layers },
  { key: 'publicado', label: 'Publicado', Icono: CheckCircle2 },
  { key: 'avisos', label: 'Avisos', Icono: AlertTriangle },
]
const CLAVE_SECCION = 'helm-reels-taller-seccion'
const C = { verde: 'var(--green, #4cc38a)', ambar: 'var(--amber, #f0943a)', rojo: 'var(--red, #f0616a)', azul: 'var(--azul, #7aa5f8)', oro: 'var(--oro, #d9b66b)', gris: 'var(--text-mut, #8d8d95)' }
const COLOR_TRABAJO = {
  por_montar: C.gris, en_edicion: C.oro, en_revision: C.azul, montado: C.azul, midiendo: C.azul, medido: C.azul,
  pendiente: C.gris, aprobado: C.verde, con_fallos: C.ambar, en_cola: C.verde, nuevo: C.oro,
}
const SESION = {
  trabajando: { texto: 'Trabajando ahora', c: C.verde },
  esperando: { texto: 'Abierta, sin cambios', c: C.ambar },
  en_pausa: { texto: 'En pausa', c: C.azul },
  parada: { texto: 'Parada', c: C.gris },
  terminada: { texto: 'Terminada', c: C.verde },
}
const TAREA = { curso: C.oro, revision: C.azul, bloqueada: C.rojo, backlog: C.gris }

// ── Fechas en hora de España ───────────────────────────────────────────────
const fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' })
const fmtHora = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' })
const fmtLargo = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', weekday: 'long', day: 'numeric', month: 'short' })
const diaDe = (d) => fmtDia.format(new Date(d))
const hora = (d) => (d ? fmtHora.format(new Date(d)) : '')
function nombreDia(d, ahora = Date.now()) {
  const k = diaDe(d)
  if (k === diaDe(ahora)) return 'Hoy'
  if (k === diaDe(ahora + 86_400_000)) return 'Mañana'
  if (k === diaDe(ahora - 86_400_000)) return 'Ayer'
  const s = fmtLargo.format(new Date(d))
  return s[0].toUpperCase() + s.slice(1)
}
/** La hora de una pasada; si sale con retardo al azar y aún no se sabe el minuto, «21:30–21:35». */
const horaPasada = (p) => (p.margenMin ? `${hora(p.cuando)}–${hora(new Date(p.cuando).getTime() + p.margenMin * 60_000)}` : hora(p.cuando))
const cuandoCorto = (d) => (d ? `${nombreDia(d).toLowerCase()} a las ${hora(d)}` : '')
function haceRato(d, ahora = Date.now()) {
  if (!d) return ''
  const min = Math.round((ahora - new Date(d).getTime()) / 60_000)
  if (min < 1) return 'ahora mismo'
  if (min < 60) return `hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `hace ${h} h`
  const dd = Math.round(h / 24)
  return `hace ${dd} ${dd === 1 ? 'día' : 'días'}`
}
const n = (v) => Number(v || 0).toLocaleString('es-ES')

// La sección elegida se recuerda por perfil (y solo en este navegador).
function leeSeccion(clientId) {
  try { return localStorage.getItem(`${CLAVE_SECCION}:${clientId}`) } catch { return null }
}
function guardaSeccion(clientId, v) {
  try { localStorage.setItem(`${CLAVE_SECCION}:${clientId}`, v) } catch { /* sin almacenamiento */ }
}

export default function ReelsTaller({ clientId }) {
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)
  const [elegida, setElegida] = useState(() => leeSeccion(clientId))
  const [viendo, setViendo] = useState(null)

  const ultimaCarga = useRef(0)
  const cargar = useCallback(() => {
    if (!clientId) return Promise.resolve(null)
    ultimaCarga.current = Date.now()
    return reelsApi.taller(clientId)
      .then(r => { setD(r); setError(''); return r })
      .catch(e => { setError(e.message || 'No se ha podido cargar el taller'); return null })
      .finally(() => setCargando(false))
  }, [clientId])
  useEffect(() => { cargar() }, [cargar])
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') cargar() }, 60_000)
    // Al volver a la pestaña (o desbloquear el móvil) se recarga si lo que hay es de hace más de 50 s:
    // así no se ven datos viejos ni enlaces caducados.
    const alVolver = () => { if (document.visibilityState === 'visible' && Date.now() - ultimaCarga.current > 50_000) cargar() }
    document.addEventListener('visibilitychange', alVolver)
    window.addEventListener('focus', alVolver)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', alVolver); window.removeEventListener('focus', alVolver) }
  }, [cargar])

  const cuentas = useMemo(() => contar(d), [d])
  const seccion = elegida && SECCIONES.some(s => s.key === elegida) ? elegida : (d?.sesiones?.length ? 'edicion' : 'proximas')
  const elige = (k) => { setElegida(k); guardaSeccion(clientId, k) }
  // Las próximas traen el reel en ligero: para verlo se busca el completo (con su texto) en su cola.
  const ver = useCallback((r) => {
    const completo = (d?.colas || []).flatMap(c => c.reels).find(x => x.id === r.id)
    setViendo(completo || r)
  }, [d])
  const recargar = () => { setCargando(true); cargar() }
  // El enlace del vídeo abierto había caducado: se recarga y se abre el mismo reel con su enlace nuevo.
  const renueva = useCallback(async (id, antes) => {
    const nd = await cargar()
    const fresco = nd ? buscaReel(nd, id) : null
    if (!fresco?.video || fresco.video === antes) return false
    setViendo(fresco)
    return true
  }, [cargar])

  if (!d) return <p className="rl-vacio">{error || 'Cargando el taller…'}</p>
  if (d.sinTaller) {
    return (
      <div className="tl">
        <p className="tl-vacio-grande">Este perfil todavía no tiene reels con publicación automática. Cuando se le prepare, aquí verás lo que se edita, lo que va a salir y lo publicado.</p>
      </div>
    )
  }

  return (
    <div className="tl">
      <div className="tl-cabecera">
        <div>
          <h2 className="tl-h2">Taller de reels{d.instagram ? <span className="tl-cuenta"> · {d.instagram}</span> : null}</h2>
          <p className="tl-sub">Todo lo que se está haciendo con los reels de {d.nombre}. Solo para mirar: aquí no se publica ni se borra nada.</p>
        </div>
        <button className="helm-btn tl-recargar" onClick={recargar} disabled={cargando} aria-label="Actualizar ahora">
          <RefreshCw size={14} className={cargando ? 'tl-gira' : ''} /> {cargando ? 'Actualizando…' : `Actualizado a las ${hora(d.actualizado)}`}
        </button>
      </div>
      {error && <p className="rl-error">{error}</p>}
      {d.nota && <p className="tl-nota">{d.nota}</p>}

      <Resumen d={d} onPlay={ver} />

      <nav className="tl-secciones" aria-label="Secciones del taller">
        {SECCIONES.map(({ key, label, Icono }) => (
          <button key={key} className={'tl-sec' + (seccion === key ? ' on' : '') + (key === 'avisos' && cuentas.avisos ? ' alerta' : '')} onClick={() => elige(key)}>
            <Icono size={14} /> {label}{cuentas[key] ? <span className="tl-pill">{cuentas[key]}</span> : null}
          </button>
        ))}
      </nav>

      {seccion === 'edicion' && <EnEdicion d={d} onPlay={setViendo} />}
      {seccion === 'proximas' && <Proximas d={d} onPlay={ver} />}
      {seccion === 'cola' && <EnCola d={d} onPlay={setViendo} />}
      {seccion === 'publicado' && <Publicado d={d} onPlay={setViendo} />}
      {seccion === 'avisos' && <Avisos d={d} onPlay={setViendo} />}

      {viendo && <Visor key={viendo.video || viendo.id} r={viendo} onClose={() => setViendo(null)} onGone={cargar} onCaducado={renueva} />}
    </div>
  )
}

/** Un reel por su id en cualquier lista del taller (el completo, con su texto). */
function buscaReel(d, id) {
  const listas = [
    ...(d.colas || []).map(c => c.reels || []),
    d.publicados || [], d.porRevisar || [],
    ...(d.trabajo || []).map(t => t.reels || []),
  ]
  for (const l of listas) { const r = l.find(x => x.id === id); if (r) return r }
  return (d.proximas || []).map(p => p.reel).find(r => r?.id === id) || null
}

function contar(d) {
  if (!d || d.sinTaller) return {}
  return {
    edicion: d.resumen?.enEdicion || 0,
    proximas: (d.proximas || []).filter(p => !p.hueco).length,
    cola: (d.colas || []).reduce((s, c) => s + (c.total || 0), 0),
    publicado: d.publicadosTotal ?? (d.publicados || []).length,
    avisos: (d.porRevisar || []).length + (d.alertas || []).filter(a => a.nivel === 'fallo' || a.nivel === 'dudoso').length,
  }
}

// ── Resumen de arriba ─────────────────────────────────────────────────────

function Resumen({ d, onPlay }) {
  const r = d.resumen || {}
  const porTipo = new Map()
  for (const c of r.enCola || []) {
    const etiqueta = c.tipo === 'normal_ig' ? 'Instagram' : c.tipo === 'prueba_ig' ? 'Instagram · prueba' : (d.colas.find(x => x.tipo === 'redes')?.donde || 'Otras redes')
    const v = porTipo.get(etiqueta) || { total: 0, parada: true }
    v.total += c.total
    v.parada = v.parada && c.parada
    porTipo.set(etiqueta, v)
  }
  const p = r.proxima
  return (
    <>
      <div className="tl-chips">
        <span className="tl-chip" style={{ '--c': C.oro }}><Scissors size={13} /> En edición <b>{n(r.enEdicion)}</b></span>
        {[...porTipo].map(([k, v]) => (
          <span key={k} className={'tl-chip' + (v.parada ? ' apagado' : '')} style={{ '--c': C.azul }} title={v.parada ? 'Publicación apagada' : undefined}>
            <Layers size={13} /> En cola · {k} <b>{n(v.total)}</b>{v.parada ? <small> (parada)</small> : null}
          </span>
        ))}
        <span className="tl-chip" style={{ '--c': r.porRevisar ? C.rojo : C.gris }}><AlertTriangle size={13} /> Por revisar <b>{n(r.porRevisar)}</b></span>
        <span className="tl-chip" style={{ '--c': C.verde }}><CheckCircle2 size={13} /> Publicados hoy <b>{n(r.publicadosHoy)}</b></span>
      </div>
      {p && (
        <button className={'tl-proxima' + (p.hueco ? ' hueco' : '')} onClick={() => p.reel?.video && onPlay(p.reel)} disabled={!p.reel?.video}>
          {p.reel ? <span className="tl-proxima-mini"><Miniatura key={p.reel.id} r={p.reel} /></span> : null}
          <span className="tl-proxima-txt">
            <small>Lo próximo que sale</small>
            <b>{p.enMarcha ? `Saliendo ahora · ${p.donde}` : `${nombreDia(p.cuando)} a las ${horaPasada(p)} · ${p.donde}`}</b>
            <span>{p.reel ? p.reel.titulo : 'Hueco sin vídeo: la cola está vacía'}</span>
          </span>
          {p.reel?.video ? <Play size={18} className="tl-proxima-play" /> : null}
        </button>
      )}
    </>
  )
}

// ── Piezas comunes ────────────────────────────────────────────────────────

function Pildora({ c, children }) {
  return <span className="tl-estado" style={{ '--c': c }}>{children}</span>
}

/**
 * La miniatura: el fotograma que prepara el servidor; mientras no está, un
 * marcador que reintenta. Una vez cargada se queda con ESE enlace aunque el
 * refresco traiga otro (así no se vuelve a bajar ni parpadea); solo si falla
 * pasa al enlace nuevo.
 */
function Miniatura({ r }) {
  const fuentes = useMemo(() => [r.miniatura, r.miniaturaIg].filter(Boolean), [r.miniatura, r.miniaturaIg])
  const [cargada, setCargada] = useState(null) // { id, url } del enlace que ya ha cargado
  const [i, setI] = useState(0)
  const [ronda, setRonda] = useState(0)
  const espera = useRef(null)
  useEffect(() => () => clearTimeout(espera.current), [])
  // Enlace nuevo (refresco o token renovado): se vuelve a intentar desde el principio.
  const clave = fuentes.join('|')
  const [vista, setVista] = useState(clave)
  if (vista !== clave) { setVista(clave); setI(0); setRonda(0) }
  const fija = cargada?.id === r.id ? cargada.url : null
  const src = fuentes[i]
  const url = fija || (src && ronda && src === r.miniatura ? `${src}&n=${ronda}` : src)
  const falla = () => {
    if (fija) { setCargada(null); setI(0); return } // el enlace de antes ha caducado: se usa el nuevo
    if (i + 1 < fuentes.length) return setI(i + 1)
    setI(fuentes.length)
    // El servidor la está preparando (de una en una): se vuelve a pedir en un rato.
    clearTimeout(espera.current)
    espera.current = setTimeout(() => { setRonda(x => x + 1); setI(0) }, Math.min(15_000 + ronda * 10_000, 60_000))
  }
  if (!url) {
    return <span className="tl-mini-vacia"><Clapperboard size={20} /><small>{fuentes.length ? 'Preparando la miniatura' : r.video ? 'Sin miniatura' : 'Aún sin vídeo'}</small></span>
  }
  return <img src={url} alt="" loading="lazy" decoding="async" onLoad={() => { if (!fija) setCargada({ id: r.id, url }) }} onError={falla} />
}

function Tarjeta({ r, onPlay, arriba, children }) {
  return (
    <article className="tl-card">
      <button className="tl-thumb" onClick={() => r.video && onPlay(r)} disabled={!r.video} aria-label={r.video ? `Ver el reel: ${r.titulo}` : r.titulo}>
        <Miniatura r={r} />
        {r.video && <span className="tl-play"><Play size={16} /></span>}
        {r.codigo && <span className="tl-codigo">{r.codigo}</span>}
      </button>
      <div className="tl-card-body">
        {arriba}
        <p className="tl-titulo" title={r.titulo}>{r.titulo}</p>
        {children}
        {r.caption && r.caption.trim() !== r.titulo && (
          <details className="tl-texto">
            <summary>Ver el texto</summary>
            <p>{r.caption}</p>
          </details>
        )}
      </div>
    </article>
  )
}

function Rejilla({ reels, onPlay, render }) {
  return (
    <div className="tl-rejilla">
      {reels.map(r => <Tarjeta key={r.id} r={r} onPlay={onPlay} {...(render ? render(r) : {})} />)}
    </div>
  )
}

function Vacio({ children }) {
  return <p className="tl-vacio">{children}</p>
}

// ── En edición ────────────────────────────────────────────────────────────

function EnEdicion({ d, onPlay }) {
  const sesiones = d.sesiones || []
  const trabajo = d.trabajo || []
  return (
    <section className="tl-seccion">
      {!sesiones.length && !trabajo.length && <Vacio>Ahora mismo no se está editando nada para este perfil.</Vacio>}
      {sesiones.map(s => {
        const e = SESION[s.estado] || SESION.parada
        return (
          <div key={s.nombre} className="tl-sesion">
            <div className="tl-sesion-cab">
              <b>{s.nombre}</b>
              <Pildora c={e.c}>{s.estado === 'en_pausa' && s.reanuda ? `En pausa hasta las ${hora(s.reanuda)}` : e.texto}</Pildora>
              {s.actividad && <small className="tl-mut">Último movimiento {haceRato(s.actividad)}</small>}
            </div>
            {s.paso?.otro && <p className="tl-mut tl-paso">Ahora mismo está con los reels de otro perfil.</p>}
            {s.paso?.texto && (
              <p className="tl-paso"><span className="tl-mut">{s.paso.otro ? 'Lo último que dijo de este perfil' : 'Lo último que ha dicho'}{s.paso.cuando ? ` (${haceRato(s.paso.cuando)})` : ''}:</span> «{s.paso.texto}»</p>
            )}
            {s.estado === 'parada' && <p className="tl-mut tl-paso">La edición no está en marcha ahora. Si se cortó sin terminar, se vuelve a poner en marcha sola en unos minutos.</p>}
          </div>
        )
      })}
      {trabajo.map(t => (
        <div key={t.etiqueta} className="tl-bloque">
          <h3 className="tl-h3">{t.etiqueta} <span className="tl-pill">{t.reels.length}</span></h3>
          {!t.reels.length ? <Vacio>Todavía no hay ningún vídeo montado.</Vacio> : (
            <Rejilla reels={t.reels} onPlay={onPlay} render={(r) => ({
              arriba: <Pildora c={COLOR_TRABAJO[r.estado] || C.gris}>{r.estadoTexto || 'Montado'}</Pildora>,
              children: (
                <>
                  {r.modificado && <small className="tl-mut">Último cambio {haceRato(r.modificado)}</small>}
                  {r.fallos?.length ? <ul className="tl-fallos">{r.fallos.map((f, i) => <li key={i}>{f}</li>)}</ul> : null}
                </>
              ),
            })} />
          )}
        </div>
      ))}
      {d.interno && (
        <div className="tl-bloque">
          <h3 className="tl-h3">Tareas de la Fábrica <span className="tl-pill">{(d.tareas || []).length}</span></h3>
          {!(d.tareas || []).length ? <Vacio>No hay tareas abiertas de reels para este perfil.</Vacio> : (
            <ul className="tl-tareas">
              {d.tareas.map(t => (
                <li key={t.id}>
                  <div className="tl-tarea-cab"><Pildora c={TAREA[t.estado] || C.gris}>{t.estadoTexto}</Pildora><b>{t.titulo}</b></div>
                  {t.nota && <p><span className="tl-mut">{t.nota.fecha ? `${t.nota.fecha} · ` : ''}</span>{t.nota.texto}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

// ── Próximas publicaciones ────────────────────────────────────────────────

/**
 * Las próximas de cada día, en orden de hora. Las pasadas sin vídeo seguidas
 * (sin ninguna con vídeo en medio) se juntan en una línea en su sitio.
 */
function agrupaProximas(proximas) {
  const m = new Map()
  for (const p of [...(proximas || [])].sort((a, b) => String(a.cuando).localeCompare(String(b.cuando)))) {
    const k = diaDe(p.cuando)
    if (!m.has(k)) m.set(k, { cuando: p.cuando, items: [] })
    const g = m.get(k)
    if (!p.hueco) { g.items.push({ tipo: 'fila', p }); continue }
    let tramo = g.items.at(-1)
    if (tramo?.tipo !== 'huecos') { tramo = { tipo: 'huecos', desde: p.cuando, porDonde: new Map() }; g.items.push(tramo) }
    const h = tramo.porDonde.get(p.donde) || { donde: p.donde, n: 0, desde: p.cuando, hasta: p.cuando }
    h.n++; h.hasta = p.cuando
    tramo.porDonde.set(p.donde, h)
  }
  return [...m.values()]
}

function textoHuecos(h) {
  return h.n === 1
    ? `${hora(h.desde)} · ${h.donde}: hueco sin vídeo (la cola está vacía)`
    : `${h.donde}: ${h.n} pasadas sin vídeo, de ${hora(h.desde)} a ${hora(h.hasta)} (la cola está vacía)`
}

function Proximas({ d, onPlay }) {
  const dias = useMemo(() => agrupaProximas(d.proximas), [d.proximas])
  if (!dias.length) return <section className="tl-seccion"><Vacio>No hay ninguna publicación programada en los próximos 3 días.</Vacio></section>
  return (
    <section className="tl-seccion">
      <p className="tl-mut tl-explica">Lo que saldrá en los próximos 3 días, en hora de España y por orden de hora. Cada pasada se lleva el siguiente vídeo de su cola. Cuando pone dos horas («21:30–21:35»), sale en algún momento de ese margen.</p>
      {dias.map(g => (
        <div key={g.cuando} className="tl-dia">
          <h3 className="tl-h3">{nombreDia(g.cuando)}</h3>
          <ul className="tl-filas">
            {g.items.map(it => it.tipo === 'fila' ? (
              <li key={`${it.p.cuando}-${it.p.tipo}-${it.p.reel.id}`}>
                <button className="tl-fila" onClick={() => it.p.reel?.video && onPlay(it.p.reel)} disabled={!it.p.reel?.video}>
                  <span className="tl-fila-mini"><Miniatura r={it.p.reel} />{it.p.reel.video && <span className="tl-play"><Play size={12} /></span>}</span>
                  <span className="tl-fila-txt">
                    <span className="tl-fila-cab">
                      <b>{it.p.enMarcha ? 'Saliendo ahora' : horaPasada(it.p)}</b>
                      <Pildora c={it.p.tipo === 'redes' ? C.azul : it.p.tipo === 'prueba_ig' ? C.oro : C.verde}>{it.p.donde}</Pildora>
                      {it.p.reel.codigo && <small className="tl-mut">{it.p.reel.codigo}</small>}
                    </span>
                    <span className="tl-fila-titulo">{it.p.reel.titulo}</span>
                  </span>
                </button>
              </li>
            ) : (
              <li key={`h-${it.desde}`} className="tl-hueco">
                {[...it.porDonde.values()].map(h => <span key={h.donde}>{textoHuecos(h)}</span>)}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}

// ── En cola ───────────────────────────────────────────────────────────────

function EnCola({ d, onPlay }) {
  const colas = d.colas || []
  if (!colas.length) return <section className="tl-seccion"><Vacio>Este perfil no tiene colas de publicación.</Vacio></section>
  return (
    <section className="tl-seccion">
      {colas.map(c => (
        <div key={c.id} className="tl-bloque">
          <h3 className="tl-h3">
            {c.etiqueta} <span className="tl-pill">{c.total}</span>
            {c.parada && c.tipo !== 'preparacion' && <Pildora c={C.gris}>Parada</Pildora>}
          </h3>
          {c.parada && c.motivo && <p className="tl-mut tl-motivo">{c.motivo}</p>}
          {!c.reels.length ? <Vacio>Vacía: no hay ningún vídeo esperando.</Vacio> : (
            <>
              <Rejilla reels={c.reels} onPlay={onPlay} render={(r) => ({
                arriba: c.tipo !== 'preparacion' ? <small className="tl-orden">{c.reels.indexOf(r) === 0 ? 'Sale el siguiente' : `${c.reels.indexOf(r) + 1}.º en salir`}</small> : null,
                children: r.sinVideo ? <small className="tl-aviso-txt">Falta el vídeo junto a este texto</small> : null,
              })} />
              {c.total > c.reels.length && <p className="tl-mut">Y {c.total - c.reels.length} más.</p>}
            </>
          )}
        </div>
      ))}
      {d.archivados > 0 && <p className="tl-mut">En el archivo hay {n(d.archivados)} vídeos retirados (no se publican).</p>}
    </section>
  )
}

// ── Publicado ─────────────────────────────────────────────────────────────

function Publicado({ d, onPlay }) {
  const pub = d.publicados || []
  const total = d.publicadosTotal ?? pub.length
  if (!pub.length) return <section className="tl-seccion"><Vacio>En los últimos 7 días no se ha publicado nada de forma automática.</Vacio></section>
  return (
    <section className="tl-seccion">
      <p className="tl-mut tl-explica">
        Lo publicado en los últimos 7 días ({n(total)}), lo último primero.
        {total > pub.length ? ` Se enseñan los ${n(pub.length)} más recientes.` : ''}
      </p>
      <Rejilla reels={pub} onPlay={onPlay} render={(r) => ({
        arriba: (
          <span className="tl-pub-cab">
            <Pildora c={r.tipo === 'redes' ? C.azul : r.tipo === 'prueba' ? C.oro : C.verde}>{r.tipo === 'prueba' ? 'Instagram · prueba' : r.donde}</Pildora>
          </span>
        ),
        children: (
          <>
            <small className="tl-mut">{cuandoCorto(r.cuando)}{r.visitas != null ? ` · ${n(r.visitas)} visitas` : ''}</small>
            {r.enlaces?.length ? (
              <span className="tl-enlaces">
                {r.enlaces.map(e => <a key={e.url} href={e.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={12} /> {e.red}</a>)}
              </span>
            ) : null}
            {r.redes?.some(x => !x.ok) ? <small className="tl-aviso-txt">No salió en: {r.redes.filter(x => !x.ok).map(x => x.red).join(', ')}</small> : null}
          </>
        ),
      })} />
    </section>
  )
}

// ── Avisos ────────────────────────────────────────────────────────────────

function Avisos({ d, onPlay }) {
  const rev = d.porRevisar || []
  const alertas = d.alertas || []
  const sistema = d.avisos || []
  return (
    <section className="tl-seccion">
      {!rev.length && !alertas.length && !sistema.length && <Vacio>Todo en orden: no hay nada que mirar a mano.</Vacio>}
      {sistema.map((a, i) => <p key={i} className="rl-aviso">{a}</p>)}
      {rev.length > 0 && (
        <div className="tl-bloque">
          <h3 className="tl-h3">Hay que mirarlo a mano <span className="tl-pill rojo">{rev.length}</span></h3>
          <Rejilla reels={rev} onPlay={onPlay} render={(r) => ({
            arriba: <Pildora c={C.rojo}>{r.donde}</Pildora>,
            children: (
              <>
                <small className="tl-aviso-txt">{r.motivo}</small>
                {r.redes?.length ? <small className="tl-mut">{r.redes.map(x => `${x.red} ${x.ok ? '✓' : '✗'}`).join(' · ')}</small> : null}
              </>
            ),
          })} />
        </div>
      )}
      {alertas.length > 0 && (
        <div className="tl-bloque">
          <h3 className="tl-h3">Lo que ha fallado en las últimas 48 horas</h3>
          <ul className="tl-alertas">
            {alertas.map((a, i) => (
              <li key={i} style={{ '--c': a.nivel === 'fallo' ? C.rojo : C.ambar }}>
                <div className="tl-alerta-cab">
                  <Pildora c={a.nivel === 'fallo' ? C.rojo : C.ambar}>{a.nivel === 'fallo' ? 'No salió' : 'No se sabe si salió'}</Pildora>
                  <b>{a.donde}</b>
                  <small className="tl-mut">{cuandoCorto(a.cuando)}{a.veces > 1 ? ` · ${a.veces} veces desde ${cuandoCorto(a.desde)}` : ''}</small>
                </div>
                {a.motivo && <p>{a.motivo}</p>}
                <p className="tl-mut">{a.texto}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

// ── Visor del vídeo ───────────────────────────────────────────────────────

function Visor({ r, onClose, onGone, onCaducado }) {
  const [fallo, setFallo] = useState(null) // null · 'renovando' · 'no-esta' · 'red'
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', tecla)
    const antes = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', tecla); document.body.style.overflow = antes }
  }, [onClose])
  // <video> no dice por qué ha fallado: se pregunta al servidor. 401 = el enlace
  // ha caducado (se pide uno nuevo y se abre otra vez); 404 = el vídeo se ha movido.
  const alFallar = async () => {
    if (fallo || !r.video) return
    setFallo('renovando')
    let estado = 0
    try { estado = (await fetch(r.video, { method: 'HEAD', cache: 'no-store' })).status } catch { estado = 0 }
    if (estado === 401) {
      const ok = await onCaducado?.(r.id, r.video)
      if (!ok) setFallo('no-esta')
      return
    }
    if (estado === 404) { setFallo('no-esta'); onGone?.(); return }
    setFallo('red')
  }
  return (
    <div className="tl-visor" onClick={onClose} role="dialog" aria-modal="true" aria-label={r.titulo}>
      <div className="tl-visor-caja" onClick={e => e.stopPropagation()}>
        <button className="tl-visor-x" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        <div className="tl-visor-video">
          {fallo === 'renovando' && <p className="tl-vacio">Cargando el vídeo otra vez…</p>}
          {fallo === 'no-esta' && <p className="tl-vacio">Este vídeo ya no está aquí: lo más probable es que se acabe de publicar y se haya movido. La lista ya se ha actualizado.</p>}
          {fallo === 'red' && <p className="tl-vacio">No se ha podido cargar el vídeo. Comprueba la conexión y vuelve a abrirlo.</p>}
          {!fallo && <video src={r.video} controls autoPlay playsInline preload="metadata" onError={alFallar} />}
        </div>
        <div className="tl-visor-info">
          {r.codigo && <small className="tl-mut">{r.codigo}</small>}
          <h3>{r.titulo}</h3>
          {r.enlaces?.length ? (
            <span className="tl-enlaces">{r.enlaces.map(e => <a key={e.url} href={e.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={12} /> Ver en {e.red}</a>)}</span>
          ) : null}
          {r.visitas != null && <small className="tl-mut"><Eye size={12} /> {n(r.visitas)} visitas</small>}
          {r.caption && <p className="tl-visor-texto">{r.caption}</p>}
        </div>
      </div>
    </div>
  )
}
