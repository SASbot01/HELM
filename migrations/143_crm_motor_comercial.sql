-- HELM — motor comercial del CRM (informe «CORE Portal vs HELM», 1-dic-2026).
--
-- 1) La próxima acción de cada lead («volver a llamar el martes a las 10»).
--    La escribe el panel al registrar una actividad guiada; de ella salen las
--    vistas «Para hoy» y la fecha en la tarjeta.
-- 2) Quién hizo el último cambio de etapa. El historial (crm_movimientos)
--    atribuía cada movimiento al dueño del pipeline POR NOMBRE: en un pipeline
--    que no se llama como nadie («School») todo salía «Sin comercial» (81
--    contactos trabajados sin autor en Admin. comercial). Ahora el panel manda
--    en el mismo cambio quién lo hace (actor_*) y el disparador lo usa; si no
--    viene, sigue el dueño del pipeline y, si tampoco, quien lleva el lead
--    (caller, setter, closer o responsable).
--
-- Idempotente: se puede pasar dos veces.

alter table public.crm_contacts add column if not exists proxima_accion    text;
alter table public.crm_contacts add column if not exists proxima_accion_at timestamptz;
alter table public.crm_contacts add column if not exists actor_id          uuid;
alter table public.crm_contacts add column if not exists actor_nombre      text;
alter table public.crm_contacts add column if not exists actor_at          timestamptz;

comment on column public.crm_contacts.proxima_accion is 'Qué toca hacer con el lead (lo escribe el registro de actividad del CRM).';
comment on column public.crm_contacts.proxima_accion_at is 'Cuándo toca la próxima acción. Vista «Para hoy» del CRM.';
comment on column public.crm_contacts.actor_id is 'helm_team.id de quien hizo el último cambio desde el panel (para atribuir el movimiento).';
comment on column public.crm_contacts.actor_at is 'Cuándo lo hizo: el disparador solo usa actor_* si cambió en ESTA escritura.';

create index if not exists crm_contacts_proxima_idx
  on public.crm_contacts (client_id, proxima_accion_at) where proxima_accion_at is not null;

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
  nombre_suelto text := null;
  quien text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;

  -- 1) Quien lo ha movido, si el panel lo dice en ESTA escritura (actor_at
  --    nuevo). Un cambio hecho después por el servidor (Stripe, un formulario)
  --    no trae actor_at nuevo y no hereda al último que tocó el lead.
  if new.actor_at is not null
     and (tg_op = 'INSERT' or new.actor_at is distinct from old.actor_at) then
    if new.actor_id is not null then
      select * into owner_row from helm_team
        where id = new.actor_id and client_id = new.client_id limit 1;
      owner_found := found;
    end if;
    if not owner_found and coalesce(new.actor_nombre, '') <> '' then
      select * into owner_row from helm_team
        where client_id = new.client_id and active
          and helm_norm_nombre(name) = helm_norm_nombre(new.actor_nombre)
        limit 1;
      owner_found := found;
      if not owner_found then nombre_suelto := new.actor_nombre; end if;
    end if;
  end if;

  -- 2) El dueño del pipeline (el miembro que se llama como él).
  if not owner_found and nombre_suelto is null then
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
  end if;

  -- 3) Quien lleva el lead: caller, setter, closer o responsable.
  if not owner_found and nombre_suelto is null then
    foreach quien in array array[new.assigned_cold_caller, new.assigned_setter, new.assigned_closer, new.assigned_to] loop
      continue when coalesce(quien, '') = '';
      select * into owner_row from helm_team
        where client_id = new.client_id and active
          and helm_norm_nombre(name) = helm_norm_nombre(quien)
        limit 1;
      owner_found := found;
      exit when owner_found;
    end loop;
  end if;

  insert into crm_movimientos (client_id, contact_id, contact_name, pipeline_id, person_id, person_name, de, a, amount)
  values (
    new.client_id, new.id, coalesce(new.name, ''), new.pipeline_id,
    case when owner_found then owner_row.id else null end,
    case when owner_found then owner_row.name else coalesce(nombre_suelto, pipe_name, '') end,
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

-- El panel escribe por PostgREST: sin esto no ve las columnas nuevas.
notify pgrst, 'reload schema';
