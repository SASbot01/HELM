// HELM — /licencia: comprar la licencia anual y recoger el código.
//
//   /licencia                → precio + botón al enlace de pago de Stripe.
//   /licencia?pago=cs_…      → a donde vuelve Stripe tras pagar: se comprueba el
//                              pago en el servidor (api/licencia-pago.js) y se
//                              enseña el código HELM-XXXX-XXXX-XXXX para crear
//                              la cuenta en /registro o canjearlo en el panel.
// Recargar la página da el mismo código (uno por pago).
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

const ESPERAS = 8          // reintentos mientras Stripe confirma el pago
const CADA_MS = 2500

export default function LicenciaPago() {
  const [params] = useSearchParams()
  const pago = params.get('pago') || ''
  const [lic, setLic] = useState(null)       // { code, email, agencia }
  const [error, setError] = useState('')
  const [enlace, setEnlace] = useState(null) // { enlace, precio }
  const [copiado, setCopiado] = useState(false)
  const navigate = useNavigate()
  // Con la sesión de administrador abierta (renovación), se activa sin teclear.
  const conSesion = Boolean(localStorage.getItem('bw_admin_jwt') && localStorage.getItem('bw_superadmin'))
  function activarEnMiAgencia() {
    sessionStorage.setItem('helm_licencia_codigo', lic.code)
    navigate('/admin')
  }

  useEffect(() => {
    if (pago) return undefined
    let vivo = true
    fetch('/api/licencia-pago?action=enlace')
      .then(r => r.json()).then(j => { if (vivo) setEnlace(j) })
      .catch(() => { if (vivo) setEnlace({ enlace: null, precio: 97 }) })
    return () => { vivo = false }
  }, [pago])

  useEffect(() => {
    if (!pago) return undefined
    let vivo = true
    let reloj = null
    const pedir = async (intento) => {
      try {
        const r = await fetch(`/api/licencia-pago?pago=${encodeURIComponent(pago)}`)
        const j = await r.json().catch(() => ({}))
        if (!vivo) return
        if (r.ok && j.code) return setLic(j)
        // 409 = Stripe aún no ha confirmado el pago: se espera un poco.
        if (r.status === 409 && intento < ESPERAS) {
          reloj = setTimeout(() => pedir(intento + 1), CADA_MS)
          return
        }
        setError(j.error || `Error ${r.status}`)
      } catch {
        if (vivo) setError('No hay conexión. Recarga la página en un momento: tu pago no se pierde.')
      }
    }
    pedir(0)
    return () => { vivo = false; clearTimeout(reloj) }
  }, [pago])

  async function copiar() {
    try {
      await navigator.clipboard.writeText(lic.code)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 2000)
    } catch { /* el código sigue a la vista para copiarlo a mano */ }
  }

  // Al registro van por el estado de la navegación, no en la dirección (el correo no debe quedar en la URL).
  const alRegistro = lic ? { codigo: lic.code, email: lic.email || '', agencia: lic.agencia || '' } : null

  return (
    <div className="admin-login-page">
      <div className="admin-login-glow" />
      <div className="admin-login-card">
        <img src="/assets/logos/helm-mark.svg" alt="HELM" className="admin-login-logo" />
        <h1 className="admin-login-title" style={{ letterSpacing: '4px' }}>HELM</h1>

        {pago ? (
          lic ? (
            <>
              <p className="admin-login-subtitle">Pago recibido. Este es tu código de licencia:</p>
              <button type="button" onClick={copiar} title="Copiar" style={estilos.codigo}>{lic.code}</button>
              <p style={estilos.nota}>
                {copiado ? 'Copiado.' : 'Pulsa para copiarlo.'} Guárdalo: es tu acceso a HELM durante 12 meses
                {lic.estado === 'canjeada' ? ' (ya está activado).' : ', que empiezan a contar al usarlo.'}
              </p>
              {lic.estado !== 'canjeada' && (conSesion ? (
                <button type="button" onClick={activarEnMiAgencia} className="admin-login-btn" style={estilos.boton}>Activarlo en mi agencia</button>
              ) : (
                <Link to="/registro" state={alRegistro} className="admin-login-btn" style={estilos.boton}>Crear mi cuenta con este código</Link>
              ))}
              {lic.estado !== 'canjeada' && (conSesion ? (
                <p className="admin-login-alt">¿Es para una agencia nueva? <Link to="/registro" state={alRegistro}>Crea la cuenta</Link></p>
              ) : (
                <p className="admin-login-alt">¿Ya tienes cuenta? <Link to="/login">Entra</Link> y pégalo en «Licencia».</p>
              ))}
            </>
          ) : error ? (
            <>
              <div className="admin-login-error" style={{ marginTop: 16 }}>{error}</div>
              <p style={estilos.nota}>Si has pagado y no ves tu código, escríbenos con el correo del pago y te lo damos a mano.</p>
            </>
          ) : (
            <p className="admin-login-subtitle">Comprobando tu pago…</p>
          )
        ) : (
          <>
            <p className="admin-login-subtitle">Licencia anual para tu agencia</p>
            <p style={estilos.precio}>{enlace?.precio ?? 97} €<span style={estilos.periodo}> / año</span></p>
            <p style={estilos.nota}>
              Un solo pago, IVA incluido, para doce meses. Al pagar te damos tu código de licencia y con él creas tu cuenta.
              La IA la pones tú con tu clave de Claude.
            </p>
            {enlace?.enlace ? (
              <a href={enlace.enlace} className="admin-login-btn" style={estilos.boton}>Comprar la licencia</a>
            ) : enlace ? (
              <div className="admin-login-error">Los pagos todavía no están abiertos. Escríbenos y te damos tu código.</div>
            ) : null}
            <p className="admin-login-alt">¿Ya tienes un código? <Link to="/registro">Crea tu cuenta</Link></p>
          </>
        )}
      </div>
    </div>
  )
}

const estilos = {
  codigo: {
    display: 'block', width: '100%', margin: '18px 0 8px', padding: '16px 12px',
    font: '600 22px/1.2 "JetBrains Mono", ui-monospace, monospace', letterSpacing: '2px',
    color: 'inherit', background: 'rgba(29,91,216,.08)', border: '1px dashed rgba(29,91,216,.55)',
    borderRadius: 12, cursor: 'pointer', textAlign: 'center',
  },
  nota: { fontSize: 13, lineHeight: 1.5, opacity: 0.75, margin: '8px 0 18px', textAlign: 'center' },
  precio: { font: '700 44px/1 Inter, system-ui, sans-serif', margin: '18px 0 4px', textAlign: 'center' },
  periodo: { fontSize: 16, fontWeight: 500, opacity: 0.7 },
  boton: { display: 'block', textAlign: 'center', textDecoration: 'none' },
}
