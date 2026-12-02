-- 141 · Estilos de edición por perfil: la lista de Elena Fontecha
--
-- Desde el 2-dic-2026 cada perfil puede tener su propia lista de estilos de la
-- galería del Editor de reels en clients.config.editor_estilos_ref (un array de
-- claves de src/agents/editor/estilos-referencia.js). Sin lista, o con la lista
-- vacía, el perfil ve todos. Con lista, su galería, la cuenta de su oficina y
-- «Crear» (api/editor.js → 403) se quedan en esos. Las claves que no existan
-- se ignoran.
--
-- Elena Fontecha (slug elenafontecha): 22 estilos (Alex, 2-dic-2026). Fuera,
-- entre otros, izansimon y codiesanchez.
--
-- Para cambiar la lista de un perfil:
--   update clients set config = coalesce(config, '{}') || '{"editor_estilos_ref": ["samzia", "hormozi"]}'
--   where slug = 'elenafontecha';
-- Para quitarla (vuelve a ver todos): config - 'editor_estilos_ref'.

update public.clients
set config = coalesce(config, '{}'::jsonb) || jsonb_build_object('editor_estilos_ref', jsonb_build_array(
  -- de mirar fotogramas reales
  'ashokreddyai',
  'nateherkai', 'sanji.chien', 'kallawaymarketing', 'jp.remoto',
  'nels_ysng', 'mirkovgna', 'matturbann',
  'markbrazil', 'kevinyern',
  'guille.colladomk', 'ramiro.contenido',
  'shelby.sapp', 'soybedia',
  'austingeorgas', 'pedrobuerbaum', 'samzia', 'felipetambara.ia', 'bellucciproduction',
  -- de la investigación
  'hormozi', 'leilahormozi', 'imangadzhi'
))
where slug = 'elenafontecha';
