-- ============================================================================
-- MIGRACIÓN 0026: Distribución dinámica de planes en get_platform_business_metrics()
-- ============================================================================
-- Hasta ahora get_platform_business_metrics() solo contaba 'basico' y 'premium'
-- ignorando los demás planes reales de la tabla `planes` (como 'independiente' y 'pro').
-- Se agrega `distribucion_planes JSONB` con todos los planes activos/en uso,
-- conservando `plan_basico_count` y `plan_premium_count` por compatibilidad.
-- Idempotente: seguro de re-correr.

DROP FUNCTION IF EXISTS get_platform_business_metrics();

CREATE OR REPLACE FUNCTION get_platform_business_metrics()
RETURNS TABLE (
    barberias_nuevas_mes BIGINT,
    barberias_nuevas_semana BIGINT,
    canceladas_mes BIGINT,
    plan_basico_count BIGINT,
    plan_premium_count BIGINT,
    distribucion_planes JSONB,
    barberias_en_riesgo JSONB
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_nuevas_mes BIGINT;
    v_nuevas_semana BIGINT;
    v_canceladas_mes BIGINT;
    v_basico BIGINT;
    v_premium BIGINT;
    v_distribucion_planes JSONB;
    v_riesgo JSONB;
BEGIN
    -- Nuevas del mes
    SELECT COUNT(*)::BIGINT INTO v_nuevas_mes
    FROM barberias
    WHERE created_at >= date_trunc('month', CURRENT_DATE);

    -- Nuevas de la semana
    SELECT COUNT(*)::BIGINT INTO v_nuevas_semana
    FROM barberias
    WHERE created_at >= date_trunc('week', CURRENT_DATE);

    -- Canceladas del mes
    SELECT COUNT(*)::BIGINT INTO v_canceladas_mes
    FROM barberias
    WHERE estado = 'cancelado' AND created_at >= date_trunc('month', CURRENT_DATE);

    -- Conteo legado por plan (compatibilidad)
    SELECT COUNT(*)::BIGINT INTO v_basico
    FROM barberias
    WHERE COALESCE(NULLIF(plan_id, ''), plan_suscripcion::text) = 'basico'
      AND estado = 'activo';

    SELECT COUNT(*)::BIGINT INTO v_premium
    FROM barberias
    WHERE COALESCE(NULLIF(plan_id, ''), plan_suscripcion::text) = 'premium'
      AND estado = 'activo';

    -- Distribución dinámica sobre todos los planes existentes/en uso
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'planId', plan_row.id,
                'nombre', plan_row.nombre,
                'cantidad', plan_row.cantidad
            )
            ORDER BY plan_row.orden, plan_row.id
        ),
        '[]'::jsonb
    )
    INTO v_distribucion_planes
    FROM (
        SELECT
            p.id,
            p.nombre,
            p.precio_mensual AS orden,
            COUNT(b.id)::BIGINT AS cantidad
        FROM planes p
        LEFT JOIN barberias b
          ON COALESCE(NULLIF(b.plan_id, ''), b.plan_suscripcion::text) = p.id
         AND b.estado = 'activo'
        WHERE p.activo = true
           OR EXISTS (
               SELECT 1
               FROM barberias b2
               WHERE COALESCE(NULLIF(b2.plan_id, ''), b2.plan_suscripcion::text) = p.id
                 AND b2.estado = 'activo'
           )
        GROUP BY p.id, p.nombre, p.precio_mensual

        UNION ALL

        SELECT
            plan_desconocido.id,
            CASE
                WHEN plan_desconocido.id = 'sin_plan' THEN 'Sin plan'
                ELSE INITCAP(plan_desconocido.id)
            END AS nombre,
            999999::numeric AS orden,
            COUNT(*)::BIGINT AS cantidad
        FROM (
            SELECT
                COALESCE(NULLIF(b.plan_id, ''), b.plan_suscripcion::text, 'sin_plan') AS id
            FROM barberias b
            WHERE b.estado = 'activo'
              AND NOT EXISTS (
                  SELECT 1
                  FROM planes p
                  WHERE p.id = COALESCE(NULLIF(b.plan_id, ''), b.plan_suscripcion::text)
              )
        ) plan_desconocido
        GROUP BY plan_desconocido.id
    ) plan_row;

    -- Barberías en riesgo: inactivas > 7 días o con WhatsApp desconectado/suspendido
    SELECT COALESCE(jsonb_agg(r), '[]'::jsonb) INTO v_riesgo
    FROM (
        SELECT
            b.id,
            b.nombre_comercial AS "nombreComercial",
            b.slug,
            b.estado,
            COALESCE(w.estado, 'desconectado') AS "estadoWhatsapp",
            MAX(c.created_at) AS "ultimaCitaAt",
            CASE
                WHEN COALESCE(w.estado, 'desconectado') IN ('desconectado', 'suspendido') THEN 'WhatsApp desconectado'
                WHEN MAX(c.created_at) IS NULL THEN 'Sin citas registradas'
                WHEN MAX(c.created_at) < NOW() - INTERVAL '7 days' THEN 'Sin actividad en > 7 días'
                ELSE 'Inactividad'
            END AS "motivoRiesgo"
        FROM barberias b
        LEFT JOIN whatsapp_config w ON w.tenant_id = b.id
        LEFT JOIN citas c ON c.tenant_id = b.id
        WHERE b.estado = 'activo' AND b.bloqueado_por_plataforma = false
        GROUP BY b.id, b.nombre_comercial, b.slug, b.estado, w.estado
        HAVING
            COALESCE(w.estado, 'desconectado') IN ('desconectado', 'suspendido')
            OR MAX(c.created_at) IS NULL
            OR MAX(c.created_at) < NOW() - INTERVAL '7 days'
        ORDER BY
            CASE
                WHEN MAX(c.created_at) < NOW() - INTERVAL '7 days' THEN 1
                WHEN COALESCE(w.estado, 'desconectado') IN ('desconectado', 'suspendido') THEN 2
                ELSE 3
            END,
            MAX(c.created_at) ASC NULLS FIRST
        LIMIT 50
    ) r;

    RETURN QUERY SELECT
        v_nuevas_mes,
        v_nuevas_semana,
        v_canceladas_mes,
        v_basico,
        v_premium,
        v_distribucion_planes,
        v_riesgo;
END;
$$;

REVOKE EXECUTE ON FUNCTION get_platform_business_metrics() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_platform_business_metrics() TO app_user;
