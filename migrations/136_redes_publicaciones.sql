-- HELM — publicaciones de los reels en X, YouTube, TikTok y LinkedIn.
--
-- Los tokens de cada red NO van aquí: viven en user_integrations (service = 'x',
-- 'youtube', 'tiktok' o 'linkedin'), como Instagram y Google.
--
-- Una fila = un vídeo en una red. Nace en «borrador» (con el texto ya adaptado a
-- la red), alguien con mando en el perfil la revisa y la «aprueba» (en TikTok,
-- eligiendo privacidad, interacciones y aviso comercial, y aceptando la Music
-- Usage Confirmation), y el publicador (scripts/redes-publica.mjs) la publica
-- cuando llega su hora.
--
-- Si viene de la cola de Reels (cola_id), el vídeo se lee de helm_reels_cola al
-- publicar: el publicador de Instagram lo mueve a publicado/ y la ruta cambia.

create table if not exists public.helm_redes_publicaciones (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid not null references public.clients(id) on delete cascade,
  red            text not null check (red in ('x', 'youtube', 'tiktok', 'linkedin')),
  cola_id        uuid references public.helm_reels_cola(id) on delete set null,
  video          text,                       -- ruta del minipc o URL pública (si no hay cola_id)
  caption        text not null default '',   -- el texto original (Instagram)
  texto          text not null default '',   -- el texto para esta red (X, TikTok, LinkedIn; descripción en YouTube)
  titulo         text,                       -- YouTube
  opciones       jsonb not null default '{}'::jsonb, -- TikTok: privacidad, comentarios, duo, stitch, comercial…; YouTube: privacidad
  estado         text not null default 'borrador'
                 check (estado in ('borrador', 'aprobado', 'publicando', 'publicado', 'dudoso', 'fallo', 'cancelado')),
  publicar_en    timestamptz,
  intentos       integer not null default 0,
  error          text,
  post_id        text,
  permalink      text,
  resultado      jsonb,                      -- lo que devolvió la red (p. ej. la privacidad real en YouTube)
  aprobado_por   text,
  aprobado_en    timestamptz,
  consentimiento jsonb,                      -- TikTok: qué aceptó, cuándo y desde qué IP
  publicado_en   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists helm_redes_pub_client_idx on public.helm_redes_publicaciones (client_id, created_at desc);
create index if not exists helm_redes_pub_pend_idx on public.helm_redes_publicaciones (estado, publicar_en);
-- Un mismo reel de la cola no se publica dos veces en la misma red.
create unique index if not exists helm_redes_pub_cola_uniq on public.helm_redes_publicaciones (cola_id, red)
  where cola_id is not null and estado <> 'cancelado';

alter table public.helm_redes_publicaciones enable row level security;
alter table public.helm_redes_publicaciones force row level security;
drop policy if exists helm_redes_pub_srv on public.helm_redes_publicaciones;
create policy helm_redes_pub_srv on public.helm_redes_publicaciones
  for all to service_role using (true) with check (true);

drop trigger if exists trg_helm_redes_pub_updated on public.helm_redes_publicaciones;
create trigger trg_helm_redes_pub_updated before update on public.helm_redes_publicaciones
  for each row execute function set_updated_at();
