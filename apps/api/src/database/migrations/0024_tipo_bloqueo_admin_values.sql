-- Agrega los tipos de bloqueo administrativo que ofrece la interfaz (HorariosModal)
-- al enum tipo_bloqueo para que puedan guardarse sin error 400 ni error de SQL.
ALTER TYPE tipo_bloqueo ADD VALUE IF NOT EXISTS 'vacaciones';
ALTER TYPE tipo_bloqueo ADD VALUE IF NOT EXISTS 'permiso_personal';
ALTER TYPE tipo_bloqueo ADD VALUE IF NOT EXISTS 'mantenimiento';
