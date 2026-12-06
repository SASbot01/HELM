// HELM — Contenido › YouTube: lo mismo que Instagram, para YouTube.
//
//   Radar     tecnología e ideas nuevas para investigar o contar (solo el
//             perfil de la casa: la sección Radar es suya)
//   Publicar  los reels a YouTube Shorts (y a las demás redes conectadas),
//             con su historial. Las cuentas se conectan en Ajustes.
//   Edición   el banco de estilos de edición, también para los Shorts
import { useState } from 'react'
import { Tabs } from '../ui'
import Radar from './Radar'
import Redes from './Redes'
import EditorReel from '../../agents/EditorReel'
import '../../agents/agentos.css'
import './hubs.css'

const PESTANAS = [
  { key: 'radar', label: 'Radar', sec: 'radar' },
  { key: 'publicar', label: 'Publicar', sec: 'redes' },
  { key: 'edicion', label: 'Edición', sec: 'contenido' },
]

const CLAVE = 'helm_yt_pestana'

export default function Youtube({ clientId, client, onNavigate, puede = () => true }) {
  const lista = PESTANAS.filter(p => puede(p.sec))
  const [tab, setTab] = useState(() => sessionStorage.getItem(CLAVE) || lista[0]?.key)
  const actual = lista.find(p => p.key === tab) || lista[0]
  if (!actual) return <p className="hub-intro">No tienes acceso a ninguna parte de YouTube en este perfil.</p>
  const elegir = (k) => { setTab(k); sessionStorage.setItem(CLAVE, k) }

  return (
    <div className="hub">
      <Tabs tabs={lista} value={actual.key} onChange={elegir} />
      <div className="hub-cuerpo">
        {actual.key === 'radar' && <Radar clientId={clientId} onNavigate={onNavigate} />}
        {actual.key === 'publicar' && <Redes clientId={clientId} sinCuentas onNavigate={onNavigate} />}
        {actual.key === 'edicion' && <EditorReel clientId={clientId} client={client} />}
      </div>
    </div>
  )
}
