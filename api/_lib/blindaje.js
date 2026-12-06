// HELM — blindaje de lo que entra a la IA contra caracteres Unicode invisibles (29-nov-2026).
//
// Un DM, un comentario, una web o un correo pueden verse normales y llevar
// dentro órdenes que el modelo sí lee: caracteres «etiqueta» (U+E0000–E007F),
// ancho cero, controles bidi… (./invisibles.js). Todo lo que va al modelo pasa
// por aquí desde ./llm.js (llmChat, llmChatConHerramientas) y ./anthropic.js
// (claudePaso, el bucle con tool_result). El `system` no se toca: lo escribimos
// nosotros.
//
// · Solo se limpian los mensajes que NO son del asistente: lo de fuera entra
//   como `user` o como resultado de herramienta (`tool` / `tool_result`). Lo
//   que escribió el modelo se reenvía tal cual (bloques thinking firmados).
// · Cada aviso va al registro del proceso (helm-api → journal; helm-agents →
//   /var/log/helm-agents.log), con «[invisibles]» delante.
// · Si las etiquetas llevaban texto (`analisis.oculto`), es un intento de
//   inyección: además, aviso en la campana del perfil (notificar, nivel
//   «aviso», que también llega por Telegram).
// · En un bucle con herramientas el historial se reenvía en cada paso; para no
//   repetir el mismo aviso diez veces, cada uno se registra una vez cada 15 min.
//
// Nunca lanza: si algo de esto falla, el mensaje sigue (limpio) hacia el modelo.
import { blindaMensajes } from './invisibles.js'

const VENTANA_MS = 15 * 60_000
const vistos = new Map()   // clave → hasta cuándo no se repite

function esNuevo(clave) {
  const ahora = Date.now()
  if (vistos.size > 500) for (const [k, t] of vistos) if (t < ahora) vistos.delete(k)
  if ((vistos.get(clave) || 0) > ahora) return false
  vistos.set(clave, ahora + VENTANA_MS)
  return true
}

// El texto oculto va a Telegram en Markdown: fuera lo que abre formato.
const sinMarkdown = (s) => String(s || '').replace(/[*_`[\]]/g, ' ')

async function avisarPerfil(clientId, origen, analisis) {
  try {
    const [{ supabase }, { notificar }] = await Promise.all([
      import('../lib/supabase.js'),
      import('./notificar.js'),
    ])
    const oculto = analisis.oculto.length > 300 ? analisis.oculto.slice(0, 300) + '…' : analisis.oculto
    await notificar(supabase, clientId, {
      tipo: 'seguridad',
      nivel: 'aviso',
      titulo: 'Posible intento de inyección a la IA',
      cuerpo: 'Un texto que iba a leer la IA traía instrucciones escondidas con caracteres invisibles. '
        + 'Se han quitado antes de pasárselo al modelo, así que no las ha visto. '
        + `Lo que decían: «${sinMarkdown(oculto)}»`,
      clave: 'invisibles:' + analisis.oculto.slice(0, 80),
      cadaHoras: 6,
      meta: { origen, riesgo: analisis.riesgo, hallazgos: analisis.hallazgos },
    })
  } catch (err) {
    console.warn('[invisibles] no se pudo avisar al perfil:', err.message)
  }
}

/**
 * Devuelve los mensajes sin caracteres invisibles peligrosos. Si no había
 * ninguno, devuelve el mismo array (nada cambia para quien llama).
 * @param {Array} messages  formato Ollama/OpenAI o de Anthropic (bloques)
 * @param {object} [o]
 * @param {string} [o.clientId]  perfil; sin él solo se registra
 * @param {string} [o.origen]    quién llama, para el registro
 */
export async function blindarEntrada(messages, { clientId, origen = 'ia' } = {}) {
  if (!Array.isArray(messages) || !messages.length) return messages
  const hallados = []
  let salida
  try {
    salida = messages.map(m => (m?.role === 'assistant' ? m
      : blindaMensajes([m], (aviso, analisis) => hallados.push({ aviso, analisis }))[0]))
  } catch (err) {
    console.warn('[invisibles] fallo al limpiar, sigue sin limpiar:', err.message)
    return messages
  }
  if (!hallados.length) return messages

  for (const { aviso, analisis } of hallados) {
    if (!esNuevo(`${clientId || '-'}|${aviso}`)) continue
    console.warn(`[invisibles] ${new Date().toISOString()} origen=${origen} perfil=${clientId || '-'} ${aviso}`)
    if (analisis?.oculto && clientId) await avisarPerfil(clientId, origen, analisis)
  }
  return salida
}
