// HELM — Ads: las dos pestañas. «Métricas de ads» (Meta Ads de los últimos 7
// días, si la cuenta está conectada, y el test de 5 días por UTM de siempre) y
// «Estudio de Ads Library» (pegas el enlace de un anuncio, HELM lo carga y lo
// estudia para el cliente abierto). Backend: api/meta-ads.js, api/ads.js y
// api/ads-library.js.
import { useCallback, useEffect, useState } from 'react'
import { Search, Trash2, ExternalLink } from 'lucide-react'
import { adsLibraryApi, metaAdsApi } from '../lib'
import { Tabs, Textarea } from '../ui'
import './reels.css'

const eur = (v) => (v == null ? '—' : Number(v).toLocaleString('es-ES', { maximumFractionDigits: 2 }) + ' €')
const num = (v) => (v == null ? '—' : Number(v).toLocaleString('es-ES', { maximumFractionDigits: 2 }))

export function AdsConPestanas({ clientId, client, TestsUtm }) {
  const [tab, setTab] = useState('metricas')
  return (
    <div className="ads">
      <Tabs tabs={[{ key: 'metricas', label: 'Métricas de ads' }, { key: 'estudio', label: 'Estudio de Ads Library' }]} value={tab} onChange={setTab} />
      <div style={{ marginTop: 16 }}>
        {tab === 'metricas'
          ? <><MetaParte clientId={clientId} /><TestsUtm clientId={clientId} client={client} /></>
          : <EstudioAdsLibrary clientId={clientId} client={client} />}
      </div>
    </div>
  )
}

// ── Métricas de Meta Ads (lo que sincroniza el Media buyer) ────────────────

