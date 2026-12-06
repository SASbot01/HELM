// HELM — Contenido › Instagram › Competencia: los creadores de referencia del
// perfil (lo que antes estaba dentro de Agentes › Agente de contenido). Cada
// uno abre su ficha con sus reels y su guion frase a frase. Es lo que Claude
// lee cuando le pides estrategia o guiones para el perfil.
import { useCallback, useEffect, useState } from 'react'
import { creadoresApi } from '../../lib'
import { CreadoresGrid } from '../../../agents/Piezas'
import Ficha from '../../../agents/Ficha'
import { ElegirCreadores } from '../Agentes'

const esAdmin = () => Boolean(localStorage.getItem('bw_superadmin'))

export default function Competencia({ clientId, client }) {
  const [creadores, setCreadores] = useState(null)
  const [abierto, setAbierto] = useState(null)
  const [error, setError] = useState('')
  const cargar = useCallback(
    () => creadoresApi.lista(clientId).then(r => setCreadores(r.creadores)).catch(e => setError(e.message)),
    [clientId],
  )
  useEffect(() => { cargar() }, [cargar])
  const cargarFicha = useCallback(() => creadoresApi.ficha(clientId, abierto), [clientId, abierto])

  if (abierto) {
    return (
      <div className="ag embebido">
        <Ficha cargar={cargarFicha} admin={false} onVolver={() => setAbierto(null)} volverLabel="Competencia" />
      </div>
    )
  }
  return (
    <div className="ag embebido">
      <p className="hub-intro">
        Los creadores de referencia de {client?.name || 'este perfil'}: sus reels, sus ganchos y su guion frase a
        frase. Es lo que lee Claude cuando le pides estrategia o guiones.
      </p>
      {error && <p className="ag-error">{error}</p>}
      {esAdmin() && (
        <div className="ag-admin-fila">
          <ElegirCreadores clientId={clientId} onCambio={cargar} />
        </div>
      )}
      {!creadores ? <p className="ag-vacio">Cargando…</p>
        : creadores.length === 0
          ? <p className="ag-vacio">Este perfil todavía no tiene creadores de referencia.{esAdmin() ? ' Elígelos arriba.' : ' Pídeselo a tu administrador.'}</p>
          : <CreadoresGrid creadores={creadores} onAbrir={setAbierto} />}
    </div>
  )
}
