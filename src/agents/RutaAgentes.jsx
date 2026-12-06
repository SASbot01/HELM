// /helm-agentsroute — el mapa de lo que corre solo en HELM, con su pulso.
//
// Es de la casa: el servidor (api/agentes-ruta.js) solo contesta a quien
// administra la agencia de la plataforma, y a los demás les dice 404. Aquí no
// hay nada que esconder a propósito: ni el mapa, ni los nombres, ni lo que hay
// que hacer viven en este fichero; llegan con la respuesta. La página solo
// sabe pintarlos.
//
// De arriba abajo, de lo que más importa a lo que menos: cómo está, qué hay
// que hacer, por dónde pasa un trabajo, qué está pasando ahora y, al final,
// el mapa entero agente por agente.
import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { tras401 } from '../helm/sesion'
import './rutaagentes.css'

const CADA_MS = 30_000

const ESTADOS = {
  ok: 'Va bien',
  aviso: 'Con fallos',
  error: 'Roto',
  pausa: 'En pausa',
  'sin-datos': 'Sin actividad',
}
const CAUSAS = {
  'claude-clave': 'La clave de Anthropic no vale',
  'claude-saldo': 'La cuenta de Anthropic no tiene saldo',
  'ig-permiso': 'Instagram sin permiso',
  tope: 'Se quedó colgado',
}

async function pideRuta() {
  const token = localStorage.getItem('bw_admin_jwt')
  const r = await fetch('/api/agentes-ruta', { headers: token ? { Authorization: `Bearer ${token}` } : {} })
  if (r.status === 401 && await tras401(token)) return { fuera: true }
  // 403 y 404 son lo mismo para quien mira: esta página no es suya.
  if (r.status === 403 || r.status === 404) return { fuera: true }
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(data?.error || `Error ${r.status}`)
  return data
}

function hace(fecha, ahora = Date.now()) {
  if (!fecha) return null
  const min = Math.max(0, Math.round((ahora - new Date(fecha).getTime()) / 60_000))
  if (min < 1) return 'ahora'
  if (min < 60) return `hace ${min} min`
  if (min < 48 * 60) return `hace ${Math.round(min / 60)} h`
  return `hace ${Math.round(min / 1440)} días`
}

