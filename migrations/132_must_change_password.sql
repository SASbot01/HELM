-- 132_must_change_password.sql
-- Forzar cambio de contraseña al primer login.
--
-- Imita el patrón de `guide_seen`: la columna la lee api/admin.js en el login
-- y la expone en el usuario como `mustChangePassword`; el frontend
-- (HelmApp.jsx) bloquea el panel con un modal hasta que el usuario pone una
-- contraseña nueva, y api/users.js (POST ?action=change-password) la deja en
-- false al guardar la nueva clave. Additiva e idempotente.

ALTER TABLE public.team
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;
