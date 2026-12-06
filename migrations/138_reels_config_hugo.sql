-- HELM — Reels · Taller: En Forma con Hugo (enformaconhugo) no tenía fila en
-- helm_reels_config. Con ella, el Taller y el resto de Reels saben cuál es su
-- carpeta del autopublicador (~/auto-publicador/enformaconhugo). 25-nov-2026.
-- Sin automático (auto = false) y con el tope de siempre: solo da la carpeta.
insert into public.helm_reels_config (client_id, auto, tope_diario, carpeta)
select c.id, false, 20, 'enformaconhugo'
from public.clients c
where c.id = 'ead9087f-1982-4161-8bd7-bb4d66aa697a'
on conflict (client_id) do nothing;
