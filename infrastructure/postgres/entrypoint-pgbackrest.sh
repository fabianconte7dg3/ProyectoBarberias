#!/usr/bin/env bash
set -euo pipefail

is_enabled() {
  case "${1:-false}" in
    1|true|TRUE|yes|YES|y|Y|on|ON) return 0 ;;
    *) return 1 ;;
  esac
}

strip_pitr_block() {
  local conf_file="$1"
  local tmp_file
  tmp_file="$(mktemp "${conf_file}.tmp.XXXXXX")"
  awk '
    /^# --- Volumetrix PITR \/ pgBackRest ---$/ { in_block = 1; next }
    in_block && /^# --- End Volumetrix PITR \/ pgBackRest ---$/ { in_block = 0; next }
    in_block && /^(wal_level = replica|archive_mode = (on|off)|archive_command = .*pgbackrest-archive-push\.sh.*|archive_timeout = [0-9]+)$/ {
      if ($0 ~ /^archive_timeout = /) { legacy_end = 1 }
      next
    }
    in_block { in_block = 0 }
    { print }
  ' "$conf_file" > "$tmp_file"
  mv "$tmp_file" "$conf_file"
}

mkdir -p /var/run/postgresql
chown -R postgres:postgres /var/run/postgresql

PGDATA_DIR="${PGDATA:-/var/lib/postgresql/data}"
PGCONF="${PGDATA_DIR}/postgresql.conf"

if is_enabled "${BACKUP_ENABLED:-false}"; then
  /usr/local/bin/pgbackrest-configure.sh

  mkdir -p /etc/pgbackrest /var/lib/pgbackrest /var/log/pgbackrest /var/spool/pgbackrest
  chown -R postgres:postgres /etc/pgbackrest /var/log/pgbackrest /var/spool/pgbackrest
  if [ -d "${BACKUP_LOCAL_PATH:-/var/lib/pgbackrest}" ]; then
    chown -R postgres:postgres "${BACKUP_LOCAL_PATH:-/var/lib/pgbackrest}" 2>/dev/null || true
  fi

  # Si el volumen ya estaba inicializado antes de activar PITR (o se reactiva),
  # asegura los parámetros de archivado WAL en postgresql.conf de forma idempotente.
  # En volúmenes nuevos, postgres-init-production/02-configure-pitr.sh los escribe
  # al final de initdb para que archive_mode no bloquee docker_temp_server_stop.
  if [ -s "${PGDATA_DIR}/PG_VERSION" ] && [ -f "$PGCONF" ]; then
    strip_pitr_block "$PGCONF"
    cat >> "$PGCONF" <<'EOF'

# --- Volumetrix PITR / pgBackRest ---
wal_level = replica
archive_mode = on
archive_command = '/usr/local/bin/pgbackrest-archive-push.sh %p'
archive_timeout = 60
# --- End Volumetrix PITR / pgBackRest ---
EOF
    chown postgres:postgres "$PGCONF"
  fi
else
  # BACKUP_ENABLED=false (opt-in por defecto): no ejecutar nada de pgBackRest
  # ni exigir variables de backup; si PITR estuvo activo antes, desactivarlo.
  rm -f "${PGBACKREST_CONFIG:-/etc/pgbackrest/pgbackrest.conf}"
  if [ -s "${PGDATA_DIR}/PG_VERSION" ] && [ -f "$PGCONF" ]; then
    if grep -qE "Volumetrix PITR|pgbackrest-archive-push\.sh|^[[:space:]]*archive_mode[[:space:]]*=" "$PGCONF"; then
      strip_pitr_block "$PGCONF"
      # Si quedó algún archive_mode activo fuera del bloque, forzar off.
      if grep -qE "^[[:space:]]*archive_mode[[:space:]]*=" "$PGCONF"; then
        tmp_file="$(mktemp "${PGCONF}.tmp.XXXXXX")"
        sed -E 's/^[[:space:]]*archive_mode[[:space:]]*=.*/archive_mode = off/' "$PGCONF" > "$tmp_file"
        mv "$tmp_file" "$PGCONF"
      fi
      chown postgres:postgres "$PGCONF"
    fi
  fi
fi

exec /usr/local/bin/docker-entrypoint.sh "$@"
