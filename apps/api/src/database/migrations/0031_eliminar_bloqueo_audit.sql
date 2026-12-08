-- Fase 23: valor nuevo de accion_audit para registrar cuando el administrador
-- elimina un bloqueo o vacaciones de la agenda. Idempotente.

ALTER TYPE accion_audit ADD VALUE IF NOT EXISTS 'eliminar_bloqueo';
