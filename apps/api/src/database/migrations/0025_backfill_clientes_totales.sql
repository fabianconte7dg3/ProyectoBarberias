-- Rellena total_asistencias y total_gastado en clientes a partir de transacciones
-- completadas ya existentes (individuales y grupales), respetando tenant_id y sin
-- duplicar líneas de combos ni contar pagos Yappy aún no completados.
-- Idempotente mediante GREATEST para preservar también importaciones históricas sin tx.
WITH resumen_individual AS (
  SELECT
    c.tenant_id,
    c.cliente_id,
    COUNT(DISTINCT c.id)::integer AS asistencias,
    COALESCE(SUM(t.total_facturado), 0)::numeric(12, 2) AS gastado
  FROM transacciones t
  INNER JOIN citas c ON c.id = t.cita_id AND c.tenant_id = t.tenant_id
  WHERE t.cita_id IS NOT NULL
    AND c.cliente_id IS NOT NULL
    AND c.estado = 'completada'
  GROUP BY c.tenant_id, c.cliente_id
),
resumen_grupal AS (
  SELECT
    c.tenant_id,
    c.cliente_id,
    COUNT(DISTINCT c.id)::integer AS asistencias,
    COALESCE(SUM(dt.subtotal), 0)::numeric(12, 2) AS gastado
  FROM transacciones t
  INNER JOIN detalles_transaccion dt ON dt.transaccion_id = t.id AND dt.tenant_id = t.tenant_id
  INNER JOIN citas c ON c.id = dt.cita_id AND c.tenant_id = t.tenant_id
  WHERE t.cita_id IS NULL
    AND t.grupo_reserva_id IS NOT NULL
    AND c.cliente_id IS NOT NULL
    AND c.estado = 'completada'
  GROUP BY c.tenant_id, c.cliente_id
),
totales_tx AS (
  SELECT
    tenant_id,
    cliente_id,
    SUM(asistencias)::integer AS total_asistencias,
    SUM(gastado)::numeric(12, 2) AS total_gastado
  FROM (
    SELECT * FROM resumen_individual
    UNION ALL
    SELECT * FROM resumen_grupal
  ) combined
  GROUP BY tenant_id, cliente_id
)
UPDATE clientes cl
SET
  total_asistencias = GREATEST(cl.total_asistencias, tt.total_asistencias),
  total_gastado = GREATEST(cl.total_gastado, tt.total_gastado)
FROM totales_tx tt
WHERE cl.id = tt.cliente_id
  AND cl.tenant_id = tt.tenant_id;
