-- HELM — el historial de movimientos del CRM (Administración comercial).
--
-- Hasta ahora el CRM solo dejaba rastro de TRES etapas: helm_report_crm_event
-- apunta en `reports.events` el contacto que pasa a contactado, interesado o
-- venta, y nada más. Las demos (en preparación, enviada), el primer contacto,
-- la negociación y los descartes no quedaban en ningún sitio: solo se veía en
-- qué etapa está cada lead AHORA, no cuándo llegó ni quién lo movió.
--
-- Esta tabla guarda CADA cambio de etapa (y cada alta de lead) con su hora, de
-- qué etapa venía, a cuál fue y de quién es el pipeline. La lee solo
-- api/comercial.js, que exige mandar en el perfil (mandaEnPerfil): no está en
-- la lista blanca de la pasarela (api/_lib/pasarela.js → PANEL) y la RLS solo
-- deja pasar a la clave de servicio. Un comercial no puede leer los números de
-- sus compañeros por aquí.
--
-- El trigger de reports se queda como está (el Ranking y el Diario lo usan).

create table if not exists public.crm_movimientos (
  id           uuid primary key default gen_random_uuid(),
  client_id    uuid not null references public.clients(id) on delete cascade,
  contact_id   uuid references public.crm_contacts(id) on delete set null,
  contact_name text not null default '',
  pipeline_id  uuid references public.crm_pipelines(id) on delete set null,
  -- El comercial dueño del pipeline del lead (por nombre, como el trigger de
  -- reports). Vacío si el pipeline no es de nadie (p. ej. «Reserva»).
  person_id    uuid references public.helm_team(id) on delete set null,
  person_name  text not null default '',
  de           text,              -- etapa de la que viene (null en un alta)
  a            text not null,     -- etapa a la que va
  amount       numeric not null default 0,
  at           timestamptz not null default now(),
  -- 'trigger' = apuntado al moverse; 'reporte' = recuperado de reports.events
  -- (lo que había antes de esta tabla; sin etapa de origen).
  origen       text not null default 'trigger'
);

create index if not exists crm_movimientos_client_at_idx on public.crm_movimientos (client_id, at desc);
create index if not exists crm_movimientos_person_idx on public.crm_movimientos (person_id);
create index if not exists crm_movimientos_contact_idx on public.crm_movimientos (contact_id);

alter table public.crm_movimientos enable row level security;
alter table public.crm_movimientos force row level security;
drop policy if exists crm_movimientos_srv on public.crm_movimientos;
create policy crm_movimientos_srv on public.crm_movimientos
  to service_role using (true) with check (true);
revoke all on public.crm_movimientos from anon, authenticated;

comment on table public.crm_movimientos is
  'Cada cambio de etapa de un contacto del CRM, con su comercial. Solo la lee api/comercial.js (Administración comercial, solo quien manda en el perfil).';

create or replace function public.helm_crm_movimiento()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  pipe_name text;
  owner_row helm_team%rowtype;
  owner_found boolean := false;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;

  if new.pipeline_id is not null then
    select name into pipe_name from crm_pipelines where id = new.pipeline_id;
  else
    select name into pipe_name from crm_pipelines
      where client_id = new.client_id
      order by is_default desc, created_at asc limit 1;
  end if;

  if pipe_name is not null then
    select * into owner_row from helm_team
      where client_id = new.client_id and active
        and helm_norm_nombre(name) = helm_norm_nombre(pipe_name)
      limit 1;
    owner_found := found;
  end if;

  insert into crm_movimientos (client_id, contact_id, contact_name, pipeline_id, person_id, person_name, de, a, amount)
  values (
    new.client_id, new.id, coalesce(new.name, ''), new.pipeline_id,
    case when owner_found then owner_row.id else null end,
    case when owner_found then owner_row.name else coalesce(pipe_name, '') end,
    case when tg_op = 'UPDATE' then old.status else null end,
    coalesce(new.status, ''),
    coalesce(new.deal_value, 0)
  );
  return new;
exception when others then
  -- El historial nunca debe impedir guardar un contacto.
  raise warning '[helm_crm_movimiento] %', sqlerrm;
  return new;
end $$;

drop trigger if exists helm_crm_movimiento_trg on public.crm_contacts;
create trigger helm_crm_movimiento_trg
  after insert or update of status on public.crm_contacts
  for each row execute function public.helm_crm_movimiento();

-- Lo de antes: los eventos que ya guardó reports (contactado, interesado,
-- venta). Sin etapa de origen. Solo si la tabla está vacía de 'reporte', para
-- poder volver a pasar la migración sin duplicar.
insert into crm_movimientos (client_id, contact_id, contact_name, pipeline_id, person_id, person_name, de, a, amount, at, origen)
select r.client_id,
       c.id,
       coalesce(e->>'contact_name', ''),
       c.pipeline_id,
       r.person_id,
       coalesce(r.name, ''),
       null,
       coalesce(e->>'stage', e->>'tipo'),
       coalesce((e->>'amount')::numeric, 0),
       coalesce(((e->>'at')::timestamp at time zone 'Europe/Madrid'), r.date::timestamptz),
       'reporte'
  from reports r
  cross join lateral jsonb_array_elements(r.events) e
  left join crm_contacts c on c.id::text = e->>'contact_id'
 where r.source = 'evento'
   and jsonb_typeof(r.events) = 'array'
   and not exists (select 1 from crm_movimientos m where m.origen = 'reporte');
