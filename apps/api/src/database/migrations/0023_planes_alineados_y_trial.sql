-- 0023_planes_alineados_y_trial.sql
--
-- 1. Alinea la tabla `planes` con docs/01-vision-y-plan/Estrategia_Precios.md.
--    Hasta ahora la base tenia solo 2 planes ($29.00 basico, $79.00 premium)
--    sembrados por 0008_superadmin_operatividad.sql, mientras el documento
--    comercial vende 4 niveles con centavos .99. Se toma el documento como
--    fuente de verdad de precios y nombres, y la base conserva sus ids
--    (`independiente`/`basico`/`pro`/`premium`) porque son los que referencia
--    `barberias.plan_suscripcion` y el codigo.
--
-- 2. Agrega la suscripcion de prueba de 30 dias (el "gancho" de la seccion 2 del
--    mismo documento), que hasta ahora no existia en ningun lado: no habia forma
--    de saber si un tenant estaba en prueba ni cuando se le vencia.
--
-- Idempotente: seguro de re-correr.

-- ---------------------------------------------------------------------------
-- 1. Plan `pro`, el nivel intermedio que el documento vende y la base no tenia
-- ---------------------------------------------------------------------------
-- El valor va al enum de `barberias.plan_suscripcion` (planes.id es varchar, no
-- usa el enum). ADD VALUE no puede usarse en la misma transaccion que lo crea,
-- pero aca solo insertamos en `planes`, asi que no hay conflicto.
ALTER TYPE plan_suscripcion ADD VALUE IF NOT EXISTS 'pro';