function dura(s) {
  if (s == null) return null
  if (s < 60) return `${s} s`
  if (s < 3600) return `${Math.round(s / 60)} min`
  return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`
}

const veces = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`

const Punto = ({ estado }) => <span className={`ra-punto ${estado}`} role="img" aria-label={ESTADOS[estado] || estado} />

// ── Cómo está y qué hay que hacer ───────────────────────────────────────────

function Veredicto({ veredicto, resumen, generado, dias }) {
  const partes = Object.entries(ESTADOS).filter(([k]) => resumen?.[k])
  return (
    <section className={`ra-veredicto ${veredicto.estado}`} aria-label="Cómo está">
      <div>
        <h2>{veredicto.titulo}</h2>
        <p>{veredicto.detalle}</p>
      </div>
      <ul aria-label="Agentes por estado">
        {partes.map(([k, v]) => <li key={k}><Punto estado={k} /><b>{resumen[k]}</b> {v.toLowerCase()}</li>)}
        <li className="ra-fecha">Últimos {dias} días · actualizado {hace(generado)}</li>
      </ul>
    </section>
  )
}

const NIVELES = { error: 'Parado', aviso: 'Conviene', info: 'Para saberlo' }

function QueHacer({ cosas }) {
  if (!cosas?.length) return null
  return (
    <section className="ra-bloque" aria-labelledby="ra-quehacer">
      <h2 id="ra-quehacer">Qué hay que hacer</h2>
      <ol className="ra-quehacer">
        {cosas.map(c => (
          <li key={c.titulo} className={c.nivel}>
            <span className="ra-nivel">{NIVELES[c.nivel]}</span>
            <div>
              <strong>{c.titulo}</strong>
              <p>{c.detalle}</p>
            </div>
            <span className="ra-quien">{c.quien === 'Nadie' ? 'Nada que hacer' : c.quien}{c.desde ? <i>{hace(c.desde)}</i> : null}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

// ── Por dónde pasa un trabajo ───────────────────────────────────────────────

function Recorrido({ tronco, carriles, cola, worker, cifras }) {
  const de = (id) => tronco.find(t => t.id === id) || {}
  const estadoWorker = !worker ? 'sin-datos' : !worker.vivo ? 'error' : worker.claude?.cortado ? 'aviso' : 'ok'
  const claude = !worker ? null
    : worker.claude?.cortado ? `Claude cortado: ${(CAUSAS[worker.claude.causa] || 'no contesta').toLowerCase()}`
      : worker.claude?.respiroHasta ? 'Claude va lento: respiro de unos minutos'
        : worker.hayClave ? 'Claude contesta' : 'Sin clave de Claude'
  return (
    <section className="ra-bloque" aria-labelledby="ra-recorrido">
      <h2 id="ra-recorrido">Por dónde pasa un trabajo</h2>
      <ol className="ra-recorrido">
        <li className="ra-paso">
          <strong>{de('entradas').nombre}</strong>
          <p>{de('entradas').que}</p>
        </li>
        <li className="ra-paso ra-cola">
          <strong>{de('cola').nombre}</strong>
          <p>{de('cola').que}</p>
          <ol className="ra-carriles">
            {(carriles || []).map((c, i) => (
              <li key={c.id} className={c.esperando ? 'con-cola' : ''}>
                <span className="ra-orden" aria-hidden="true">{i + 1}</span>
                <div>
                  <b>{c.nombre}</b>
                  <p>{c.que}</p>
                  <p className="ra-tipos">{c.tipos.join(' · ')}</p>
                </div>
                <span className="ra-espera">
                  <b>{c.esperando}</b> esperando
                  {c.despues ? <i>{c.despues} para luego</i> : null}
                </span>
              </li>
            ))}
          </ol>
          {cola ? <p className="ra-cifras">{cola.corriendo} en marcha · {cola.programados} con fecha · {veces(cola.aplazados, 'aplazado', 'aplazados')}</p> : null}
        </li>
        <li className={`ra-paso ${estadoWorker}`}>
          <strong><Punto estado={estadoWorker} />{de('worker').nombre}</strong>
          <p>{de('worker').que}</p>
          {worker ? (
            <ul className="ra-hechos">
              <li>{worker.vivo ? `Vivo, arrancó ${hace(worker.arrancado)}` : `Sin señal desde ${hace(worker.visto)}`}</li>
              <li>{worker.trabajo ? `Con «${worker.trabajo.nombre}»${worker.trabajo.perfil ? ` de ${worker.trabajo.perfil}` : ''}, empezó ${hace(worker.trabajo.desde)}` : 'Sin trabajo ahora mismo'}</li>
              <li>{claude}</li>
              {worker.apify === false ? <li>Sin Apify: los reels de Instagram que pidan sesión esperan</li> : null}
            </ul>
          ) : <p className="ra-cifras">Aún no deja su estado</p>}
        </li>
        <li className="ra-paso">
          <strong>{de('salidas').nombre}</strong>
          <p>{de('salidas').que}</p>
          {cifras ? <p className="ra-cifras">{cifras.trabajos.ok} trabajos bien · {cifras.trabajos.err} mal</p> : null}
        </li>
      </ol>
    </section>
  )
}

// ── Qué está pasando ────────────────────────────────────────────────────────

function Actividad({ actividad }) {
  return (
    <section className="ra-caja" aria-labelledby="ra-actividad">
      <h3 id="ra-actividad">Lo último que ha corrido</h3>
      {actividad?.length ? (
        <ul className="ra-actividad">
          {actividad.map((a, i) => (
            <li key={`${a.en}-${i}`} title={a.error || ''}>
              <Punto estado={a.estado === 'hecho' ? 'ok' : 'error'} />
              <span className="ra-act-que"><b>{a.nombre}</b>{a.perfil ? <i> · {a.perfil}</i> : null}</span>
              <span className="ra-act-dura">{dura(a.duraS)}</span>
              <time dateTime={a.en}>{hace(a.en)}</time>
            </li>
          ))}
        </ul>
      ) : <p className="ra-vacio">Nada en estos días.</p>}
    </section>
  )
}

function Perfiles({ perfiles, corpus }) {
  return (
    <div className="ra-lado">
      <section className="ra-caja" aria-labelledby="ra-perfiles">
        <h3 id="ra-perfiles">Perfiles con equipo</h3>
        {perfiles?.length ? (
          <div className="ra-tabla">
            <table>
              <thead>
                <tr><th scope="col">Perfil</th><th scope="col">Último director bien</th><th scope="col">Por responder</th><th scope="col">Caducadas</th><th scope="col">Respondidas</th></tr>
              </thead>
              <tbody>
                {perfiles.map(p => (
                  <tr key={p.nombre}>
                    <th scope="row">{p.nombre}{p.instagram ? <i className="ra-marca">Instagram sin permiso</i> : null}</th>
                    <td className={p.directorOk ? '' : 'nunca'}>{hace(p.directorOk) || 'Nunca'}</td>
                    <td>{p.pendientes}</td>
                    <td>{p.caducadas}</td>
                    <td>{p.respondidas}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="ra-vacio">Ningún perfil tiene el equipo encendido.</p>}
      </section>
      {corpus ? (
        <section className="ra-caja" aria-labelledby="ra-corpus">
          <h3 id="ra-corpus">El corpus de reels</h3>
          <p className="ra-tres"><span><b>{corpus.etiquetados}</b> etiquetados</span><span><b>{corpus.enCamino}</b> en camino</span><span className={corpus.error ? 'mal' : ''}><b>{corpus.error}</b> en error</span></p>
          {corpus.causas?.length ? (
            <ul className="ra-causas">
              {corpus.causas.map(c => <li key={c.id}><b>{c.n}</b><span>{c.nombre}. <i>{c.arreglo}</i></span></li>)}
            </ul>
          ) : null}
        </section>
      ) : null}
    </div>
  )
}

// ── El mapa ─────────────────────────────────────────────────────────────────

// Una barra por día, del más viejo a hoy: lo que fue bien abajo y lo que fue mal encima.
function Barras({ serie, propuestas }) {
  if (!serie) return <span className="ra-barras vacio" />
  const tope = Math.max(1, ...serie.map(([a, b]) => a + b))
  const ALTO = 24, ANCHO = 5, HUECO = 2
  const bien = serie.reduce((t, [a]) => t + a, 0), mal = serie.reduce((t, [, b]) => t + b, 0)
  const texto = propuestas
    ? `${bien + mal} propuestas en ${serie.length} días, ${mal} caducadas sin respuesta`
    : `${bien} bien y ${mal} mal en ${serie.length} días`
  return (
    <svg className={`ra-barras${propuestas ? ' propuestas' : ''}`} width={serie.length * (ANCHO + HUECO) - HUECO} height={ALTO} role="img" aria-label={texto}>
      <title>{texto}</title>
      {serie.map(([a, b], i) => {
        const x = i * (ANCHO + HUECO)
        if (!(a + b)) return <rect key={i} className="nada" x={x} y={ALTO - 1} width={ANCHO} height={1} />
        const alto = Math.max(3, Math.round(((a + b) / tope) * ALTO))
        // Lo que fue mal se ve siempre, aunque sea uno entre cien.
        const mal = !b ? 0 : !a ? alto : Math.min(alto - 1, Math.max(2, Math.round((b / (a + b)) * alto)))
        return (
          <g key={i}>
            {a ? <rect className="bien" x={x} y={ALTO - alto + mal} width={ANCHO} height={alto - mal} /> : null}
            {b ? <rect className="mal" x={x} y={ALTO - alto} width={ANCHO} height={mal} /> : null}
          </g>
        )
      })}
    </svg>
  )
}

function Fila({ nodo }) {
  const s = nodo.salud || { estado: 'sin-datos' }
  const propuestas = s.total != null
  const cifras = []
  if (s.ok != null && s.ok + s.err) cifras.push(`${s.ok} bien`, `${s.err} mal`)
  if (propuestas) cifras.push(...(s.total ? [`${s.pendientes} por responder`, `${s.caducadas} caducadas`, `${s.respondidas} respondidas`] : ['Sin propuestas estos días']))
  const detalle = [nodo.tardaS != null ? `tarda ${dura(nodo.tardaS)}` : null, nodo.topeMin ? `tope ${nodo.topeMin} min` : null, nodo.enCola ? `${nodo.enCola} en cola` : null].filter(Boolean)
  // En pausa no se repite el porqué en cada fila: está dicho arriba, una vez.
  const fallo = s.estado !== 'ok' && s.estado !== 'pausa' && (s.causa || s.error)
    ? `${CAUSAS[s.causa] || s.error}${s.ultimoError ? ` (${hace(s.ultimoError)})` : ''}` : null
  const estado = s.sinMedir ? 'Sin medir' : propuestas && s.estado === 'aviso' ? 'Nadie responde' : ESTADOS[s.estado]
  return (
    <li className={`ra-fila ${s.estado}${nodo.manda ? ' manda' : ''}`}>
      <div className="ra-f-quien">
        <strong><Punto estado={s.estado} />{nodo.nombre}{nodo.manda ? <i>reparte</i> : null}</strong>
        <p>{nodo.que}</p>
      </div>
      <div className="ra-f-como">
        <span>{nodo.motor}</span>
        <span>{nodo.cuando}</span>
      </div>
      <Barras serie={nodo.serie} propuestas={propuestas} />
      <div className="ra-f-cifras">
        {cifras.length ? <span>{cifras.join(' · ')}</span> : null}
        {detalle.length ? <span>{detalle.join(' · ')}</span> : null}
        {fallo ? <span className="ra-fallo" title={s.error || ''}>{fallo}</span> : null}
      </div>
      <div className="ra-f-estado">
        <b>{estado}</b>
        {s.ultimoOk ? <span>bien {hace(s.ultimoOk)}</span> : null}
      </div>
    </li>
  )
}

function Capa({ capa }) {
  const g = capa.grupo
  // El que reparte va el primero; el resto, en el orden del mapa.
  const nodos = [...capa.nodos.filter(n => n.manda), ...capa.nodos.filter(n => !n.manda)]
  return (
    <section className="ra-capa" aria-labelledby={`ra-${capa.id}`}>
      <header>
        <h3 id={`ra-${capa.id}`}>{capa.titulo}</h3>
        {g ? (
          <span className="ra-grupo">
            <Punto estado={g.estado} /> la pasada: {ESTADOS[g.estado].toLowerCase()}{g.ultimoOk ? `, bien ${hace(g.ultimoOk)}` : ''}
            {g.tardaS != null ? ` · tarda ${dura(g.tardaS)}` : ''}
            <Barras serie={g.serie} />
          </span>
        ) : null}
      </header>
      <p className="ra-nota">{capa.nota}</p>
      <ul className={`ra-filas${capa.cadena ? ' cadena' : ''}`}>
        {nodos.map(n => <Fila key={n.id} nodo={n} />)}
      </ul>
    </section>
  )
}

export default function RutaAgentes() {
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [fuera, setFuera] = useState(false)

  useEffect(() => {
    let vivo = true
    const carga = () => pideRuta()
      .then(d => { if (!vivo) return; if (d.fuera) setFuera(true); else { setDatos(d); setError('') } })
      .catch(e => { if (vivo) setError(e.message) })
    carga()
    const t = setInterval(carga, CADA_MS)
    return () => { vivo = false; clearInterval(t) }
  }, [])

  if (!localStorage.getItem('bw_admin_jwt')) return <Navigate to="/login" replace />
  if (fuera) return <Navigate to="/admin" replace />

  return (
    <main className="ra">
      <header className="ra-top">
        <div>
          <h1>La ruta de los agentes</h1>
          <p>Todo lo que corre solo en HELM: cómo está, qué hay que hacer y por dónde pasa cada trabajo.</p>
        </div>
        <a className="ra-volver" href="/admin">Volver a HELM</a>
      </header>

      {error ? <p className="ra-error" role="alert">{error}</p> : null}
      {!datos && !error ? <p className="ra-cargando">Cargando…</p> : null}

      {datos ? (
        <>
          {datos.veredicto
            ? <Veredicto veredicto={datos.veredicto} resumen={datos.resumen} generado={datos.generado} dias={datos.dias} />
            // La API de antes del cambio no trae veredicto: se pinta lo que hay.
            : <p className="ra-error" role="status">La API sigue con la versión anterior: falta reiniciar helm-api para ver el resumen.</p>}
          <QueHacer cosas={datos.quehacer} />
          <Recorrido tronco={datos.tronco} carriles={datos.carriles} cola={datos.cola} worker={datos.worker} cifras={datos.cifras} />
          <div className="ra-ahora">
            <Actividad actividad={datos.actividad} />
            <Perfiles perfiles={datos.perfiles} corpus={datos.corpus} />
          </div>
          <section className="ra-bloque" aria-labelledby="ra-mapa">
            <h2 id="ra-mapa">El mapa, agente por agente</h2>
            <ul className="ra-leyenda" aria-label="Leyenda">
              {Object.entries(ESTADOS).map(([k, v]) => <li key={k}><span className={`ra-punto ${k}`} aria-hidden="true" /> {v}</li>)}
              <li className="ra-ley-barras"><Barras serie={[[2, 0], [3, 1], [1, 2]]} /> una barra por día: lo que fue bien y, encima, lo que fue mal</li>
            </ul>
            {datos.capas.map(c => <Capa key={c.id} capa={c} />)}
          </section>
        </>
      ) : null}
    </main>
  )
}
