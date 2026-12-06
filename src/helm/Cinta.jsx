// HELM — la cinta de métricas: las cifras del negocio pasando bajo la
// cabecera, como el teletipo de una mesa de trading. De un vistazo, sin abrir
// nada: lo facturado y cobrado del mes (con su ▲▼ frente al mes anterior a la
// misma fecha), los leads de hoy, las citas de hoy, las citas que pasaron sin
// resultado y las tareas vencidas. Cada cifra lleva a su sección.
//
// Solo consultas de cuenta (count) y las ventas de dos meses: es barata. Se
// refresca cada 5 minutos. Lo de dinero solo lo ve quien ve la facturación.
import { useEffect, useState } from 'react'
import { supabase, money } from './lib'
import './cinta.css'

const inicioDia = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x }
const isoDia = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 1000) / 10 : (a ? 100 : 0))

async function cuenta(tabla, filtros) {
  let q = supabase.from(tabla).select('id', { count: 'exact', head: true })
  q = filtros(q)
  const { count, error } = await q
  if (error) return null
  return count ?? 0
}

async function cargar(clientId, veDinero) {
  const ahora = new Date()
  const hoy = inicioDia(ahora)
  const manana = new Date(hoy); manana.setDate(manana.getDate() + 1)
  const ayer = new Date(hoy); ayer.setDate(ayer.getDate() - 1)
  const hace30 = new Date(hoy); hace30.setDate(hace30.getDate() - 30)
  const haceHora = new Date(ahora.getTime() - 60 * 60_000)
  const inicioMes = new Date(ahora.getFullYear(), ahora.getMonth(), 1)
  const inicioMesAnt = new Date(ahora.getFullYear(), ahora.getMonth() - 1, 1)
  // El mes anterior hasta el mismo día: comparar el mes en curso con el mes
  // anterior entero haría parecer siempre que se va peor.
  const mismoDiaMesAnt = new Date(ahora.getFullYear(), ahora.getMonth() - 1, Math.min(ahora.getDate(), 28) + 1)

  const deCliente = (q) => q.eq('client_id', clientId)
  const [leadsHoy, leadsAyer, citasHoy, sinResultado, tareas, ventas] = await Promise.all([
    cuenta('crm_contacts', q => deCliente(q).gte('created_at', hoy.toISOString())),
    cuenta('crm_contacts', q => deCliente(q).gte('created_at', ayer.toISOString()).lt('created_at', hoy.toISOString())),
    cuenta('helm_calls', q => deCliente(q).gte('starts_at', hoy.toISOString()).lt('starts_at', manana.toISOString()).neq('status', 'cancelada')),
    cuenta('helm_calls', q => deCliente(q).eq('status', 'agendada').gte('starts_at', hace30.toISOString()).lt('starts_at', haceHora.toISOString())),
    cuenta('crm_tasks', q => deCliente(q).lt('due_date', manana.toISOString()).neq('status', 'done').eq('completed', false)),
    veDinero
      ? supabase.from('sales').select('date, revenue, cash_collected, status')
        .eq('client_id', clientId).gte('date', isoDia(inicioMesAnt)).then(r => (r.error ? null : r.data || []))
      : Promise.resolve(null),
  ])

  const items = []
  if (ventas) {
    const validas = ventas.filter(v => v.status !== 'cancelada')
    const deMes = validas.filter(v => v.date >= isoDia(inicioMes))
    const antes = validas.filter(v => v.date >= isoDia(inicioMesAnt) && v.date < isoDia(mismoDiaMesAnt))
    const suma = (l, k) => l.reduce((t, v) => t + (Number(v[k]) || 0), 0)
    const fact = suma(deMes, 'revenue')
    const cobr = suma(deMes, 'cash_collected')
    items.push({ k: 'fact', lbl: 'Facturado mes', val: money(fact), delta: pct(fact, suma(antes, 'revenue')), ir: 'ventas' })
    items.push({ k: 'cobr', lbl: 'Cobrado mes', val: money(cobr), delta: pct(cobr, suma(antes, 'cash_collected')), ir: 'ventas' })
    items.push({ k: 'nven', lbl: 'Ventas mes', val: String(deMes.length), delta: pct(deMes.length, antes.length), ir: 'ventas' })
    items.push({ k: 'pend', lbl: 'Por cobrar mes', val: money(Math.max(0, fact - cobr)), tono: fact - cobr > 0 ? 'ambar' : '', ir: 'ventas' })
  }
  if (leadsHoy != null) items.push({ k: 'leads', lbl: 'Leads hoy', val: String(leadsHoy), delta: leadsAyer != null ? pct(leadsHoy, leadsAyer) : null, sub: leadsAyer != null ? `ayer ${leadsAyer}` : '', ir: 'crm' })
  if (citasHoy != null) items.push({ k: 'citas', lbl: 'Citas hoy', val: String(citasHoy), ir: 'llamadas' })
  if (sinResultado != null) items.push({ k: 'sinres', lbl: 'Citas sin resultado', val: String(sinResultado), tono: sinResultado ? 'rojo' : '', ir: 'llamadas' })
  if (tareas != null) items.push({ k: 'tareas', lbl: 'Tareas para hoy', val: String(tareas), tono: tareas ? 'ambar' : '', ir: 'tareas' })
  return items
}

export default function Cinta({ clientId, veDinero = false, onNavigate }) {
  const [items, setItems] = useState(null)
  const [hora, setHora] = useState(() => new Date())

  useEffect(() => {
    let vivo = true
    const tira = () => cargar(clientId, veDinero).then(r => { if (vivo) { setItems(r); setHora(new Date()) } }).catch(() => {})
    tira()
    const t = setInterval(tira, 5 * 60_000)
    return () => { vivo = false; clearInterval(t) }
  }, [clientId, veDinero])

  if (!items?.length) return null

  const pieza = (x, i) => (
    <button
      key={x.k + i} type="button" className={'cinta-item ' + (x.tono || '')}
      onClick={() => x.ir && onNavigate?.(x.ir)} title={x.sub || x.lbl}
    >
      <span className="cinta-lbl">{x.lbl}</span>
      <span className="cinta-val">{x.val}</span>
      {x.delta != null && Number.isFinite(x.delta) && (
        <span className={'cinta-delta ' + (x.delta > 0 ? 'up' : x.delta < 0 ? 'down' : 'flat')}>
          {x.delta > 0 ? '▲' : x.delta < 0 ? '▼' : '='}{Math.abs(x.delta).toLocaleString('es-ES', { maximumFractionDigits: 1 })}%
        </span>
      )}
    </button>
  )

  return (
    <div className="cinta" role="region" aria-label="Métricas del negocio">
      <div className="cinta-vivo" title={`Actualizado a las ${hora.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`}>
        <i />EN VIVO <b>{hora.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</b>
      </div>
      <div className="cinta-pista">
        {/* Dos copias seguidas: al llegar al final de la primera, la segunda
            ocupa su sitio y la cinta da la vuelta sin saltos. */}
        <div className="cinta-rodillo">
          {items.map(pieza)}
          <span className="cinta-sep" aria-hidden="true" />
          {items.map((x, i) => pieza(x, i + 100))}
        </div>
      </div>
    </div>
  )
}
