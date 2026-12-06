-- HELM — sección Reels (publicar, pasar a prueba, variantes programadas) y
-- estudio de anuncios de la Ads Library. 21-nov-2026.
-- Solo las leen y escriben api/reels.js, api/ads-library.js y
-- scripts/reels-ciclo.mjs con la clave de servicio.

-- Cómo trabaja la sección Reels en cada perfil.
create table if not exists public.helm_reels_config (
  client_id uuid primary key references public.clients(id) on delete cascade,
  -- El ciclo automático: detectar ganadores, pasarlos a prueba, sacar 5
  -- variantes de los reels de prueba que funcionan y programarlas.
  auto boolean not null default false,
  -- Lo más que HELM publica en un día en la cuenta (Instagram corta en 50).
  tope_diario integer not null default 20 check (tope_diario between 1 and 45),
  -- La carpeta del cliente dentro de ~/auto-publicador (DDC, silvestre.ai…).
  carpeta text,
  updated_at timestamptz not null default now()
);

-- La cola de publicación: cada reel que HELM publica o va a publicar.
create table if not exists public.helm_reels_cola (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  -- subido: lo sube alguien desde HELM · ganador: un reel normal que superó la
  -- mediana y pasa a prueba · variante: una de las 5 de un reel de prueba que funciona.
  origen text not null check (origen in ('subido', 'ganador', 'variante')),
  padre_id uuid references public.helm_reels_cola(id) on delete set null,
  media_origen text,             -- el reel de Instagram del que sale (ganador)
  generacion integer not null default 0,
  carpeta text,                  -- la carpeta del reel en el minipc
  video text not null,           -- ruta del MP4 a publicar
  caption text not null default '',
  trial boolean not null default true,
  publicar_en timestamptz not null default now(),
  estado text not null default 'pendiente'
    check (estado in ('pendiente', 'publicando', 'publicado', 'dudoso', 'fallo', 'cancelado')),
  intentos integer not null default 0,
  error text,
  media_id text,
  permalink text,
  publicado_en timestamptz,
  metricas jsonb,
  metricas_en timestamptz,
  funciona boolean,              -- superó la mediana de los reels de prueba del perfil
  variantes_hechas boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists helm_reels_cola_pend_idx on public.helm_reels_cola (estado, publicar_en);
create index if not exists helm_reels_cola_client_idx on public.helm_reels_cola (client_id, created_at desc);
create unique index if not exists helm_reels_cola_ganador_uniq on public.helm_reels_cola (client_id, media_origen) where origen = 'ganador';

-- Estudios de anuncios de la Ads Library, cada uno de un cliente.
create table if not exists public.helm_ads_estudios (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  url text not null,
  ad_archive_id text,
  anuncio jsonb,                 -- lo que se cargó del anuncio (anunciante, textos, creatividades)
  estudio jsonb,                 -- el estudio (gancho, oferta, ángulo, formato, qué copiar…)
  estado text not null default 'cargando' check (estado in ('cargando', 'estudiando', 'listo', 'error')),
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists helm_ads_estudios_client_idx on public.helm_ads_estudios (client_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['helm_reels_config', 'helm_reels_cola', 'helm_ads_estudios'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_srv', t);
    execute format('create policy %I on public.%I to service_role using (true) with check (true)', t || '_srv', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Las carpetas de ~/auto-publicador de los perfiles que ya tienen una.
insert into public.helm_reels_config (client_id, carpeta)
select c.id, v.carpeta from public.clients c
join (values ('silvestre', 'silvestre.ai'), ('detras-de-camra', 'DDC'),
             ('alfonsocabrera-ofm', 'alfonso cabrera'), ('elenafontecha', 'elenafontecha')) v(slug, carpeta)
  on v.slug = c.slug
on conflict (client_id) do nothing;
