-- HELM — Setter de Instagram: chats de ejemplo de cada perfil y la guía de
-- estilo que Claude saca de ellos (entra en cada respuesta). 21-nov-2026.
alter table public.helm_setter_ig add column if not exists ejemplos text not null default '';
alter table public.helm_setter_ig add column if not exists estilo text not null default '';
alter table public.helm_setter_ig add column if not exists estilo_en timestamptz;
