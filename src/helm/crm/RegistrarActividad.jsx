// HELM — CRM · el formulario guiado de «Registrar actividad».
//
// Se elige el tipo (llamada, triaje, cierre, WhatsApp, email o nota) y se
// contesta con botones: verde avanza, ámbar repite, rojo se cae. Las preguntas
// salen según la respuesta anterior (./actividad.js). Antes de guardar se ve en
// una línea lo que va a pasar («pasa a INTERESADOS · cita el jueves 10:00»).
//
// Quién lo hace es obligatorio: sin autor, Admin. comercial no puede decir de
// quién es el trabajo (salían 23 notas «Sin comercial»).
import { useMemo, useState } from 'react'
import { Check, PhoneCall, MessageCircle, Mail, StickyNote, Users, Handshake, CornerUpLeft } from 'lucide-react'
import { supabase, insertRow, updateRow } from '../lib'
import { FormNote } from '../ui'
import { TIPOS_GUIADOS, recorre, etapaDestino, mananaALas, cuandoLegible } from './actividad.js'
import { mapaEtapas } from './fases.js'

const ICONO = { caller: PhoneCall, triaje: Users, closer: Handshake, whatsapp: MessageCircle, email: Mail, nota: StickyNote }

// El tipo que más usa cada oficio, para no tener que elegirlo cada vez.
const TIPO_POR_ROL = { call_caller: 'caller', cold_caller: 'caller', setter: 'triaje', closer: 'closer' }

