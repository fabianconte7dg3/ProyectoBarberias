-- ============================================================================
-- MIGRACIÓN 0029: Horario semanal del local (horarios_local)
-- ============================================================================
-- Guarda la plantilla semanal base del negocio. Un empleado sin filas propias
-- en `horarios` hereda este horario; si tiene alguna fila propia, manda la suya.
-- Idempotente: seguro de re-correr.

BEGIN;

CREATE TABLE IF NOT EXISTS horarios_local (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES barberias(id) ON DELETE CASCADE,
  dia_semana dia_semana NOT NULL,
  hora_inicio TIME NOT NULL,
  hora_fin TIME NOT NULL,
  hora_almuerzo_inicio TIME,
  hora_almuerzo_fin TIME,
  activo BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT uq_horarios_local_tenant_dia UNIQUE (tenant_id, dia_semana)
);

CREATE INDEX IF NOT EXISTS idx_horarios_local_tenant
  ON horarios_local(tenant_id);

ALTER TABLE horarios_local ENABLE ROW LEVEL SECURITY;
ALTER TABLE horarios_local FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_horarios_local ON horarios_local;
CREATE POLICY tenant_isolation_horarios_local ON horarios_local
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON horarios_local TO app_user;

COMMIT;
