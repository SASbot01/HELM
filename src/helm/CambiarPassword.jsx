// HELM — cambio de contraseña FORZADO al entrar.
//
// Se muestra cuando el acceso trae `mustChangePassword` desde el login (un
// alta en lote con contraseña por defecto). No se puede cerrar: no hay X ni
// cierre al pulsar fuera; solo se sale poniendo una contraseña propia, que el
// servidor guarda y con la que limpia el flag.
import { useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { usersApi } from './lib'
import { Field, Input } from './ui'

export default function CambiarPassword({ email, onDone }) {
  const [p1, setP1] = useState('')
  const [p2, setP2] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function guardar(e) {
    e?.preventDefault?.()
    setError('')
    if (p1.length < 8) return setError('La contraseña necesita al menos 8 caracteres.')
    if (p1 !== p2) return setError('Las dos contraseñas no coinciden.')
    setSaving(true)
    try {
      await usersApi.changePassword(p1)
      onDone?.()
    } catch (err) {
      setError(err?.message || 'No se pudo guardar la contraseña. Inténtalo de nuevo.')
      setSaving(false)
    }
  }

  return (
    <div className="helm-overlay" style={{ zIndex: 60 }}>
      <div className="helm-modal" onClick={e => e.stopPropagation()}>
        <div className="helm-modal-head">
          <h3><ShieldCheck size={17} style={{ verticalAlign: '-3px', marginRight: 6 }} />Cambia tu contraseña</h3>
        </div>
        <div className="helm-modal-body">
          <p style={{ margin: '0 0 16px', color: 'var(--muted)', fontSize: 14, lineHeight: 1.5 }}>
            Entraste con una contraseña por defecto{email ? <> (<strong>{email}</strong>)</> : null}. Antes de
            continuar, ponte una contraseña propia. Es solo esta vez.
          </p>
          <form onSubmit={guardar}>
            <Field label="Nueva contraseña">
              <Input type="password" value={p1} autoComplete="new-password" autoFocus
                onChange={e => setP1(e.target.value)} placeholder="Mínimo 8 caracteres" />
            </Field>
            <Field label="Repite la contraseña">
              <Input type="password" value={p2} autoComplete="new-password"
                onChange={e => setP2(e.target.value)} placeholder="La misma otra vez" />
            </Field>
            {error && <p style={{ color: 'var(--danger, #e5484d)', fontSize: 13, margin: '4px 0 0' }}>{error}</p>}
            <div className="helm-modal-actions">
              <button type="submit" className="helm-btn primary" disabled={saving}>
                {saving ? 'Guardando…' : 'Guardar y entrar'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}
