-- HELM — Llamadas · Estudio de llamadas: las transcripciones de Fathom de cada
-- perfil, clasificadas en «equipo» o «venta» y con su análisis. 22-nov-2026.
--
-- Fathom se conecta por perfil y por usuario de Fathom (cada comercial puede
-- conectar su clave): la clave y el secreto del webhook viven en
-- user_integrations (service='fathom', una fila por cuenta, account_index
-- 0,1,2…). Aquí solo las llamadas.
--
-- Una grabación entra una vez por perfil (UNIQUE client_id, source,
-- external_id): el webhook y la importación manual pueden traer la misma y la
-- segunda actualiza la fila en vez de duplicarla. `webhook_id` guarda el último
-- aviso aplicado: si Fathom reintenta el mismo, no se vuelve a analizar.
--
-- Solo la toca el servidor (api/fathom.js y api/webhook/fathom.js): RLS forzada
-- y nada para anon/authenticated, como las demás tablas recientes. No está en
-- la lista PANEL de la pasarela a propósito.
create table if not exists public.helm_call_transcripts (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  source text not null default 'fathom',
  external_id text not null,                       -- recording_id de Fathom
  cuenta int not null default 0,                   -- account_index de user_integrations
  call_id uuid references public.helm_calls(id) on delete set null,
  tipo text not null check (tipo in ('equipo', 'venta')),
  tipo_manual boolean not null default false,      -- si alguien lo cambió a mano, no se pisa
  title text,
  starts_at timestamptz,
  ends_at timestamptz,
  duracion_seg int,
  recorded_by jsonb,
  invitees jsonb not null default '[]'::jsonb,
  url text,
  share_url text,
  meeting_url text,
  language text,
  transcript jsonb not null default '[]'::jsonb,
  summary_md text,
  action_items jsonb not null default '[]'::jsonb,
  analisis jsonb,
  analisis_estado text not null default 'pendiente' check (analisis_estado in ('pendiente', 'hecho', 'error')),
  analisis_error text,
  analizado_en timestamptz,
  contact_id uuid references public.crm_contacts(id) on delete set null,
  webhook_id text,
  raw jsonb,                                       -- la reunión sin transcript, para depurar
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists helm_call_transcripts_uq
  on public.helm_call_transcripts (client_id, source, external_id);
create index if not exists helm_call_transcripts_tipo_idx
  on public.helm_call_transcripts (client_id, tipo, starts_at desc);
create index if not exists helm_call_transcripts_call_idx
  on public.helm_call_transcripts (call_id) where call_id is not null;
create index if not exists helm_call_transcripts_pend_idx
  on public.helm_call_transcripts (client_id, analisis_estado) where analisis_estado <> 'hecho';

alter table public.helm_call_transcripts enable row level security;
alter table public.helm_call_transcripts force row level security;
drop policy if exists helm_call_transcripts_srv on public.helm_call_transcripts;
create policy helm_call_transcripts_srv on public.helm_call_transcripts to service_role using (true) with check (true);
revoke all on public.helm_call_transcripts from anon, authenticated;
grant all on public.helm_call_transcripts to service_role;

-- Las cuentas de Fathom van con member_id NULL, y la UNIQUE de user_integrations
-- (client_id, member_id, service, account_index) no para dos NULL iguales: dos
-- «Conectar» a la vez podían quedarse con el mismo número de cuenta (y el
-- webhook y el «Desconectar» de esa cuenta fallarían). Este índice parcial sí.
create unique index if not exists user_integrations_fathom_cuenta_uq
  on public.user_integrations (client_id, account_index)
  where service = 'fathom' and member_id is null;
