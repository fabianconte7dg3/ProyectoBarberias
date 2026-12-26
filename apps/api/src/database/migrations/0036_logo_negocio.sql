-- ============================================================================
-- MIGRACIÓN 0036: Logo del negocio como archivo (barberias_logos)
-- ============================================================================
-- Idempotente: seguro de re-correr. Tabla aparte (1:1 con barberias) para no
-- cargar el binario en las lecturas normales del negocio. La lectura pública
-- (sin sesión) pasa por una función SECURITY DEFINER que resuelve el negocio
-- por slug y devuelve solo imagen, tipo y fecha.

BEGIN;

CREATE TABLE IF NOT EXISTS barberias_logos (
  tenant_id UUID PRIMARY KEY REFERENCES barberias(id) ON DELETE CASCADE,
  imagen BYTEA NOT NULL CHECK (octet_length(imagen) <= 307200),
  tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('image/jpeg', 'image/png')),
  subido_por UUID REFERENCES usuarios(id),
  actualizado_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE barberias_logos ENABLE ROW LEVEL SECURITY;
ALTER TABLE barberias_logos FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_barberias_logos ON barberias_logos;
CREATE POLICY tenant_isolation_barberias_logos ON barberias_logos
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON barberias_logos TO app_user;

-- Lectura pública por slug, sin contexto de tenant (mismo criterio que
-- auth_get_tenant_by_slug: no filtra por estado, el perfil público ya lo resuelve así).
CREATE OR REPLACE FUNCTION logo_negocio_publico(p_slug VARCHAR)
RETURNS TABLE (imagen BYTEA, tipo VARCHAR, actualizado_at TIMESTAMPTZ)
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT l.imagen, l.tipo, l.actualizado_at
  FROM barberias b
  JOIN barberias_logos l ON l.tenant_id = b.id
  WHERE b.slug = p_slug;
END;
$$ LANGUAGE plpgsql;

REVOKE EXECUTE ON FUNCTION logo_negocio_publico(VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION logo_negocio_publico(VARCHAR) TO app_user;

COMMIT;
