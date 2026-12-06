#!/usr/bin/env node
// HELM — publicador de X, YouTube, TikTok y LinkedIn.
//
// Publica lo aprobado en el apartado Redes (helm_redes_publicaciones) cuya hora
// ha llegado. Lo lanza un timer de systemd (helm-redes-publica.timer, ver
// docs/redes-sociales.md), igual que helm-reels-publica. No usa IA.
//
//   set -a && . ./.env.server && set +a && node scripts/redes-publica.mjs [--limite 5]
//
// Prueba suelta, sin pasar por la tabla:
//   node scripts/redes-publica.mjs --perfil <clientId|slug> --red x --video <ruta|url> --caption "texto"
//   (TikTok exige además --privacidad SELF_ONLY|… y --acepto, que es aceptar la
//    Music Usage Confirmation en nombre del dueño de la cuenta)
import { supabase } from '../api/lib/supabase.js'
import { procesaPendientes, publicaEnRed, redValida } from '../api/_lib/redes/index.js'

const args = process.argv.slice(2)
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined }
const flag = (n) => args.includes(`--${n}`)
const log = (m) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${m}`)

if (opt('perfil')) {
  const red = opt('red')
  if (!redValida(red)) { console.error('✗ --red x|youtube|tiktok|linkedin'); process.exit(1) }
  let clientId = opt('perfil')
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) {
    const { data } = await supabase.from('clients').select('id').eq('slug', clientId).maybeSingle()
    if (!data) { console.error('✗ perfil no encontrado'); process.exit(1) }
    clientId = data.id
  }
  const opciones = red === 'tiktok'
    ? { privacidad: opt('privacidad'), comentarios: !flag('sin-comentarios'), duo: flag('duo'), stitch: flag('stitch'), consentimiento: flag('acepto') }
    : (opt('privacidad') ? { privacidad: opt('privacidad') } : {})
  try {
    const r = await publicaEnRed(supabase, clientId, red, { video: opt('video'), caption: opt('caption') || '', titulo: opt('titulo'), opciones, onEstado: (e, i) => log(`${e} (${i + 1})`) })
    log(`✓ publicado: ${r.permalink || r.postId}${r.privacidad ? ` · privacidad ${r.privacidad}` : ''}`)
    process.exit(0)
  } catch (e) {
    log(`✗ ${e.message}`)
    process.exit(e.dudoso || e.sinRespuesta ? 3 : 1)
  }
}

const hechos = await procesaPendientes(supabase, { limite: Number(opt('limite')) || 5, log })
if (!hechos.length) log('nada que publicar')
process.exit(0)
