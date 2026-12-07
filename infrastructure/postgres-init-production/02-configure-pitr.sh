#!/bin/sh
# Configura archivado continuo de WAL en Postgres recién inicializado.
# Corre dentro de docker-entrypoint-initdb.d (después de initdb, durante el
# servidor temporal que todavía tiene archive_mode=off), para que el servidor
# definitivo arranque ya con WAL archiving activo sin bloquear temp_server_stop.
# OPT-IN: solo actúa si BACKUP_ENABLED=true.
set -eu

is_enabled() {
  case "${1:-false}" in
    1|true|TRUE|yes|YES|y|Y|on|ON) return 0 ;;
    *) return 1 ;;
  esac
}

if is_enabled "${BACKUP_ENABLED:-false}" && [ -f "${PGDATA}/postgresql.conf" ]; then
  if ! grep -q "pgbackrest-archive-push.sh" "${PGDATA}/postgresql.conf"; then
    cat >> "${PGDATA}/postgresql.conf" <<'EOF'

# --- Volumetrix PITR / pgBackRest ---
wal_level = replica
archive_mode = on
archive_command = '/usr/local/bin/pgbackrest-archive-push.sh %p'
archive_timeout = 60
# --- End Volumetrix PITR / pgBackRest ---
EOF
  fi
fi
