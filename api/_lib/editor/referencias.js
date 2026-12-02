// HELM — Editor de reels: qué estilos de referencia puede usar un perfil.
//
// Por defecto, todos los de ESTILOS_REFERENCIA. Si el perfil tiene su lista en
// `clients.config.editor_estilos_ref` (CONFIG_ESTILOS_PERFIL), solo esos: su
// galería (GET ?action=estilos → `referencias`), la cuenta de su oficina y
// «Crear» (POST ?action=crear con otro estilo → 403). La lista es un dato del
// perfil; el filtro, el mismo que usa la pantalla (referenciasPermitidas).
import { supabase } from '../../lib/supabase.js'
import { CONFIG_ESTILOS_PERFIL, clavesDePerfil, referenciasPermitidas } from '../../../src/agents/editor/estilos-referencia.js'

/** Las claves que puede usar el perfil, o null si puede usarlos todos. */
export async function clavesDelPerfil(clientId) {
  const { data, error } = await supabase.from('clients').select('config').eq('id', clientId).maybeSingle()
  if (error) throw error
  return clavesDePerfil(data?.config?.[CONFIG_ESTILOS_PERFIL])
}

/** Los estilos de referencia que ve el perfil, en el orden de la galería. */
export async function referenciasDelPerfil(clientId) {
  const claves = await clavesDelPerfil(clientId)
  return { claves, estilos: referenciasPermitidas(claves) }
}
