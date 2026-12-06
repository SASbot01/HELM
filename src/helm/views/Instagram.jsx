// HELM — Contenido › Instagram: todo lo de Instagram en un solo sitio.
//
//   Reels             el taller, lo publicado, publicar, la cola de prueba y
//                     variantes, los recursos y el automático (Reels.jsx)
//   Reels de prueba   subir un vídeo y sacar sus variantes de prueba
//   Edición           el banco de estilos de edición: qué estilo lleva cada reel
//   Estudio           gancho, caption, humanizar y perfil, sobre tu Instagram
//   Competencia       los creadores de referencia y sus guiones
//   Portadas          las portadas de los reels
//   Informe           qué ha funcionado y qué repetir (Metricas.jsx)
//
// Antes, la mitad de esto vivía dentro de Agentes y la otra mitad en tres
// secciones sueltas. Cada pestaña respeta el permiso de la sección de la que
// viene (`sec`): quien no ve Agentes no ve Edición, Estudio ni Portadas.
import { useState } from 'react'
import { Tabs } from '../ui'
import Reels from './Reels'
import Metricas from './Metricas'
import EstudioInstagram from './EstudioInstagram'
import Competencia from './contenido/Competencia'
import EditorReel from '../../agents/EditorReel'
import Portadas from '../../agents/Portadas'
import TrialReels from '../../agents/TrialReels'
import '../../agents/agentos.css'
import './estudioIg.css'
import './hubs.css'

const PESTANAS = [
  { key: 'reels', label: 'Reels', sec: 'reels' },
  { key: 'prueba', label: 'Reels de prueba', sec: 'contenido' },
  { key: 'edicion', label: 'Edición', sec: 'contenido' },
  { key: 'estudio', label: 'Estudio de guiones', sec: 'contenido' },
  { key: 'competencia', label: 'Competencia', sec: 'contenido' },
  { key: 'portadas', label: 'Portadas', sec: 'contenido' },
  { key: 'informe', label: 'Informe', sec: 'metricas' },
]

const CLAVE = 'helm_ig_pestana'

export default function Instagram({ clientId, client, onNavigate, puede = () => true }) {
  const lista = PESTANAS.filter(p => puede(p.sec))
  const [tab, setTab] = useState(() => sessionStorage.getItem(CLAVE) || 'reels')
  const actual = lista.find(p => p.key === tab) || lista[0]
  if (!actual) return <p className="hub-intro">No tienes acceso a ninguna parte de Instagram en este perfil.</p>
  const elegir = (k) => { setTab(k); sessionStorage.setItem(CLAVE, k) }

  return (
    <div className="hub">
      <Tabs tabs={lista} value={actual.key} onChange={elegir} />
      <div className="hub-cuerpo">
        {actual.key === 'reels' && <Reels clientId={clientId} client={client} onNavigate={onNavigate} />}
        {actual.key === 'prueba' && <TrialReels clientId={clientId} client={client} />}
        {actual.key === 'edicion' && <EditorReel clientId={clientId} client={client} />}
        {actual.key === 'estudio' && <EstudioInstagram clientId={clientId} client={client} />}
        {actual.key === 'competencia' && <Competencia clientId={clientId} client={client} />}
        {actual.key === 'portadas' && <Portadas clientId={clientId} client={client} />}
        {actual.key === 'informe' && <Metricas clientId={clientId} client={client} onNavigate={onNavigate} />}
      </div>
    </div>
  )
}
