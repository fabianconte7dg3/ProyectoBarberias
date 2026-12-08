-- ============================================================================
-- MIGRACIÓN 0030: Interruptor "Recibe reservas" por persona (usuarios.recibe_reservas)
-- ============================================================================
-- Permite deshabilitar la recepción de reservas en línea para empleados o
-- administradores sin desactivar su cuenta ni impedir que el personal les
-- asigne citas manualmente desde el panel.
-- Idempotente: seguro de re-correr.

BEGIN;

ALTER TABLE usuarios
  ADD COLUMN IF NOT EXISTS recibe_reservas BOOLEAN NOT NULL DEFAULT true;

COMMIT;

ALTER TYPE accion_audit ADD VALUE IF NOT EXISTS 'cambio_disponibilidad';
