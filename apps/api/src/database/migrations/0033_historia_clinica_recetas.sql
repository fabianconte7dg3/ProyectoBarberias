-- ============================================================================
-- MIGRACIÓN 0033: Historia clínica veterinaria — consulta sin cita y recetas
-- ============================================================================
-- Idempotente: seguro de re-correr (incluyendo deploys sobre bases ya en uso).
-- Ver Fase 28 de docs/plan.md.

-- Fuera de la transacción: un valor nuevo de enum no puede usarse en la misma.
ALTER TYPE accion_audit ADD VALUE IF NOT EXISTS 'anular_receta';

BEGIN;

-- 1. La consulta puede registrarse sin cita y guarda el motivo.
ALTER TABLE notas_clinicas ALTER COLUMN cita_id DROP NOT NULL;
ALTER TABLE notas_clinicas ADD COLUMN IF NOT EXISTS motivo TEXT;

-- Historial append-only: se reafirma que app_user no edita ni borra notas.
REVOKE ALL ON notas_clinicas FROM app_user;
GRANT SELECT, INSERT ON notas_clinicas TO app_user;

-- 2. Número de idoneidad del profesional (sale en la receta).
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS registro_profesional VARCHAR(60);

-- 3. Recetas: se anulan, no se editan ni se borran.
CREATE TABLE IF NOT EXISTS recetas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES barberias(id) ON DELETE CASCADE,
  paciente_id UUID NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  nota_id UUID REFERENCES notas_clinicas(id) ON DELETE SET NULL,
  empleado_id UUID NOT NULL REFERENCES usuarios(id), -- autor
  fecha DATE NOT NULL,
  medicamentos JSONB NOT NULL CHECK (
    CASE WHEN jsonb_typeof(medicamentos) = 'array'
      THEN jsonb_array_length(medicamentos) BETWEEN 1 AND 20
      ELSE false
    END
  ),
  indicaciones VARCHAR(2000),
  anulada_at TIMESTAMPTZ,
  anulada_por UUID REFERENCES usuarios(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_recetas_tenant_paciente
  ON recetas(tenant_id, paciente_id);

ALTER TABLE recetas ENABLE ROW LEVEL SECURITY;
ALTER TABLE recetas FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_recetas ON recetas;
CREATE POLICY tenant_isolation_recetas ON recetas
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

-- El único UPDATE posible es anular una receta vigente (no se puede "desanular").
DROP POLICY IF EXISTS recetas_solo_anular ON recetas;
CREATE POLICY recetas_solo_anular ON recetas AS RESTRICTIVE FOR UPDATE
  USING (anulada_at IS NULL)
  WITH CHECK (anulada_at IS NOT NULL AND anulada_por IS NOT NULL);

REVOKE ALL ON recetas FROM app_user;
GRANT SELECT, INSERT ON recetas TO app_user;
GRANT UPDATE (anulada_at, anulada_por) ON recetas TO app_user;

COMMIT;
