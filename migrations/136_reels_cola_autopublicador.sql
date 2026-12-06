-- HELM — la cola de Reels recoge también lo que programa el auto-publicador
-- (los reels de prueba sueltos de ~/auto-publicador/<cliente>/reels-prueba/),
-- para que haya UNA sola cola, el tope diario lo cuente todo y salga en la
-- pestaña. 21-nov-2026.
alter table public.helm_reels_cola drop constraint if exists helm_reels_cola_origen_check;
alter table public.helm_reels_cola add constraint helm_reels_cola_origen_check
  check (origen in ('subido', 'ganador', 'variante', 'auto-publicador'));