-- Drift encontrado al aplicar esto: `independiente` esta declarado en schema.ts
-- (y IDEAS_FUTURAS_EXPANSION_Y_SOLO_PRENEUR.md lo da por "COMPLETADO & EN
-- PRODUCCION") pero NUNCA existio en el enum real de la base — el enum vivo
-- tenia solo 'basico' y 'premium'. Asignarle ese plan a un tenant habria
-- reventado en runtime. Se agrega aca.
ALTER TYPE plan_suscripcion ADD VALUE IF NOT EXISTS 'independiente';

-- ---------------------------------------------------------------------------
-- 2. Los 4 planes con los precios y nombres del documento comercial
-- ---------------------------------------------------------------------------
-- limite_empleados de `premium` (Elite) queda en 999: el documento lo vende como
-- "9+ empleados", o sea sin techo real. usuarios.service.ts usa esta columna para
-- bloquear el alta de empleados, asi que necesita un numero, no un NULL.
INSERT INTO planes (id, nombre, precio_mensual, limite_empleados, activo) VALUES
  ('independiente', 'Plan Individual (1 Empleado)',  6.00,   1, true),
  ('basico',        'Plan Starter (1 a 3 Empleados)', 29.99,  3, true),
  ('pro',           'Plan Pro (4 a 8 Empleados)',     49.99,  8, true),
  ('premium',       'Plan Elite (9+ Empleados)',      79.99, 999, true)
ON CONFLICT (id) DO UPDATE SET
  nombre           = EXCLUDED.nombre,
  precio_mensual   = EXCLUDED.precio_mensual,
  limite_empleados = EXCLUDED.limite_empleados,
  activo           = EXCLUDED.activo;

-- ---------------------------------------------------------------------------
-- 3. Suscripcion de prueba
-- ---------------------------------------------------------------------------
-- trial_termina_en: fecha de corte de la prueba gratis. NULL = el tenant nunca
--   tuvo prueba (ej. los creados antes de esta migracion).
-- es_pagante: se marca en true cuando el negocio efectivamente paga. Es lo que
--   distingue "activo porque esta en prueba" de "activo porque paga" — sin esta
--   columna, `estado = 'activo'` no alcanza para saberlo, y el job que suspende
--   pruebas vencidas suspenderia tambien a los clientes reales.
ALTER TABLE barberias ADD COLUMN IF NOT EXISTS trial_termina_en timestamptz;
ALTER TABLE barberias ADD COLUMN IF NOT EXISTS es_pagante boolean NOT NULL DEFAULT false;

-- Los tenants que ya existian se consideran pagantes: no estaban en ninguna
-- prueba, y dejarlos en false haria que el job los suspendiera al primer barrido.
UPDATE barberias SET es_pagante = true WHERE trial_termina_en IS NULL AND es_pagante = false;

-- Barrido diario del job de suscripciones: busca pruebas vencidas y sin pago.
CREATE INDEX IF NOT EXISTS idx_barberias_trial_vencido
  ON barberias (trial_termina_en)
  WHERE es_pagante = false;

-- ---------------------------------------------------------------------------
-- 4. `get_all_tenants_summary()` expone el estado de la prueba
-- ---------------------------------------------------------------------------
-- La consola SuperAdmin lista tenants a traves de esta funcion SECURITY DEFINER
-- (no via RLS), asi que los campos nuevos tienen que salir de aca o la lista no
-- puede mostrar quien esta en prueba ni a cuantos dias del vencimiento. Cambia
-- la firma (2 columnas nuevas), y RETURNS TABLE no admite CREATE OR REPLACE con
-- firma distinta, por eso el DROP previo.
DROP FUNCTION IF EXISTS get_all_tenants_summary();

CREATE OR REPLACE FUNCTION public.get_all_tenants_summary()
 RETURNS TABLE(id uuid, nombre_comercial character varying, slug character varying, plan_suscripcion plan_suscripcion, estado_barberia estado_barberia, bloqueado_por_plataforma boolean, admin_email character varying, admin_nombre character varying, created_at timestamp with time zone, total_empleados bigint, total_citas_mes bigint, total_facturado_mes numeric, trial_termina_en timestamp with time zone, es_pagante boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    b.id,
    b.nombre_comercial,
    b.slug,
    b.plan_suscripcion,
    b.estado AS estado_barberia,
    b.bloqueado_por_plataforma,
    u.email AS admin_email,
    u.nombre_completo AS admin_nombre,
    b.created_at,
    (SELECT COUNT(*)::BIGINT FROM usuarios u2 WHERE u2.tenant_id = b.id AND u2.rol = 'empleado') AS total_empleados,
    (SELECT COUNT(*)::BIGINT FROM citas c WHERE c.tenant_id = b.id AND c.created_at >= date_trunc('month', NOW())) AS total_citas_mes,
    (SELECT COALESCE(SUM(t.total_facturado), 0)::NUMERIC FROM transacciones t WHERE t.tenant_id = b.id AND t.created_at >= date_trunc('month', NOW())) AS total_facturado_mes,
    b.trial_termina_en,
    b.es_pagante
  FROM barberias b
  LEFT JOIN usuarios u ON u.tenant_id = b.id AND u.rol = 'admin'
  ORDER BY b.created_at DESC;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 5. Acciones de auditoria de la suscripcion de prueba
-- ---------------------------------------------------------------------------
-- `marcar_pagante`: el SuperAdmin confirma que el negocio efectivamente pago y
--   lo saca de la prueba. Es la accion que decide si se le cobra o no, asi que
--   tiene que quedar trazada igual que un cambio de plan.
-- `suspender_trial_vencido`: la suspension automatica del job diario. Se audita
--   con el mismo enum para que en el historial se distinga de una suspension
--   hecha a mano por una persona.
ALTER TYPE accion_audit ADD VALUE IF NOT EXISTS 'marcar_pagante';
ALTER TYPE accion_audit ADD VALUE IF NOT EXISTS 'suspender_trial_vencido';

-- ---------------------------------------------------------------------------
-- 6. `get_trials_vencidos()` — listado de pruebas vencidas para el job diario
-- ---------------------------------------------------------------------------
-- La API se conecta como `app_user` y `barberias` tiene RLS FORZADO con la policy
-- `id = current_tenant_id()`. Un barrido "global" (buscar TODOS los tenants con la
-- prueba vencida) no tiene ningun tenant en contexto todavia, asi que sin esta
-- funcion la consulta devuelve 0 filas en silencio y el job no suspende nunca a
-- nadie -- que es exactamente lo que paso al implementarlo.
--
-- Mismo patron que auth_get_tenant_by_slug() y get_all_tenants_summary(): SECURITY
-- DEFINER acotado a lo minimo. Devuelve solo ids y slugs de tenants que cumplen las
-- tres condiciones, nunca datos de negocio; el UPDATE real lo hace el job dentro de
-- runInTenantScope(), tenant por tenant, con RLS activo.
CREATE OR REPLACE FUNCTION public.get_trials_vencidos()
 RETURNS TABLE(id uuid, slug character varying, trial_termina_en timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
  RETURN QUERY
  SELECT b.id, b.slug, b.trial_termina_en
  FROM barberias b
  WHERE b.es_pagante = false
    AND b.estado = 'activo'
    AND b.trial_termina_en IS NOT NULL
    AND b.trial_termina_en < NOW();
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_trials_vencidos() TO app_user;