function MetaParte({ clientId }) {
  const [partes, setPartes] = useState(null)
  useEffect(() => {
    metaAdsApi.parte(clientId).then(r => setPartes(r.partes || [])).catch(() => setPartes([]))
  }, [clientId])
  if (!partes?.length) return null
  return (
    <section className="ads-meta">
      {partes.map(p => (
        <div key={p.cuenta} className="ads-meta-cuenta">
          <h3>{p.nombre || p.cuenta} <small>últimos 7 días · actualizado {p.actualizado ? new Date(p.actualizado).toLocaleString('es-ES') : '—'}</small></h3>
          {!p.anuncios.length ? <p className="ads-vacio">Sin datos de anuncios en estos días.</p> : (
            <div className="rl-tabla-env">
              <table className="rl-tabla">
                <thead><tr><th>Anuncio</th><th>Gasto</th><th>Impresiones</th><th>Clics</th><th>CTR</th><th>Leads (Meta)</th><th>Leads CRM</th><th>Ventas CRM</th><th>Coste/lead</th><th>Ayer</th></tr></thead>
                <tbody>
                  {p.anuncios.map(a => {
                    const s = a.siete_dias || {}
                    const leads = Math.max(s.leads_crm || 0, s.leads_meta || 0)
                    return (
                      <tr key={a.ad_id}>
                        <td>{a.nombre || a.ad_id}</td>
                        <td>{eur(s.gasto)}</td>
                        <td>{num(s.impresiones)}</td>
                        <td>{num(s.clics_enlace)}</td>
                        <td>{s.impresiones ? `${num((100 * (s.clics_enlace || 0)) / s.impresiones)} %` : '—'}</td>
                        <td>{num(s.leads_meta)}</td>
                        <td>{num(s.leads_crm)}</td>
                        <td>{num(s.ventas_crm)}</td>
                        <td>{leads ? eur(s.gasto / leads) : '—'}</td>
                        <td>{eur(a.ayer?.gasto)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
    </section>
  )
}

// ── Estudio de Ads Library ─────────────────────────────────────────────────

function EstudioAdsLibrary({ clientId, client }) {
  const [estudios, setEstudios] = useState(null)
  const [manda, setManda] = useState(false)
  const [url, setUrl] = useState('')
  const [texto, setTexto] = useState('')
  const [conTexto, setConTexto] = useState(false)
  const [error, setError] = useState('')
  const [abierto, setAbierto] = useState(null)

  const cargar = useCallback(() => {
    adsLibraryApi.lista(clientId).then(r => { setEstudios(r.estudios); setManda(r.manda) }).catch(e => setError(e.message))
  }, [clientId])
  useEffect(() => { cargar() }, [cargar])
  useEffect(() => {
    if (!estudios?.some(e => e.estado === 'cargando' || e.estado === 'estudiando')) return undefined
    const t = setInterval(cargar, 5000)
    return () => clearInterval(t)
  }, [estudios, cargar])

  async function estudiar(e) {
    e.preventDefault()
    setError('')
    try {
      const r = await adsLibraryApi.estudiar(clientId, { url: url.trim(), texto: conTexto ? texto : '' })
      setUrl(''); setTexto(''); setAbierto(r.id); cargar()
    } catch (err) { setError(err.message) }
  }

  return (
    <>
      {manda && (
        <form className="ads-lib-form" onSubmit={estudiar}>
          <p className="ads-sub">Pega el enlace de un anuncio de la Biblioteca de anuncios de Meta (con <code>?id=…</code>). HELM lo carga y lo estudia para <b>{client?.name || 'este cliente'}</b>; el estudio se queda guardado aquí.</p>
          <div className="ads-lib-fila">
            <input className="helm-input" type="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://www.facebook.com/ads/library/?id=…" />
            <button className="helm-btn primary" disabled={!url.trim() && !(conTexto && texto.trim())}><Search size={15} /> Estudiar</button>
          </div>
          <label className="rl-check"><input type="checkbox" checked={conTexto} onChange={e => setConTexto(e.target.checked)} /> No carga: pego el texto del anuncio a mano</label>
          {conTexto && <Textarea rows={5} value={texto} onChange={e => setTexto(e.target.value)} placeholder="El texto del anuncio, el titular y la llamada a la acción" />}
          {error && <p className="ads-error">{error}</p>}
        </form>
      )}
      {estudios === null ? <p className="ads-vacio">Cargando…</p> : !estudios.length ? <p className="ads-vacio">Aún no hay estudios para este cliente.</p> : (
        <div className="ads-lib-lista">
          {estudios.map(s => (
            <article key={s.id} className="ads-lib-item">
              <header onClick={() => setAbierto(abierto === s.id ? null : s.id)}>
                <div>
                  <b>{s.anuncio?.anunciante || (s.url === 'manual' ? 'Anuncio pegado a mano' : `Anuncio ${s.ad_archive_id || ''}`)}</b>
                  <small>
                    {new Date(s.created_at).toLocaleDateString('es-ES')}
                    {s.anuncio?.diasActivo ? ` · ${s.anuncio.diasActivo} días activo` : ''}
                    {s.anuncio?.formato ? ` · ${s.anuncio.formato}` : ''}
                    {s.estudio?.puntuacion ? ` · ${s.estudio.puntuacion}/10` : ''}
                  </small>
                </div>
                <span className={'ads-lib-estado ' + s.estado}>{{ cargando: 'Cargando anuncio…', estudiando: 'Estudiando…', listo: 'Listo', error: 'Error' }[s.estado]}</span>
              </header>
              {s.error && <p className="ads-error">{s.error}</p>}
              {abierto === s.id && s.estado === 'listo' && <Estudio s={s} />}
              {abierto === s.id && (
                <footer>
                  {s.url !== 'manual' && <a className="rl-ico" href={s.url} target="_blank" rel="noreferrer" title="Abrir en la Biblioteca"><ExternalLink size={14} /></a>}
                  {manda && <button className="rl-ico" title="Borrar" onClick={() => adsLibraryApi.borrar(clientId, s.id).then(cargar)}><Trash2 size={14} /></button>}
                </footer>
              )}
            </article>
          ))}
        </div>
      )}
    </>
  )
}

function Lista({ titulo, items }) {
  if (!items?.length) return null
  return <div><h4>{titulo}</h4><ul>{items.map((t, i) => <li key={i}>{typeof t === 'string' ? t : JSON.stringify(t)}</li>)}</ul></div>
}

function Estudio({ s }) {
  const e = s.estudio || {}
  const a = s.anuncio || {}
  return (
    <div className="ads-lib-estudio">
      {(a.imagenes?.[0] || a.videos?.[0]?.portada) && <img src={a.videos?.[0]?.portada || a.imagenes[0]} alt="" loading="lazy" referrerPolicy="no-referrer" />}
      <div>
        <p className="ads-lib-resumen">{e.resumen}</p>
        <dl>
          {[['Gancho', e.gancho], ['Ángulo', e.angulo], ['Oferta', e.oferta], ['Formato', e.formato], ['Público', e.publico], ['CTA', e.cta]]
            .filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
        <Lista titulo="Por qué funciona" items={e.por_que_funciona} />
        <Lista titulo="Señales" items={e.senales} />
        <Lista titulo="Qué copiar" items={e.que_copiar} />
        <Lista titulo="Qué evitar" items={e.que_evitar} />
        {e.ideas_para_el_cliente?.length > 0 && (
          <div><h4>Ideas para el cliente</h4>
            {e.ideas_para_el_cliente.map((idea, i) => (
              <div key={i} className="ads-lib-idea"><b>{idea.titulo}</b><p><i>{idea.gancho}</i></p><p>{idea.guion_breve}</p></div>
            ))}
          </div>
        )}
        {a.textos?.length > 0 && <details><summary>Texto del anuncio</summary>{a.textos.map((t, i) => <p key={i}>{t}</p>)}</details>}
      </div>
    </div>
  )
}
