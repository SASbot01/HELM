-- HELM — Business Scaling (8-dic-2026): «El Método Business Scaling · por
-- Laurent Behot», el apartado de Conocimiento que va debajo de Onboarding.
--
-- El progreso de cada perfil NO necesita tabla: va en helm_onboarding con
-- form = 'scaling' (un documento jsonb por perfil, como los demás
-- formularios), y los entregables en helm_library con las etiquetas
-- 'scaling' y 'scaling:<clase>'. Aquí solo lo que no es de ningún perfil o
-- lo escriben dos personas distintas:
--
--   helm_scaling_material   → lo que Laurent pone en cada clase para TODOS:
--                             el audio y una nota. Solo lo escribe la
--                             plataforma (api/scaling.js).
--   helm_scaling_revisiones → «Pedir revisión a Laurent»: el alumno manda su
--                             entregable y Laurent lo aprueba o pide cambios.
--                             Tabla aparte y no dentro del documento del
--                             alumno: si fuera dentro, el siguiente
--                             autoguardado del alumno (con la copia que tenía
--                             abierta) borraría la respuesta de Laurent.
--
-- Ninguna de las dos pasa por la pasarela del panel (/api/db): solo por
-- api/scaling.js, con el servicio. Por eso no van en su lista blanca.

create table if not exists helm_scaling_material (
  clase        text primary key,                 -- '0.1', '1.5'… (src/helm/scaling/curso.js)
  audio_url    text not null default '',
  audio_path   text not null default '',          -- en el bucket 'helm', para borrarlo al cambiarlo
  audio_nombre text not null default '',
  nota         text not null default '',
  updated_at   timestamptz not null default now(),
  updated_by   text not null default ''
);

create table if not exists helm_scaling_revisiones (
  id                uuid primary key default gen_random_uuid(),
  client_id         uuid not null references clients(id) on delete cascade,
  clase             text not null,
  mensaje           text not null default '',     -- lo que el alumno le dice a Laurent
  entregable_titulo text not null default '',
  entregable_texto  text not null default '',     -- copia del entregable al pedirla
  estado            text not null default 'pendiente'
                    check (estado in ('pendiente', 'aprobada', 'cambios')),
  comentario        text not null default '',     -- la respuesta de Laurent
  pedida_por        text not null default '',
  revisada_por      text not null default '',
  revisada_at       timestamptz,
  created_at        timestamptz not null default now()
);

create index if not exists helm_scaling_revisiones_client_idx
  on helm_scaling_revisiones (client_id, clase, created_at desc);
create index if not exists helm_scaling_revisiones_pendientes_idx
  on helm_scaling_revisiones (created_at) where estado = 'pendiente';

-- Sin políticas para anon: con RLS encendida y sin política, solo el
-- servicio (api/scaling.js) las lee y escribe.
alter table helm_scaling_material enable row level security;
alter table helm_scaling_revisiones enable row level security;