const aISO = (local) => (local ? new Date(local).toISOString() : null)
export default function RegistrarActividad({
  contact, stages, people = [], yo = null, sesion, citas = [], onDone, onVenta,
}) {
  const activos = people.filter(p => p.active !== false)
  const [tipo, setTipo] = useState(() => TIPO_POR_ROL[yo?.role] || 'caller')
  const [respuestas, setRespuestas] = useState([])
  const [comentario, setComentario] = useState('')
  const [citaAt, setCitaAt] = useState(() => mananaALas(10))
  const [proximaAt, setProximaAt] = useState(() => mananaALas(10))
  const [proximaTexto, setProximaTexto] = useState('')
  const [autorId, setAutorId] = useState(() => {
    if (yo?.id) return yo.id
    const ultimo = localStorage.getItem('helm_last_actor')
    if (ultimo && activos.some(p => p.id === ultimo)) return ultimo
    return sesion?.esSuperadmin || !activos.length ? '__yo__' : ''
  })
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState(null)
  const [hecho, setHecho] = useState(null)

  const info = TIPOS_GUIADOS.find(t => t.key === tipo)
  const paso = recorre(tipo, respuestas)
  const efecto = paso.efecto
  const mapa = useMemo(() => mapaEtapas(stages), [stages])
  const destino = efecto ? etapaDestino(stages, contact.status, efecto) : null
  const destinoLabel = destino ? stages.find(s => s.key === destino)?.label : null
  const tipoDestino = destino ? mapa.get(destino)?.tipo : null

  const necesitaTexto = tipo === 'nota'
  const listo = paso.completo && autorId && (!necesitaTexto || comentario.trim())

  function elegirTipo(k) { setTipo(k); setRespuestas([]); setError(null); setHecho(null) }
  function responder(nivel, key) {
    setRespuestas(r => [...r.slice(0, nivel), key])
    setError(null); setHecho(null)
  }

  // La línea de «al guardar pasará esto». Sin sorpresas: se lee antes de pulsar.
  const preview = []
  if (efecto) {
    if (destinoLabel) preview.push(`pasa a «${destinoLabel.trim()}»`)
    if (efecto.cita === 'pedir') preview.push(`cita ${cuandoLegible(citaAt)}`)
    if (efecto.cita === 'hecha') preview.push('la cita queda como hecha')
    if (efecto.cita === 'no_show') preview.push('la cita queda como no-show')
    if (efecto.proxima === 'pedir') preview.push(`volver a contactar ${cuandoLegible(proximaAt)}`)
    if (efecto.proxima === 'manana') preview.push('volver a intentarlo mañana a las 10:00')
    if (efecto.venta) preview.push('abre «Registrar venta»')
  }

  async function guardar() {
    if (!listo || guardando) return
    setGuardando(true); setError(null)
    const ahora = new Date().toISOString()
    const autor = activos.find(p => p.id === autorId) || null
    const nombreAutor = autor?.name || sesion?.nombre || ''
    const resumen = [info.label, ...paso.camino].join(' · ')
    try {
      // 1) La cita: nueva, o la pendiente que se marca.
      let cita = null
      let citaMarcada = null
      if (efecto.cita === 'pedir') {
        const ini = new Date(citaAt)
        const closer = activos.find(p => String(p.name).trim() === String(contact.assigned_closer || '').trim())
        cita = await insertRow('helm_calls', {
          client_id: contact.client_id,
          title: `Cita · ${contact.name}`,
          starts_at: ini.toISOString(),
          ends_at: new Date(ini.getTime() + 30 * 60_000).toISOString(),
          status: 'agendada',
          contact_id: contact.id,
          assignee_id: closer?.id || autor?.id || null,
          source: 'manual',
          attendees: contact.email ? [{ email: contact.email, name: contact.name }] : [],
          description: comentario.trim() || null,
        })
      } else if (efecto.cita === 'hecha' || efecto.cita === 'no_show') {
        // La cita a la que se refiere: la pendiente más cercana a ahora.
        const pendientes = citas.filter(k => k.status === 'agendada')
          .sort((a, b) => Math.abs(new Date(a.starts_at) - Date.now()) - Math.abs(new Date(b.starts_at) - Date.now()))
        if (pendientes[0]) {
          const { error: e } = await supabase.from('helm_calls')
            .update({ status: efecto.cita, outcome: comentario.trim() || resumen, updated_at: ahora })
            .eq('id', pendientes[0].id)
          if (e) throw e
          citaMarcada = { id: pendientes[0].id, status: efecto.cita }
        }
      }

      // 2) La actividad, con su autor.
      const actividad = await insertRow('crm_activities', {
        client_id: contact.client_id,
        contact_id: contact.id,
        type: info.tipo,
        title: resumen,
        description: comentario.trim() || null,
        outcome: respuestas.join('>') || null,
        performed_at: ahora,
        scheduled_at: cita?.starts_at || null,
        performed_by_id: autor?.id || null,
        performed_by: nombreAutor,
        performed_by_role: autor?.role || '',
      })

      // 3) El contacto: etapa, próxima acción, semáforo y quién lo movió.
      const patch = {
        last_activity_at: ahora, updated_at: ahora,
        actor_id: autor?.id || null, actor_nombre: nombreAutor || null, actor_at: ahora,
      }
      if (destino) { patch.status = destino; patch.substages = [] }
      if (efecto.cita === 'pedir') {
        patch.proxima_accion = 'Cita'
        patch.proxima_accion_at = new Date(citaAt).toISOString()
      } else if (efecto.proxima === 'pedir') {
        patch.proxima_accion = proximaTexto.trim() || 'Volver a contactar'
        patch.proxima_accion_at = aISO(proximaAt)
      } else if (efecto.proxima === 'manana') {
        patch.proxima_accion = tipo === 'caller' ? 'Volver a llamar' : 'Volver a escribir'
        patch.proxima_accion_at = aISO(mananaALas(10))
      } else if (destino && tipoDestino !== 'abierta') {
        // Ganado o perdido: no queda nada pendiente con él.
        patch.proxima_accion = null
        patch.proxima_accion_at = null
      }
      if (efecto.semaforo) patch.cualificacion = efecto.semaforo
      await updateRow('crm_contacts', contact.id, patch)

      if (autor) localStorage.setItem('helm_last_actor', autor.id)
      onDone?.({ patch, actividad, cita, citaMarcada })
      setHecho(preview.length ? `Guardado: ${preview.join(' · ')}.` : 'Guardado.')
      setRespuestas([]); setComentario(''); setProximaTexto('')
      if (efecto.venta) onVenta?.()
    } catch (err) {
      setError('No se pudo guardar: ' + (err?.message || 'error desconocido'))
    } finally {
      setGuardando(false)
    }
  }

  // Las preguntas ya contestadas se quedan a la vista (y se pueden cambiar);
  // debajo, la que falta.
  const niveles = []
  {
    let nodo = recorre(tipo, []).pregunta
    for (let i = 0; nodo; i++) {
      const elegida = nodo.opciones.find(o => o.key === respuestas[i])
      niveles.push({ nodo, i, elegida })
      if (!elegida || elegida.efecto) break
      nodo = elegida.siguiente
    }
  }

  return (
    <div className="crm-act">
      <div className="crm-act-tipos" role="tablist" aria-label="Qué ha pasado">
        {TIPOS_GUIADOS.map(t => {
          const I = ICONO[t.key]
          return (
            <button
              key={t.key} type="button" role="tab" aria-selected={tipo === t.key}
              className={'crm-act-tipo' + (tipo === t.key ? ' on' : '')}
              onClick={() => elegirTipo(t.key)}
            >
              <I size={14} /><span>{t.label}</span>
            </button>
          )
        })}
      </div>

      {niveles.map(({ nodo, i, elegida }) => (
        <div key={tipo + i} className="crm-act-preg">
          <span>{nodo.pregunta}</span>
          <div className="crm-act-opts">
            {nodo.opciones.map(o => (
              <button
                key={o.key} type="button"
                className={`crm-act-opt ${o.tono}` + (elegida?.key === o.key ? ' on' : '') + (elegida && elegida.key !== o.key ? ' apagada' : '')}
                onClick={() => responder(i, o.key)}
                aria-pressed={elegida?.key === o.key}
              >
                {elegida?.key === o.key && <Check size={13} />}{o.label}
              </button>
            ))}
          </div>
        </div>
      ))}

      {efecto?.cita === 'pedir' && (
        <label className="crm-act-campo">
          <span>Fecha y hora de la cita</span>
          <input className="helm-input" type="datetime-local" value={citaAt} onChange={e => setCitaAt(e.target.value)} />
        </label>
      )}
      {efecto?.proxima === 'pedir' && (
        <div className="crm-act-fila">
          <label className="crm-act-campo">
            <span>Volver a contactar</span>
            <input className="helm-input" type="datetime-local" value={proximaAt} onChange={e => setProximaAt(e.target.value)} />
          </label>
          <label className="crm-act-campo grow">
            <span>Para qué (opcional)</span>
            <input className="helm-input" value={proximaTexto} onChange={e => setProximaTexto(e.target.value)} placeholder="Llamar para cerrar la fecha…" />
          </label>
        </div>
      )}

      <textarea
        className="helm-input crm-act-texto" rows={2}
        value={comentario} onChange={e => setComentario(e.target.value)}
        placeholder={necesitaTexto ? 'Escribe la nota…' : 'Qué se habló (opcional)'}
      />

      <div className="crm-act-pie">
        <select
          className={'helm-input crm-act-autor' + (!autorId ? ' falta' : '')}
          value={autorId} onChange={e => setAutorId(e.target.value)}
          aria-label="Quién lo ha hecho" title="Quién lo ha hecho (obligatorio)"
        >
          <option value="">¿Quién lo ha hecho?</option>
          {activos.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          {(sesion?.esSuperadmin || !yo) && <option value="__yo__">{sesion?.nombre || 'Yo'} (administración)</option>}
        </select>
        <button type="button" className="helm-btn primary" onClick={guardar} disabled={!listo || guardando}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
      </div>

      {preview.length > 0 && !hecho && (
        <p className="crm-act-preview"><CornerUpLeft size={12} />Al guardar: {preview.join(' · ')}.</p>
      )}
      {hecho && <p className="crm-act-ok"><Check size={13} />{hecho}</p>}
      <FormNote>{error}</FormNote>
    </div>
  )
}
