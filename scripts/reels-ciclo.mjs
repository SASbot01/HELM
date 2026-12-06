#!/usr/bin/env node
// HELM — el ciclo de la sección Reels (api/_lib/reels.js), sin IA.
//
//   set -a && . ./.env.server && set +a && node scripts/reels-ciclo.mjs [--ciclo] [--solo <slug>]
//
// Siempre: publica lo que ya toca de helm_reels_cola, con el tope diario de cada perfil.
// Con --ciclo, antes, en cada perfil con la automatización encendida:
//   refresca sus métricas de Instagram, pasa a prueba los reels que superan la
//   mediana y saca las 5 variantes de los reels de prueba que funcionan.
// Lo lanzan dos timers de systemd de usuario: helm-reels-publica.timer (cada
// 20 min) y helm-reels-ciclo.timer (3 veces al día, con --ciclo).
import { supabase } from '../api/lib/supabase.js'
import { cicloPerfil, publicaPendientes } from '../api/_lib/reels.js'
import { sincronizar } from '../api/instagram.js'

const args = process.argv.slice(2)
const ahora = () => new Date().toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })
const solo = args.includes('--solo') ? args[args.indexOf('--solo') + 1] : null

if (args.includes('--ciclo')) {
  const { data: cfgs, error } = await supabase.from('helm_reels_config').select('client_id, clients(slug)').eq('auto', true)
  if (error) { console.error(`${ahora()} · ✗ no pude leer la configuración: ${error.message}`); process.exit(1) }
  for (const c of cfgs || []) {
    const slug = c.clients?.slug || c.client_id
    if (solo && slug !== solo) continue
    try {
      const r = await cicloPerfil(c.client_id, { sincronizar })
      console.log(`${ahora()} · ${slug}: ${r.metricas} métricas, ${r.ganadores} a prueba, ${r.variantes} variantes programadas`)
    } catch (e) {
      console.error(`${ahora()} · ✗ ${slug}: ${e?.message || e}`)
    }
  }
}

const hechos = await publicaPendientes()
for (const h of hechos) {
  console.log(h.ok
    ? `${ahora()} · ✓ publicado ${h.id} ${h.permalink || h.mediaId || ''}`
    : `${ahora()} · ${h.estado === 'dudoso' ? '⚠ DUDOSO' : '✗ no salió'} ${h.id}: ${h.error}`)
}
if (!hechos.length) console.log(`${ahora()} · nada que publicar ahora`)
process.exit(0)
