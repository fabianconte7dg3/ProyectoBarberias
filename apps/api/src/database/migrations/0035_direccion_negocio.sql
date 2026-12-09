-- ============================================================================
-- MIGRACIÓN 0035: Dirección opcional del negocio (barberias.direccion)
-- ============================================================================
-- Se imprime bajo el nombre del negocio en la receta. Es opcional y solo la
-- ve el personal autenticado (no se expone en rutas públicas ni en el carnet).
-- Idempotente: seguro de re-correr.

BEGIN;

ALTER TABLE barberias
  ADD COLUMN IF NOT EXISTS direccion VARCHAR(200);

COMMIT;
