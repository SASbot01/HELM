// HELM — Agentes · el ejército: las 15 unidades de agentes de la casa, por
// batallón, con lo que hace cada una, cuándo, dónde corre, dónde se ve su
// trabajo en HELM y cómo va ahora (el Latido, cada 10 minutos).
//
// Solo lo ve la plataforma: es la infraestructura de Silvestre AI, no de cada
// agencia. Arriba, una frase y pocas cifras; debajo, las fichas.
import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, Cpu, Clock } from 'lucide-react'
import { ejercitoApi } from '../lib'
import { BATALLONES, UNIDADES, RESERVA, ESTADOS } from '../agentes/ejercito'
import './ejercito.css'

const hace = (iso) => {
  if (!iso) return ''
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  if (min < 1) return 'ahora mismo'
  if (min < 60) return `hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `hace ${h} h`
  return `hace ${Math.round(h / 24)} d`
}

export default function Ejercito({ onNavigate }) {
  const [vivo, setVivo] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let sigue = true
    const carga = () => ejercitoApi.estado()
      .then(r => { if (sigue) { setVivo(r); setError(null) } })
      .catch(e => { if (sigue) setError(e.message) })
    carga()
    const t = setInterval(carga, 60_000)
    return () => { sigue = false; clearInterval(t) }
  }, [])

  const porUnidad = useMemo(() => new Map((vivo?.unidades || []).map(u => [u.unidad, u])), [vivo])
  const cuenta = useMemo(() => {
    const c = { bien: 0, trabajando: 0, aviso: 0, falla: 0, sin_senal: 0 }
    for (const u of UNIDADES) {
      const e = porUnidad.get(u.id)?.estado
      c[e && c[e] != null ? e : 'sin_senal']++
    }
    return c
  }, [porUnidad])
  const enRojo = cuenta.aviso + cuenta.falla

  return (
    <section className="ej">
      <header className="ej-cab">
        <div>
          <span className="t-lbl">Tu ejército de agentes</span>
          <h2>
            {vivo == null && !error ? 'Mirando cómo van…'
              : !(vivo?.unidades?.length) ? `${UNIDADES.length} unidades · sin estado en vivo ahora mismo`
                : enRojo ? `${UNIDADES.length - enRojo} de ${UNIDADES.length} unidades van bien; ${enRojo} piden que las mires`
                  : cuenta.sin_senal ? `${UNIDADES.length - cuenta.sin_senal} unidades van bien; ${cuenta.sin_senal} sin señal`
                    : `Las ${UNIDADES.length} unidades van bien`}
          </h2>
          <p>{vivo?.mirado ? `El Latido las miró ${hace(vivo.mirado)}.` : error ? `Sin estado en vivo: ${error}` : 'Cada unidad junta a los agentes que hacen el mismo trabajo.'}</p>
        </div>
        <div className="ej-cifras">
          <div><b className="t-num up">{cuenta.bien + cuenta.trabajando}</b><span>van bien</span></div>
          <div><b className="t-num oro">{cuenta.trabajando}</b><span>trabajando ahora</span></div>
          <div><b className={'t-num ' + (enRojo ? 'down' : '')}>{enRojo}</b><span>en rojo</span></div>
          <div><b className="t-num">{BATALLONES.length}</b><span>batallones</span></div>
        </div>
      </header>

      <div className="ej-batallones">
        {BATALLONES.map(b => (
          <div key={b.id} className={'ej-bat ' + b.id}>
            <div className="ej-bat-cab">
              <b>{b.nombre}</b>
              <small>{b.txt}</small>
            </div>
            <div className="ej-unidades">
              {UNIDADES.filter(u => u.b === b.id).map(u => {
                const v = porUnidad.get(u.id)
                const est = ESTADOS[v?.estado] || ESTADOS.sin_senal
                return (
                  <article key={u.id} className={'ej-u ' + est.tono}>
                    <div className="ej-u-cab">
                      <span className="ej-u-id t-num">{u.id}</span>
                      <b>{u.nombre}</b>
                      <span className={'ej-estado ' + est.tono}><i />{est.label}</span>
                    </div>
                    <p className="ej-u-mision">{u.mision}</p>
                    {v?.texto && <p className="ej-u-ahora">{v.texto}{v.ultima ? ` · ${hace(v.ultima)}` : ''}</p>}
                    <div className="ej-u-meta">
                      <span><Clock size={11} />{u.cuando}</span>
                      <span><Cpu size={11} />{u.donde}</span>
                    </div>
                    <div className="ej-u-agentes">
                      {u.agentes.map(a => <span key={a}>{a}</span>)}
                    </div>
                    {u.ir && onNavigate && (
                      <button type="button" className="ej-u-ir" onClick={() => onNavigate(u.ir.seccion)}>
                        Se ve en {u.ir.label}<ArrowUpRight size={12} />
                      </button>
                    )}
                  </article>
                )
              })}
            </div>
          </div>
        ))}
      </div>

      {RESERVA.length > 0 && (
        <p className="ej-reserva">
          <b>En reserva:</b> {RESERVA.map(r => `${r.nombre} — ${r.txt}`).join(' ')}
        </p>
      )}
    </section>
  )
}
