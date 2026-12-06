-- HELM — Reels · Recursos: encargos de reels a montar en el minipc (fotos y
-- vídeos subidos + el reel de referencia). 22-nov-2026.
create table if not exists public.helm_reels_recursos (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  enlace text not null,
  nota text not null default '',
  archivos jsonb not null default '[]'::jsonb,
  carpeta text,
  estado text not null default 'subiendo' check (estado in ('subiendo', 'referencia', 'listo', 'sin_referencia', 'error')),
  referencia jsonb,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists helm_reels_recursos_client_idx on public.helm_reels_recursos (client_id, created_at desc);
alter table public.helm_reels_recursos enable row level security;
alter table public.helm_reels_recursos force row level security;
drop policy if exists helm_reels_recursos_srv on public.helm_reels_recursos;
create policy helm_reels_recursos_srv on public.helm_reels_recursos to service_role using (true) with check (true);
revoke all on public.helm_reels_recursos from anon, authenticated;
