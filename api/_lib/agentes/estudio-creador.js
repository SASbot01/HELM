// HELM — El estudio de cada creador de referencia.
//
// Lo que antes había que pedirle a Claude a mano por el conector («analízame a
// este creador»), lo hace el agente solo: cuando un creador junta reels nuevos
// ya etiquetados, lee su corpus entero y escribe qué le funciona y por qué.
// El estudio se guarda en la memoria del creador (clave 'estudio'), que es de
// donde lo lee Claude al escribir guiones, y se avisa a los perfiles que lo
// tienen de referencia.
//
// Siempre con Claude y nunca con el modelo local: un corpus de cincuenta
// guiones no cabe en un 7B en CPU, y un estudio malo es peor que ninguno
// porque los guiones se escriben a partir de él. Sin Claude, no se encola.
import { notificar } from '../notificar.js'

const MODELO_ESTUDIO = process.env.AGENTS_CLAUDE_MODEL_ESTUDIO || 'claude-sonnet-5'
export const MIN_REELS_ESTUDIO = 3      // con menos no hay patrón que sacar
export const MIN_NUEVOS_ESTUDIO = 3     // reels nuevos para rehacer un estudio que ya existe
export const MAX_REELS_ESTUDIO = 60

const ahora = () => new Date().toISOString()

const SYSTEM_ESTUDIO = `Eres el analista de contenido del equipo. Estudias el corpus de reels de un creador de referencia y escribes el estudio que usará quien escriba guiones inspirados en él.

Reglas:
· Español de España, directo, sin relleno de consultora.
· Usa SOLO lo que hay en el corpus. No inventes cifras ni reels. Cita ganchos y frases literales, entre comillas.
· Los reels vienen ordenados de más a menos vistas. «Funciona» significa que se repite entre los más vistos y no entre los menos vistos; si un patrón aparece igual arriba y abajo, no explica nada: dilo.
· Las etiquetas marcadas como «modelo local» son un borrador poco fiable: fíate del guion antes que de la etiqueta.
· Si el corpus es demasiado pequeño para afirmar algo, dilo en vez de forzar una conclusión.
· Devuelve SOLO markdown, empezando por "# Estudio de contenido".

Estructura (## para cada sección):
## En una frase — qué hace este creador distinto, y para quién.
## Ganchos que le funcionan — los 3-5 tipos de apertura de sus reels más vistos, cada uno con un ejemplo literal y por qué engancha.
## Cómo monta un reel — la estructura que repite, tiempo a tiempo, y cuánto dura.
## Temas — de qué habla cuando le va bien y de qué cuando no.
## Cómo pide — sus CTA literales y dónde los coloca.
## Lo que no funciona — patrones de sus reels menos vistos.
## Para copiar mañana — 5 plantillas de gancho rellenables, derivadas de lo anterior.`

/**
 * @param {object} o
 * @param {string} o.clave        la clave de Anthropic del worker ('' si no hay)
 * @param {Function} o.encola     cola.encola
 * @param {Function} o.claudeTurno  api/_lib/anthropic.js
 */
