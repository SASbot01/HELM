// HELM — Administración comercial.
//
// El Ranking de Equipo, al detalle: qué ha hecho cada comercial en el CRM, día
// a día y movimiento a movimiento. Solo para quien manda en el perfil (lo
// gatea HelmApp con SOLO_ADMIN y lo vuelve a exigir api/comercial.js).
//
// Los datos vienen en bruto del endpoint para el rango de fechas; los filtros
// (comercial, pipeline, tipo de actividad, etapa, día) se aplican aquí con las
// funciones de ../comercial/metricas.js, sin volver a pedir nada.
import { useEffect, useMemo, useState } from 'react'
import { RefreshCw, ArrowUpDown } from 'lucide-react'
import { comercialApi, fmtDate, money } from '../lib'
import { Panel, Empty, Kpi, Select, Input, Tabs, FormNote } from '../ui'
import { roleLabel } from '../equipo/roles'
import {
  FASES, PERDIDO, TIPOS_ACTIVIDAD, tipoLabel, SIN, comerciales, nombreContactado, conNombreContactado,
  porComercial, porDia, calorEquipo, detalle, embudoActual,
} from '../comercial/metricas'

const hoyMadrid = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date())
const menosDias = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10)
}
const RANGOS = [
  { key: 'hoy', label: 'Hoy', calc: (h) => [h, h] },
  { key: '7', label: '7 días', calc: (h) => [menosDias(h, 6), h] },
  { key: '30', label: '30 días', calc: (h) => [menosDias(h, 29), h] },
  { key: 'mes', label: 'Este mes', calc: (h) => [h.slice(0, 8) + '01', h] },
  { key: '90', label: '90 días', calc: (h) => [menosDias(h, 89), h] },
]

const num = (n) => (n == null ? '—' : Number(n).toLocaleString('es-ES'))
const pct = (n) => (n == null ? '—' : `${n.toLocaleString('es-ES')}%`)
const hora = (ts) => {
  if (!ts) return ''
  return new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' })
}
const diaSemana = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-ES', { weekday: 'short', timeZone: 'UTC' })
const etiquetaFase = (k) => FASES.find(f => f.key === k)?.label || (k === 'perdido' ? PERDIDO.label : k)

// Columnas de la tabla por comercial. `fmt` decide cómo se pinta.
const COLUMNAS = [
  { key: 'leads', label: 'Leads nuevos', hint: 'Leads que le entraron al pipeline en el rango' },
  { key: 'contactos', label: 'Contactos', hint: 'Contactos distintos trabajados (movidos de etapa o con actividad)' },
  { key: 'contactosDia', label: 'Contactos/día', hint: 'Contactos trabajados ÷ días laborables del rango' },
  { key: 'llamadas', label: 'Llamadas', hint: 'Llamadas registradas en el CRM + las del parte del Diario' },
  { key: 'notas', label: 'Notas' },
  { key: 'primerContacto', label: 'Primer contacto' },
  { key: 'contactados', label: 'Contactados' },
  { key: 'interesados', label: 'Interesados' },
  { key: 'demosAgendadas', label: 'Demos agendadas' },
  { key: 'demosHechas', label: 'Demos hechas' },
  { key: 'ventas', label: 'Ventas' },
  { key: 'facturado', label: 'Facturado', fmt: (v) => (v ? money(v) : '—') },
  { key: 'perdidos', label: 'Perdidos' },
  { key: 'convVenta', label: 'Contacto→venta', fmt: pct, get: (r) => r.conv.contactoVenta },
  { key: 'diasActivos', label: 'Días activos' },
  { key: 'ultimo', label: 'Último movimiento', fmt: (v) => (v ? `${fmtDate(v)} ${hora(v)}` : '—') },
]

