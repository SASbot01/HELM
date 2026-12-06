// HELM — relanza los reels del corpus que se quedaron en error.
//
// Cada uno vuelve al paso donde se cayó: con transcripción, a etiquetar (si
// Claude no está, espera en la cola en vez de fallar); sin ella, a descargar
// (si Instagram pide sesión, baja por Apify). Los que ya están bien no se tocan.
//
//   sudo -u s4sf node --env-file=.env.server scripts/agentes-rescate.mjs          qué haría
//   sudo -u s4sf node --env-file=.env.server scripts/agentes-rescate.mjs --lanza  lo hace
//
// Después de reiniciar helm-agents: el worker de antes de la versión con Apify
// los volvería a fallar igual, y por eso no lanza nada si el que corre es ese.
import { createClient } from '@supabase/supabase-js'
import { creaCola } from '../api/_lib/agentes/cola.js'
import { leeEstado } from '../api/_lib/salud-agentes.js'
import { todasLasFilas } from '../api/_lib/filas.js'

const LANZA = process.argv.includes('--lanza')
if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) {
  console.error('Faltan SUPABASE_URL o SUPABASE_SERVICE_KEY: lánzalo con --env-file=.env.server')
  process.exit(1)
}
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)
const cola = creaCola({ db, log: () => {} })

const reels = await todasLasFilas(() => db.from('agent_reels')
  .select('id, url, url_hash, transcripcion, error, created_at').eq('estado', 'error').order('id'))
if (!reels.length) { console.log('No hay reels en error.'); process.exit(0) }

const plan = reels.map(r => ({ ...r, paso: r.transcripcion ? 'etiquetar' : 'descargar' }))
for (const paso of ['descargar', 'etiquetar']) {
  const suyos = plan.filter(r => r.paso === paso)
  if (suyos.length) console.log(`${suyos.length} a ${paso}:\n${suyos.map(r => `  · ${r.url.slice(0, 70)}`).join('\n')}`)
}
if (!LANZA) { console.log('\nNo he tocado nada. Con --lanza, los relanza.'); process.exit(0) }

const worker = await leeEstado()
if (!worker?.vivo || worker.apify === undefined) {
  console.error(`\n${worker?.vivo ? 'El worker que corre es el de antes: los volvería a fallar.' : 'El worker no da señal.'} Reinicia helm-agents y vuelve a lanzar esto.`)
  process.exit(1)
}

const ahora = () => new Date().toISOString()
let n = 0
for (const r of plan) {
  // Se borran los trabajos viejos del reel para que sus claves queden libres.
  const { error: e1 } = await db.from('agent_jobs').delete().in('clave', ['descargar', 'transcribir', 'etiquetar'].map(p => `${p}:${r.url_hash}`)).neq('estado', 'corriendo')
  const { error: e2 } = e1 ? {} : await db.from('agent_reels').update({ estado: r.paso === 'etiquetar' ? 'transcrito' : 'pendiente', error: '', updated_at: ahora() }).eq('id', r.id)
  if (e1 || e2) { console.error(`  ✗ ${r.id}: ${(e1 || e2).message}`); continue }
  // Con la fecha del reel como turno: no se cuelan delante de lo que llegó después.
  await cola.encola(r.paso, { reelId: r.id }, `${r.paso}:${r.url_hash}`, r.created_at)
  n++
}
console.log(`\n${n} de ${plan.length} reels de vuelta en la cola. Su avance se ve en /helm-agentsroute.`)
