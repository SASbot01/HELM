-- 139 · Valor por lead de cada perfil
--
-- Cada lead nuevo del CRM de un perfil entra con el «Valor potencial (€)» que ese
-- perfil tenga fijado en clients.config.crm_valor_lead. Vale para cualquier vía
-- de entrada (landings, formularios, alta a mano, Telegram, setter, imports…),
-- porque lo pone la base al insertar y no cada endpoint por su cuenta.
--
-- Reglas:
--   · Solo al CREAR el contacto. A quien ya estaba no se le toca: el equipo
--     puede haber cambiado su valor a mano.
--   · Solo si entra sin valor (null o 0). Si la vía trae un importe real (un
--     pago de Stripe, por ejemplo), manda ese.
--   · Si el perfil no tiene crm_valor_lead, o no es un número > 0, no hace nada.
--
-- Silvestre AI: 1.500 € por lead (Alex, 30-nov-2026). Para cambiar la cifra:
--   update clients set config = coalesce(config, '{}') || '{"crm_valor_lead": 2000}'
--   where slug = 'silvestre';
-- Para quitarla: config - 'crm_valor_lead'.

create or replace function public.crm_valor_lead_por_defecto()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_txt text;
  v numeric;
begin
  if coalesce(new.deal_value, 0) = 0 and new.client_id is not null then
    select config->>'crm_valor_lead' into v_txt from clients where id = new.client_id;
    -- Un valor raro en la config no puede tumbar el alta del lead.
    if v_txt ~ '^[0-9]{1,9}(\.[0-9]{1,2})?$' then
      v := v_txt::numeric;
      if v > 0 then
        new.deal_value := v;
      end if;
    end if;
  end if;
  return new;
end
$$;

drop trigger if exists crm_valor_lead_trg on public.crm_contacts;
create trigger crm_valor_lead_trg
  before insert on public.crm_contacts
  for each row execute function public.crm_valor_lead_por_defecto();

update public.clients
   set config = coalesce(config, '{}'::jsonb) || '{"crm_valor_lead": 1500}'::jsonb
 where slug = 'silvestre';