export default function AdminComercial({ clientId }) {
  const [rango, setRango] = useState('30')
  const [desde, setDesde] = useState(() => menosDias(hoyMadrid(), 29))
  const [hasta, setHasta] = useState(() => hoyMadrid())
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [recarga, setRecarga] = useState(0)
  const [cargadoClave, setCargadoClave] = useState(null)
  const [filtrosElegidos, setFiltros] = useState({ persona: '', pipeline: '', tipo: '', fase: '', dia: '' })
  // Si el día elegido queda fuera del rango (al cambiar las fechas), no cuenta.
  const filtros = useMemo(() => (
    filtrosElegidos.dia && (filtrosElegidos.dia < desde || filtrosElegidos.dia > hasta)
      ? { ...filtrosElegidos, dia: '' } : filtrosElegidos
  ), [filtrosElegidos, desde, hasta])
  const [vista, setVista] = useState('equipo')
  const [orden, setOrden] = useState({ key: 'contactos', desc: true })
  const [verMas, setVerMas] = useState(200)

  const set = (k, v) => { setFiltros(f => ({ ...f, [k]: v })); setVerMas(200) }

  function elegirRango(key) {
    setRango(key)
    const r = RANGOS.find(x => x.key === key)
    if (r) { const [d, h] = r.calc(hoyMadrid()); setDesde(d); setHasta(h) }
  }

  // Se pide al endpoint cada vez que cambia el perfil o el rango (o al pulsar
  // «volver a cargar»); los filtros no vuelven a pedir nada.
  const clave = `${clientId}|${desde}|${hasta}|${recarga}`
  const cargando = cargadoClave !== clave
  const cargar = () => setRecarga(n => n + 1)
  useEffect(() => {
    let vivo = true
    comercialApi.actividad(clientId, { desde, hasta })
      .then(d => { if (vivo) { setDatos(d); setError('') } })
      .catch(e => { if (vivo) setError(e.message || 'No se pudo cargar la actividad') })
      .finally(() => { if (vivo) setCargadoClave(clave) })
    return () => { vivo = false }
  }, [clave]) // eslint-disable-line react-hooks/exhaustive-deps

  const res = useMemo(() => (datos ? porComercial(datos, filtros) : null), [datos, filtros])
  const diario = useMemo(() => (datos ? porDia(datos, filtros) : []), [datos, filtros])
  const calor = useMemo(() => (datos ? calorEquipo(datos, filtros) : null), [datos, filtros])
  const lista = useMemo(() => (datos ? detalle(datos, filtros) : []), [datos, filtros])
  const foto = useMemo(() => (datos ? embudoActual(datos, filtros) : null), [datos, filtros])
  // «Contactado» se lee con el nombre que le da el perfil (en web-seller, «Llamado»).
  const nomC = useMemo(() => nombreContactado(datos?.pipelines), [datos])
  const L = (label) => conNombreContactado(label, nomC)
  const nombrePipe = useMemo(() => Object.fromEntries((datos?.pipelines || []).map(p => [p.id, p.name])), [datos])

  const filasOrdenadas = useMemo(() => {
    if (!res) return []
    const col = COLUMNAS.find(c => c.key === orden.key)
    const val = (r) => (col?.get ? col.get(r) : r[orden.key]) ?? -1
    return [...res.filas].sort((a, b) => {
      const x = val(a), y = val(b)
      const c = typeof x === 'string' || typeof y === 'string' ? String(x).localeCompare(String(y)) : x - y
      return orden.desc ? -c : c
    })
  }, [res, orden])

  const t = res?.total
  const fasesConDatos = [...FASES.slice(1), PERDIDO]

  return (
    <div className="helm-grid" style={{ gap: 20 }}>
      {/* ── Filtros ─────────────────────────────────────────────── */}
      <div className="helm-panel" style={{ padding: 14 }}>
        <div className="helm-filters" style={{ alignItems: 'flex-end' }}>
          <div className="helm-chips">
            {RANGOS.map(r => (
              <button key={r.key} type="button" className={'helm-chip' + (rango === r.key ? ' active' : '')} onClick={() => elegirRango(r.key)}>{r.label}</button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <Input type="date" value={desde} max={hasta} onChange={e => { setRango(''); setDesde(e.target.value) }} style={{ width: 150 }} aria-label="Desde" />
            <span style={{ color: 'var(--text-mut)' }}>→</span>
            <Input type="date" value={hasta} min={desde} onChange={e => { setRango(''); setHasta(e.target.value) }} style={{ width: 150 }} aria-label="Hasta" />
            <button type="button" className="helm-btn ghost" onClick={cargar} disabled={cargando} title="Volver a cargar">
              <RefreshCw size={14} className={cargando ? 'helm-spin' : ''} />
            </button>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginTop: 12 }}>
          <Select value={filtros.persona} onChange={e => set('persona', e.target.value)} aria-label="Comercial">
            <option value="">Todos los comerciales</option>
            {(datos ? comerciales(datos) : []).map(c => (
              <option key={c.id} value={c.id}>{c.name}{c.active === false ? ' (inactivo)' : ''}</option>
            ))}
          </Select>
          <Select value={filtros.pipeline} onChange={e => set('pipeline', e.target.value)} aria-label="Pipeline">
            <option value="">Todos los pipelines</option>
            {(datos?.pipelines || []).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <Select value={filtros.tipo} onChange={e => set('tipo', e.target.value)} aria-label="Tipo de actividad">
            <option value="">Toda la actividad</option>
            <option value="etapa">Movimientos de etapa</option>
            {TIPOS_ACTIVIDAD.map(x => <option key={x.key} value={x.key}>{x.plural || x.label}</option>)}
          </Select>
          <Select value={filtros.fase} onChange={e => set('fase', e.target.value)} aria-label="Etapa">
            <option value="">Todas las etapas</option>
            {[...FASES, PERDIDO].map(f => <option key={f.key} value={f.key}>{L(f.label)}</option>)}
          </Select>
          <Select value={filtros.dia} onChange={e => set('dia', e.target.value)} aria-label="Día">
            <option value="">Todo el rango</option>
            {diario.map(d => <option key={d.dia} value={d.dia}>{diaSemana(d.dia)} {fmtDate(d.dia)}</option>)}
          </Select>
        </div>
        {datos?.fuente === 'reportes' && (
          <div style={{ marginTop: 10, fontSize: 12.5, color: 'var(--text-mut)' }}>
            Este perfil aún no guarda el historial completo de etapas: solo se ven los pasos a contactado, interesado y venta.
            Las demos y los descartes salen en la foto de ahora del embudo.
          </div>
        )}
      </div>

      {error && <FormNote>{error}</FormNote>}
      {!datos && !error && <Empty>Cargando la actividad del equipo…</Empty>}

      {t && (
        <>
          {/* ── KPIs del equipo (o del comercial filtrado) ───────────── */}
          <div className="helm-grid helm-kpis">
            <Kpi label="Contactos trabajados" value={num(t.contactos)} sub={`${num(t.contactosDia)} por día laborable · ${res.laborables} días`} accent />
            <Kpi label="Llamadas" value={num(t.llamadas)} sub={`${num(t.notas)} notas · ${num(t.whatsapp)} WhatsApp`} />
            <Kpi label="Interesados" value={num(t.interesados)} sub={`${pct(t.conv.contactoInteres)} de los contactos`} />
            <Kpi label="Demos" value={`${num(t.demosAgendadas)} / ${num(t.demosHechas)}`} sub="agendadas / hechas" />
            <Kpi label="Ventas cerradas" value={num(t.ventas)} sub={t.facturado ? money(t.facturado) : `${pct(t.conv.contactoVenta)} contacto→venta`} />
            <Kpi label="Leads nuevos" value={num(t.leads)} sub={`${num(t.perdidos)} perdidos · ${num(t.movimientos)} movimientos`} />
          </div>

          <Tabs value={vista} onChange={setVista} tabs={[
            { key: 'equipo', label: 'Por comercial' },
            { key: 'embudo', label: 'Embudo y conversión' },
            { key: 'diario', label: 'Vista diaria' },
            { key: 'detalle', label: `Movimientos (${num(lista.length)})` },
          ]} />

          {/* ── Por comercial ─────────────────────────────────────── */}
          {vista === 'equipo' && (
            <Panel title="Actividad por comercial">
              {filasOrdenadas.length === 0 ? <Empty>No hay comerciales con actividad en este rango.</Empty> : (
                <div className="helm-tablewrap">
                  <table className="helm-table">
                    <thead>
                      <tr>
                        <th>Comercial</th>
                        {COLUMNAS.map(c => (
                          <th key={c.key} title={c.hint || ''} style={{ cursor: 'pointer', whiteSpace: 'nowrap' }}
                            onClick={() => setOrden(o => ({ key: c.key, desc: o.key === c.key ? !o.desc : true }))}>
                            {L(c.label)}{orden.key === c.key && <ArrowUpDown size={11} style={{ marginLeft: 4, verticalAlign: '-1px' }} />}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filasOrdenadas.map(r => (
                        <tr key={r.id} style={{ cursor: 'pointer' }} onClick={() => { set('persona', r.id); setVista('diario') }} title="Ver su día a día">
                          <td><b>{r.name}</b><br /><small style={{ color: 'var(--text-mut)' }}>{r.id === SIN ? 'Pipelines sin dueño' : roleLabel(r.role)}</small></td>
                          {COLUMNAS.map(c => {
                            const v = c.get ? c.get(r) : r[c.key]
                            return <td key={c.key} className="helm-num" style={{ whiteSpace: 'nowrap' }}>{c.fmt ? c.fmt(v) : num(v)}</td>
                          })}
                        </tr>
                      ))}
                      {filasOrdenadas.length > 1 && (
                        <tr style={{ fontWeight: 600, borderTop: '2px solid var(--border)' }}>
                          <td>Equipo</td>
                          {COLUMNAS.map(c => {
                            const v = c.get ? c.get(t) : t[c.key]
                            return <td key={c.key} className="helm-num" style={{ whiteSpace: 'nowrap' }}>{c.fmt ? c.fmt(v) : num(v)}</td>
                          })}
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              <div style={{ marginTop: 10, fontSize: 12.5, color: 'var(--text-mut)' }}>
                Pulsa un comercial para ver su día a día. Las notas sin autor cuentan para el dueño del pipeline del lead.
              </div>
            </Panel>
          )}

          {/* ── Embudo ───────────────────────────────────────────── */}
          {vista === 'embudo' && (
            <div className="helm-grid" style={{ gap: 20, gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
              <Panel title="Conversión entre etapas (en el rango)">
                <div style={{ fontSize: 12.5, color: 'var(--text-mut)', marginBottom: 10 }}>
                  Contactos que llegaron al menos a cada etapa entre {fmtDate(datos.desde)} y {fmtDate(datos.hasta)}, y qué parte pasó de la anterior. Si un lead salta etapas, cuenta también en las de en medio.
                </div>
                {t.embudo.every(e => !e.n) ? <Empty>Sin movimientos de etapa en este rango.</Empty> : (
                  <table className="helm-table">
                    <thead><tr><th>Etapa</th><th>Contactos</th><th style={{ width: '40%' }}></th><th>Desde la anterior</th></tr></thead>
                    <tbody>
                      {t.embudo.map(e => {
                        const max = Math.max(1, ...t.embudo.map(x => x.n))
                        return (
                          <tr key={e.key}>
                            <td>{L(e.label)}</td>
                            <td className="helm-num">{num(e.n)}</td>
                            <td><div className="helm-bar"><span style={{ width: `${(e.n / max) * 100}%` }} /></div></td>
                            <td className="helm-num">{pct(e.conv)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                )}
              </Panel>
              <Panel title="Foto de ahora del pipeline">
                <div style={{ fontSize: 12.5, color: 'var(--text-mut)', marginBottom: 10 }}>
                  Dónde está cada lead hoy{filtros.persona ? ' en el pipeline de este comercial' : ''}{filtros.pipeline ? ` (${nombrePipe[filtros.pipeline]})` : ''}. No depende del rango de fechas.
                </div>
                <table className="helm-table">
                  <thead><tr><th>Etapa</th><th>Leads</th><th style={{ width: '45%' }}></th></tr></thead>
                  <tbody>
                    {[...FASES, PERDIDO, { key: 'otra', label: 'Otra etapa' }].filter(f => foto[f.key] || f.key !== 'otra').map(f => {
                      const max = Math.max(1, ...Object.values(foto))
                      return (
                        <tr key={f.key}>
                          <td>{L(f.label)}</td>
                          <td className="helm-num">{num(foto[f.key])}</td>
                          <td><div className="helm-bar"><span style={{ width: `${(foto[f.key] / max) * 100}%` }} /></div></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </Panel>
            </div>
          )}

          {/* ── Vista diaria ─────────────────────────────────────── */}
          {vista === 'diario' && (
            <>
              <Panel title={filtros.persona ? `Día a día · ${res.filas[0]?.name || ''}` : 'Día a día del equipo'}
                action={filtros.persona ? <button className="helm-btn ghost" onClick={() => set('persona', '')}>Ver todo el equipo</button> : null}>
                <div className="helm-tablewrap">
                  <table className="helm-table">
                    <thead>
                      <tr>
                        <th>Día</th><th>Contactos</th><th>Llamadas</th><th>Notas</th><th>Primer contacto</th><th>{L('Contactados')}</th>
                        <th>Interesados</th><th>Demos ag.</th><th>Demos hechas</th><th>Ventas</th><th>Perdidos</th><th>Leads nuevos</th>
                      </tr>
                    </thead>
                    <tbody>
                      {diario.filter(d => !filtros.dia || d.dia === filtros.dia).map(d => (
                        <tr key={d.dia} style={{ cursor: 'pointer', opacity: d.laborable ? 1 : 0.65 }}
                          onClick={() => { set('dia', d.dia); setVista('detalle') }} title="Ver los movimientos de ese día">
                          <td style={{ whiteSpace: 'nowrap' }}><b>{diaSemana(d.dia)}</b> {fmtDate(d.dia)}</td>
                          <td className="helm-num">{num(d.contactos)}</td>
                          <td className="helm-num">{num(d.llamadas)}</td>
                          <td className="helm-num">{num(d.notas)}</td>
                          <td className="helm-num">{num(d.primerContacto)}</td>
                          <td className="helm-num">{num(d.contactados)}</td>
                          <td className="helm-num">{num(d.interesados)}</td>
                          <td className="helm-num">{num(d.demosAgendadas)}</td>
                          <td className="helm-num">{num(d.demosHechas)}</td>
                          <td className="helm-num">{num(d.ventas)}</td>
                          <td className="helm-num">{num(d.perdidos)}</td>
                          <td className="helm-num">{num(d.leads)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>

              {!filtros.persona && calor && calor.filas.length > 0 && (
                <Panel title="Contactos trabajados por comercial y día">
                  <div className="helm-tablewrap">
                    <table className="helm-table" style={{ fontSize: 12 }}>
                      <thead>
                        <tr>
                          <th>Comercial</th>
                          {calor.dias.map(d => <th key={d} style={{ textAlign: 'center', padding: '4px 2px', whiteSpace: 'nowrap' }} title={d}>{d.slice(8)}<br /><small>{diaSemana(d).slice(0, 2)}</small></th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {calor.filas.map(r => (
                          <tr key={r.id}>
                            <td style={{ whiteSpace: 'nowrap', cursor: 'pointer' }} onClick={() => set('persona', r.id)}><b>{r.name}</b></td>
                            {r.dias.map((n, i) => (
                              <td key={i} title={`${r.name} · ${calor.dias[i]} · ${n} contactos`}
                                onClick={() => { setFiltros(f => ({ ...f, persona: r.id, dia: calor.dias[i] })); setVista('detalle') }}
                                style={{
                                  textAlign: 'center', padding: '4px 2px', cursor: n ? 'pointer' : 'default',
                                  background: n ? `color-mix(in srgb, var(--cyan) ${Math.round(15 + (n / calor.max) * 70)}%, transparent)` : 'transparent',
                                }}>{n || ''}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>
              )}
            </>
          )}

          {/* ── Detalle de movimientos ───────────────────────────── */}
          {vista === 'detalle' && (
            <Panel title={`Movimientos${filtros.dia ? ` del ${fmtDate(filtros.dia)}` : ''}`}
              action={(filtros.dia || filtros.persona) ? <button className="helm-btn ghost" onClick={() => setFiltros(f => ({ ...f, dia: '', persona: '' }))}>Quitar día y comercial</button> : null}>
              {lista.length === 0 ? <Empty>Nada con estos filtros.</Empty> : (
                <>
                  <div className="helm-tablewrap">
                    <table className="helm-table">
                      <thead><tr><th>Cuándo</th><th>Comercial</th><th>Contacto</th><th>Qué</th><th>Detalle</th></tr></thead>
                      <tbody>
                        {lista.slice(0, verMas).map(m => (
                          <tr key={m.id}>
                            <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(m.dia)} <small>{m.clase === 'venta' ? '' : hora(m.at)}</small></td>
                            <td style={{ whiteSpace: 'nowrap' }}>{m.person_name || <i style={{ color: 'var(--text-mut)' }}>sin comercial</i>}
                              {m.atribuida === 'pipeline' && <small style={{ color: 'var(--text-mut)' }} title="No dice quién lo hizo: se cuenta para el dueño del pipeline"> *</small>}
                              {m.atribuida === 'responsable' && <small style={{ color: 'var(--text-mut)' }} title="No dice quién lo hizo: se cuenta para quien lleva el lead (caller, setter, closer o responsable)"> *</small>}</td>
                            <td>{m.contact_name || '—'}{m.pipeline_id && nombrePipe[m.pipeline_id] && !filtros.pipeline ? <><br /><small style={{ color: 'var(--text-mut)' }}>{nombrePipe[m.pipeline_id]}</small></> : null}</td>
                            <td style={{ whiteSpace: 'nowrap' }}>
                              {m.clase === 'etapa' && <span className={'helm-badge' + (m.fase === 'venta' || m.fase === 'postventa' ? ' green' : m.fase === 'perdido' ? ' red' : m.fase?.startsWith('demo') ? ' amber' : '')}>{m.fase === 'entrada' && !m.de ? 'Lead nuevo' : L(etiquetaFase(m.fase || m.a))}</span>}
                              {m.clase === 'actividad' && <span className="helm-badge">{tipoLabel(m.type)}</span>}
                              {m.clase === 'venta' && <span className="helm-badge green">Venta registrada</span>}
                            </td>
                            <td style={{ maxWidth: 480 }}>
                              {m.clase === 'etapa' && <small>{m.de ? `${m.de} → ${m.a}` : m.a}{m.amount ? ` · ${money(m.amount)}` : ''}</small>}
                              {m.clase === 'actividad' && <small>{m.texto || '—'}{m.outcome ? ` · ${m.outcome}` : ''}{m.duration ? ` · ${m.duration} min` : ''}</small>}
                              {m.clase === 'venta' && <small>{m.texto ? `${m.texto} · ` : ''}{money(m.amount)}{m.cobrado ? ` (cobrado ${money(m.cobrado)})` : ''}</small>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {lista.length > verMas && (
                    <div style={{ textAlign: 'center', marginTop: 12 }}>
                      <button className="helm-btn ghost" onClick={() => setVerMas(v => v + 300)}>Ver más ({num(lista.length - verMas)} restantes)</button>
                    </div>
                  )}
                </>
              )}
            </Panel>
          )}

          <div style={{ fontSize: 12, color: 'var(--text-mut)' }}>
            Fases: {fasesConDatos.map(f => L(f.label)).join(' · ')}. Las etapas de cada pipeline se agrupan por su nombre
            (p. ej. «Demo en preparación» cuenta como demo agendada y «Demo enviada» como demo hecha).
          </div>
        </>
      )}
    </div>
  )
}
