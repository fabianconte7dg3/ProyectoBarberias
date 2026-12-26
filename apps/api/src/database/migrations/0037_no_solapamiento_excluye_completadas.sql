-- 0037: una cita completada ya terminó, así que no debe bloquear el horario.
-- Antes, no_solapamiento_empleado excluía solo 'cancelada' y 'ausente_strike', y un
-- walk-in a la hora actual chocaba con una cita atendida más temprano del mismo barbero.
-- Idempotente: se puede volver a ejecutar.

ALTER TABLE citas DROP CONSTRAINT IF EXISTS no_solapamiento_empleado;

ALTER TABLE citas ADD CONSTRAINT no_solapamiento_empleado
  EXCLUDE USING gist (
    empleado_id WITH =,
    tstzrange(inicio_estimado, fin_estimado) WITH &&
  )
  WHERE (estado NOT IN ('cancelada', 'ausente_strike', 'completada'));
