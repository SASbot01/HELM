// HELM — Quién contesta en el corpus: Claude por la API y, si no puede, el local.
//
// Claude (Haiku: rápido, barato y de sobra para clasificar) etiqueta mucho
// mejor que el 7B local, que pone «pregunta» de gancho a casi todo. Lo del
// local entraba al corpus como si valiese, y de ese corpus salen los estudios
// y los guiones: por eso, con clave de Claude configurada, sin Claude se
// espera (`soloClaude`). HELM_ETIQUETAR_LOCAL=1 vuelve a lo de antes.
//
// Cuándo Claude «no puede» lo lleva salud-agentes.js: el corte (clave, saldo)
// y el respiro (límite de peticiones, caída). Aquí solo se pregunta.
import { clasifica, aplazado, claudeCortado, claudeDisponible, cortaClaude, respiroClaude, avisaCausa } from '../salud-agentes.js'

/**
 * @param {object} o
 * @param {string} o.clave           la clave de Anthropic del worker ('' si no hay)
 * @param {string} o.modelo          el modelo de Claude para clasificar
 * @param {boolean} o.etiquetaElLocal  si el local puede contestar cuando Claude no
 * @param {Function} o.claudeTurno   api/_lib/anthropic.js
 * @param {Function} o.llmChat       api/_lib/llm.js (el modelo local)
 */
export function creaModelo({ db, log = () => {}, clave, modelo, etiquetaElLocal, claudeTurno, llmChat }) {
  const claudeListo = () => Boolean(clave) && claudeDisponible()

  /** → { texto, por: 'claude-api' | 'local' }. Con `soloClaude`, sin Claude se aplaza el trabajo. */
  async function pide({ system, user, maxTokens, soloClaude = !etiquetaElLocal }) {
    if (soloClaude && !claudeListo()) throw aplazado('Claude no está disponible: el etiquetado espera a que vuelva', claudeCortado() ? 60 : 10)
    if (claudeListo()) {
      try {
        const r = await claudeTurno({ apiKey: clave, model: modelo, system, messages: [{ role: 'user', content: user }], maxTokens })
        return { texto: r.content, por: 'claude-api' }
      } catch (err) {
        // Sin créditos es la agencia de ESE perfil, no la cuenta de Anthropic:
        // no se pausa Claude para todos, solo falla este trabajo.
        if (err.statusCode === 402) throw err
        const msg = String(err.message || '')
        // Clave mala o cuenta sin saldo: se corta para todo y se avisa (una vez
        // al día). Lo demás (límite de peticiones, Anthropic caído) es un
        // respiro: una hora si huele a cuenta, cinco minutos si no.
        const largo = /credit|saldo|billing|clave|acceso/i.test(msg) || err.statusCode === 401 || err.statusCode === 403
        const { causa } = clasifica(err)
        if (cortaClaude(causa, msg)) await avisaCausa(db, causa)
        else if (!claudeCortado()) respiroClaude(largo ? 60 : 5)
        if (soloClaude) throw aplazado(`Claude no está disponible (${msg.slice(0, 120)}): el etiquetado espera a que vuelva`, largo ? 60 : 10)
        log(`Claude no disponible (${msg.slice(0, 120)}); sigo con el modelo local ${largo ? 'una hora' : 'cinco minutos'}`)
      }
    }
    const texto = await llmChat({ system, messages: [{ role: 'user', content: user }], temperature: 0.2, maxTokens })
    return { texto, por: 'local' }
  }

  return { claudeListo, pide }
}
