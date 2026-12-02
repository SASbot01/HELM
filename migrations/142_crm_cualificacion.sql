-- 142 · Semáforo de cualificación en los leads del CRM
--
-- Lo pidió Nico, cold caller de WebSeller: después de llamar marca el lead en
-- rojo (no cualificado), amarillo (dudoso) o verde (cualificado) desde la ficha,
-- y lo ve como un punto de color en la tarjeta del pipeline. Sin marcar = null.
-- El panel lo escribe por la pasarela (/api/db → PostgREST): por eso el
-- «reload schema» del final, que si no la columna nueva no se ve hasta
-- reiniciar PostgREST.
--
-- Idempotente: se puede pasar dos veces.

alter table public.crm_contacts
  add column if not exists cualificacion text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'crm_contacts_cualificacion_chk'
      and conrelid = 'public.crm_contacts'::regclass
  ) then
    alter table public.crm_contacts
      add constraint crm_contacts_cualificacion_chk
      check (cualificacion is null or cualificacion in ('rojo', 'amarillo', 'verde'));
  end if;
end $$;

comment on column public.crm_contacts.cualificacion is
  'Semáforo de cualificación tras la llamada: rojo | amarillo | verde (null = sin marcar).';

notify pgrst, 'reload schema';