export function creaEstudioCreador({ db, log = () => {}, encola, clave, claudeTurno }) {
  // Mira, creador a creador, si toca estudiarlo, y lo encola.
  async function miraEstudios() {
    if (!clave) return
    const { data: ids } = await db.from('agent_identities').select('id, nombre').eq('activa', true)
    for (const ident of ids || []) {
      try {
        const { data: reels } = await db.from('agent_reels').select('estado').eq('identity_id', ident.id)
        const listos = (reels || []).filter(r => r.estado === 'etiquetado').length
        // Con reels todavía en camino se espera: el estudio saldría sin ellos y
        // habría que rehacerlo en media hora.
        const enCamino = (reels || []).some(r => !['etiquetado', 'error'].includes(r.estado))
        if (enCamino || listos < MIN_REELS_ESTUDIO) continue

        const { data: previo } = await db.from('agent_memory').select('etiquetas')
          .eq('identity_id', ident.id).eq('clave', 'estudio').limit(1)
        const estudiados = Number(previo?.[0]?.etiquetas?.reels) || 0
        if (previo?.length && listos - estudiados < MIN_NUEVOS_ESTUDIO) continue

        // La clave lleva el número de reels: el mismo corpus no se estudia dos veces.
        await encola('estudiar', { identityId: ident.id }, `estudio:${ident.id}:${listos}`)
      } catch (err) {
        log(`no pude mirar si toca estudiar a ${ident.nombre}:`, err.message)
      }
    }
  }

  async function estudiar(job) {
    const { identityId } = job.payload
    if (!clave) throw new Error('Sin clave de Claude (AGENTS_ANTHROPIC_KEY) no se hacen estudios')
    const { data: ident } = await db.from('agent_identities').select('*').eq('id', identityId).maybeSingle()
    if (!ident) return
    const { data: todos } = await db.from('agent_reels')
      .select('url, publicado_en, duracion_s, metricas, etiquetas, frases, transcripcion')
      .eq('identity_id', identityId).eq('estado', 'etiquetado')
    const vistas = (x) => Number(x.metricas?.vistas) || 0
    const reels = (todos || []).sort((a, b) => vistas(b) - vistas(a))
    if (reels.length < MIN_REELS_ESTUDIO) return

    // Si hay más de los que caben, los más vistos y los menos vistos: el estudio
    // sale de comparar los dos extremos, y el montón del medio es el que sobra.
    const mitad = MAX_REELS_ESTUDIO / 2
    const muestra = reels.length > MAX_REELS_ESTUDIO ? [...reels.slice(0, mitad), ...reels.slice(-mitad)] : reels

    const corpus = muestra.map((r, i) => {
      const e = r.etiquetas || {}
      const guion = (r.frases || []).length
        ? r.frases.map(f => `[${f.rol}] ${f.texto}`).join('\n')
        : String(r.transcripcion || '')
      return [
        `### Reel ${i + 1} · ${vistas(r) ? `${vistas(r)} vistas` : 'vistas desconocidas'}${r.metricas?.likes ? ` · ${r.metricas.likes} likes` : ''}${r.duracion_s ? ` · ${Math.round(r.duracion_s)} s` : ''}`,
        `Etiquetas (${['claude', 'claude-api'].includes(e.por) ? 'Claude' : 'modelo local'}): tema «${e.tema || '?'}» · gancho ${e.tipo_gancho || '?'} · estructura ${e.estructura || '?'}${e.tipo ? ` · ${e.tipo}` : ''}${e.formato ? ` · ${e.formato}` : ''}${e.cta ? ` · CTA «${e.cta}»` : ''}`,
        guion.slice(0, 1800),
      ].join('\n')
    }).join('\n\n')

    const user = [
      `Creador: ${ident.nombre}${ident.categoria ? ` (${ident.categoria})` : ''}`,
      ident.descripcion ? `Descripción: ${ident.descripcion}` : '',
      ident.contexto ? `Contexto: ${ident.contexto}` : '',
      `Corpus: ${muestra.length} reels${reels.length > muestra.length ? ` (de ${reels.length}: los ${mitad} más vistos y los ${mitad} menos vistos)` : ''}, de más a menos vistas.`,
      '',
      corpus,
    ].filter(Boolean).join('\n')

    const r = await claudeTurno({
      apiKey: clave, model: MODELO_ESTUDIO, system: SYSTEM_ESTUDIO,
      messages: [{ role: 'user', content: user }], maxTokens: 3000,
    })
    const texto = String(r.content || '').trim()
    if (!texto.startsWith('#')) throw new Error('El modelo no devolvió un estudio')

    const fila = {
      ambito: 'identidad', identity_id: identityId, clave: 'estudio', contenido: texto,
      etiquetas: { auto: true, reels: reels.length, modelo: MODELO_ESTUDIO }, updated_at: ahora(),
    }
    const { data: previo } = await db.from('agent_memory').select('id')
      .eq('identity_id', identityId).eq('clave', 'estudio').limit(1)
    const { error } = previo?.length
      ? await db.from('agent_memory').update(fila).eq('id', previo[0].id)
      : await db.from('agent_memory').insert(fila)
    if (error) throw error

    // A los perfiles que tienen a este creador de referencia.
    const { data: perfiles } = await db.from('agent_identity_clients').select('client_id').eq('identity_id', identityId)
    for (const { client_id } of perfiles || []) {
      await notificar(db, client_id, {
        tipo: 'estudio',
        titulo: `Estudio de contenido ${previo?.length ? 'actualizado' : 'listo'} · ${ident.nombre}`,
        cuerpo: `El agente ha analizado ${reels.length} reels de ${ident.nombre}: qué ganchos, estructuras y temas le funcionan. Está en Agentes → Memoria, y Claude lo usa al escribir tus guiones.`,
        destino: 'contenido',
      })
    }
    log(`✓ estudio de ${ident.nombre} (${reels.length} reels, ${texto.length} caracteres)`)
  }

  return { miraEstudios, estudiar }
}
