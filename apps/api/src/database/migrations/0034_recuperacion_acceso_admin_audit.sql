-- Fase 29: valor nuevo de accion_audit para registrar la generación y el uso del
-- enlace con el que el dueño pone una contraseña nueva. Idempotente.

ALTER TYPE accion_audit ADD VALUE IF NOT EXISTS 'recuperacion_acceso_admin';
