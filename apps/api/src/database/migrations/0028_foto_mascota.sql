-- ============================================================================
-- MIGRACIÓN 0028: Foto de la mascota (pacientes_fotos, solo veterinaria)
-- ============================================================================
-- Idempotente: seguro de re-correr. Tabla aparte para no engordar pacientes.

BEGIN;

CREATE TABLE IF NOT EXISTS pacientes_fotos (
  paciente_id UUID PRIMARY KEY REFERENCES pacientes(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES barberias(id) ON DELETE CASCADE,
  imagen BYTEA NOT NULL CHECK (octet_length(imagen) <= 307200),
  subido_por UUID REFERENCES usuarios(id),
  actualizado_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pacientes_fotos_tenant
  ON pacientes_fotos(tenant_id);

ALTER TABLE pacientes_fotos ENABLE ROW LEVEL SECURITY;
ALTER TABLE pacientes_fotos FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_pacientes_fotos ON pacientes_fotos;
CREATE POLICY tenant_isolation_pacientes_fotos ON pacientes_fotos
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON pacientes_fotos TO app_user;

COMMIT;
