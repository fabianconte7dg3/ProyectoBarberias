-- ============================================================================
-- MIGRACIÓN 0032: Número de expediente por negocio en pacientes
-- ============================================================================
-- Idempotente: seguro de re-correr (incluyendo deploys sobre bases ya en uso).
-- Ver Fase 25 de docs/plan.md.

BEGIN;

-- 1. Columna en pacientes (nullable temporalmente para permitir backfill seguro)
ALTER TABLE pacientes
  ADD COLUMN IF NOT EXISTS numero_expediente INTEGER;

-- 2. Tabla contador por negocio (aislada: sin permisos directos para app_user
--    y con RLS forzado como defensa en profundidad).
CREATE TABLE IF NOT EXISTS pacientes_expediente_contadores (
  tenant_id UUID PRIMARY KEY REFERENCES barberias(id) ON DELETE CASCADE,
  ultimo_numero INTEGER NOT NULL DEFAULT 0 CHECK (ultimo_numero >= 0)
);

REVOKE ALL ON TABLE pacientes_expediente_contadores FROM PUBLIC, app_user;
ALTER TABLE pacientes_expediente_contadores ENABLE ROW LEVEL SECURITY;
ALTER TABLE pacientes_expediente_contadores FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_pacientes_expediente_contadores
  ON pacientes_expediente_contadores;
CREATE POLICY tenant_isolation_pacientes_expediente_contadores
  ON pacientes_expediente_contadores
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

-- 3. Backfill idempotente para mascotas existentes sin numero_expediente,
--    en orden de created_at (desempate por id) dentro de cada negocio.
DROP TRIGGER IF EXISTS trg_pacientes_bloquear_numero_expediente ON pacientes;

WITH base_por_tenant AS (
  SELECT
    p.tenant_id,
    GREATEST(
      COALESCE(MAX(p.numero_expediente), 0),
      COALESCE(
        (
          SELECT c.ultimo_numero
          FROM pacientes_expediente_contadores c
          WHERE c.tenant_id = p.tenant_id
        ),
        0
      )
    ) AS base
  FROM pacientes p
  GROUP BY p.tenant_id
),
numerados AS (
  SELECT
    p.id,
    b.base + ROW_NUMBER() OVER (
      PARTITION BY p.tenant_id
      ORDER BY p.created_at ASC, p.id ASC
    ) AS asignado
  FROM pacientes p
  JOIN base_por_tenant b ON b.tenant_id = p.tenant_id
  WHERE p.numero_expediente IS NULL
)
UPDATE pacientes p
SET numero_expediente = n.asignado
FROM numerados n
WHERE p.id = n.id
  AND p.numero_expediente IS NULL;

-- Dejar el contador al día sin retroceder nunca si ya tenía un valor mayor.
INSERT INTO pacientes_expediente_contadores (tenant_id, ultimo_numero)
SELECT tenant_id, MAX(numero_expediente)
FROM pacientes
WHERE numero_expediente IS NOT NULL
GROUP BY tenant_id
ON CONFLICT (tenant_id) DO UPDATE
  SET ultimo_numero = GREATEST(
    pacientes_expediente_contadores.ultimo_numero,
    EXCLUDED.ultimo_numero
  );

-- 4. Exigir NOT NULL e índice único por negocio
ALTER TABLE pacientes
  ALTER COLUMN numero_expediente SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_pacientes_tenant_numero_expediente
  ON pacientes(tenant_id, numero_expediente);

-- 5. Función y trigger BEFORE INSERT: asigna siempre el siguiente número
--    de forma atómica por negocio; la aplicación no puede fijarlo.
CREATE OR REPLACE FUNCTION pacientes_asignar_numero_expediente()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_siguiente INTEGER;
BEGIN
  IF NEW.tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id es obligatorio para asignar numero_expediente';
  END IF;

  INSERT INTO pacientes_expediente_contadores (tenant_id, ultimo_numero)
  VALUES (NEW.tenant_id, 1)
  ON CONFLICT (tenant_id) DO UPDATE
    SET ultimo_numero = pacientes_expediente_contadores.ultimo_numero + 1
  RETURNING ultimo_numero INTO v_siguiente;

  NEW.numero_expediente := v_siguiente;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION pacientes_asignar_numero_expediente() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_pacientes_asignar_numero_expediente ON pacientes;
CREATE TRIGGER trg_pacientes_asignar_numero_expediente
  BEFORE INSERT ON pacientes
  FOR EACH ROW
  EXECUTE FUNCTION pacientes_asignar_numero_expediente();

-- 6. Inmutabilidad en UPDATE: la aplicación no puede cambiar numero_expediente
CREATE OR REPLACE FUNCTION pacientes_bloquear_cambio_numero_expediente()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.numero_expediente IS DISTINCT FROM OLD.numero_expediente THEN
    RAISE EXCEPTION 'numero_expediente es inmutable y no puede modificarse'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION pacientes_bloquear_cambio_numero_expediente() FROM PUBLIC;

CREATE TRIGGER trg_pacientes_bloquear_numero_expediente
  BEFORE UPDATE ON pacientes
  FOR EACH ROW
  EXECUTE FUNCTION pacientes_bloquear_cambio_numero_expediente();

COMMIT;
