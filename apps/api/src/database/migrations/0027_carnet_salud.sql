-- ============================================================================
-- MIGRACIÓN 0027: Carnet de salud veterinario (pacientes.carnet_token + registros_salud)
-- ============================================================================
-- Idempotente: seguro de re-correr.

BEGIN;

-- 1. Enlace público del carnet por mascota (token opaco nullable, único)
ALTER TABLE pacientes
  ADD COLUMN IF NOT EXISTS carnet_token VARCHAR(64);

CREATE UNIQUE INDEX IF NOT EXISTS idx_pacientes_carnet_token
  ON pacientes(carnet_token);

-- 2. Tabla registros_salud: vacunas, desparasitaciones y controles (peso/temperatura)
CREATE TABLE IF NOT EXISTS registros_salud (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES barberias(id) ON DELETE CASCADE,
  paciente_id UUID NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('vacuna', 'desparasitacion', 'control')),
  fecha DATE NOT NULL,
  nombre VARCHAR(150),
  lote VARCHAR(60),
  fecha_caducidad DATE,
  peso_lb NUMERIC(6, 2),
  temperatura_c NUMERIC(4, 1),
  proxima_dosis DATE,
  notas VARCHAR(1000),
  externo BOOLEAN NOT NULL DEFAULT false,
  empleado_id UUID NOT NULL REFERENCES usuarios(id),
  aviso_enviado_at TIMESTAMPTZ,
  anulado_at TIMESTAMPTZ,
  anulado_por UUID REFERENCES usuarios(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_registros_salud_tenant_paciente
  ON registros_salud(tenant_id, paciente_id);

CREATE INDEX IF NOT EXISTS idx_registros_salud_tenant_proxima
  ON registros_salud(tenant_id, proxima_dosis);

ALTER TABLE registros_salud ENABLE ROW LEVEL SECURITY;
ALTER TABLE registros_salud FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_registros_salud ON registros_salud;
CREATE POLICY tenant_isolation_registros_salud ON registros_salud
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

-- Solo lectura, inserción y actualización puntual de aviso/anulación. Sin DELETE.
REVOKE ALL ON registros_salud FROM app_user;
GRANT SELECT, INSERT ON registros_salud TO app_user;
GRANT UPDATE (aviso_enviado_at, anulado_at, anulado_por) ON registros_salud TO app_user;

COMMIT;
