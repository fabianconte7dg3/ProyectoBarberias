#!/usr/bin/env bash
# Scheduler de backups automáticos para PostgreSQL con pgBackRest.
# Corre dentro del servicio `backup` en Docker Compose.
set -euo pipefail

case "${BACKUP_ENABLED:-false}" in
  1|true|TRUE|yes|YES|y|Y|on|ON) ;;
  *)
    echo "==> BACKUP_ENABLED=false: scheduler de backups en espera."
    exec tail -f /dev/null
    ;;
esac

sh_quote() {
  local v="$1"
  local sq="'"
  local repl="'\\''"
  v="${v//$sq/$repl}"
  printf "'%s'" "$v"
}

STANZA="${BACKUP_STANZA:-volumetrix}"
PG_USER="${POSTGRES_USER:-postgres}"
PG_PORT="${PGPORT:-5432}"
FULL_CRON="${BACKUP_FULL_CRON:-0 3 * * 0}"
DIFF_CRON="${BACKUP_DIFF_CRON:-0 3 * * 1-6}"

/usr/local/bin/pgbackrest-configure.sh

mkdir -p /var/lib/pgbackrest /var/log/pgbackrest /var/spool/pgbackrest
chown -R postgres:postgres /var/lib/pgbackrest /var/log/pgbackrest /var/spool/pgbackrest /etc/pgbackrest

echo "==> Esperando a PostgreSQL en /var/run/postgresql:${PG_PORT}..."
for _ in $(seq 1 60); do
  if pg_isready -h /var/run/postgresql -p "$PG_PORT" -U "$PG_USER" >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

if ! pg_isready -h /var/run/postgresql -p "$PG_PORT" -U "$PG_USER" >/dev/null 2>&1; then
  echo "ERROR: PostgreSQL no respondió a tiempo en /var/run/postgresql:${PG_PORT}" >&2
  exit 1
fi

export PGPASSWORD="${POSTGRES_PASSWORD:-}"

# Inicializa el stanza de forma idempotente.
echo "==> Inicializando stanza '${STANZA}'..."
for attempt in $(seq 1 15); do
  if gosu postgres pgbackrest --stanza="$STANZA" stanza-create; then
    break
  fi
  if [ "$attempt" -eq 15 ]; then
    echo "ERROR: No se pudo crear/validar el stanza '${STANZA}'" >&2
    exit 1
  fi
  sleep 2
done

echo "==> Verificando archivado WAL (pgbackrest check)..."
for attempt in $(seq 1 15); do
  if gosu postgres pgbackrest --stanza="$STANZA" check; then
    break
  fi
  if [ "$attempt" -eq 15 ]; then
    echo "ERROR: Falló pgbackrest check para '${STANZA}'" >&2
    exit 1
  fi
  sleep 3
done

# Si todavía no existe ningún backup base en el repositorio, tomar uno inicial.
INFO_JSON="$(gosu postgres pgbackrest --stanza="$STANZA" info --output=json)"
if ! printf '%s' "$INFO_JSON" | awk -F'"backup":\\[' 'NF>1{print $2}' | grep -q '"label"'; then
  echo "==> No hay backups previos para '${STANZA}', ejecutando backup full inicial..."
  gosu postgres pgbackrest --stanza="$STANZA" backup --type=full
fi

# Guardar variables con quoting POSIX seguro para /bin/sh de BusyBox y umask 077.
umask 077
{
  printf 'export PGPASSWORD=%s\n' "$(sh_quote "${POSTGRES_PASSWORD:-}")"
  printf 'export PGBACKREST_CONFIG=%s\n' "$(sh_quote "${PGBACKREST_CONFIG:-/etc/pgbackrest/pgbackrest.conf}")"
} > /etc/pgbackrest/cron.env
chmod 600 /etc/pgbackrest/cron.env

STANZA_Q="$(sh_quote "$STANZA")"
cat > /etc/crontabs/root <<EOF
${FULL_CRON} . /etc/pgbackrest/cron.env && gosu postgres pgbackrest --stanza=${STANZA_Q} backup --type=full
${DIFF_CRON} . /etc/pgbackrest/cron.env && gosu postgres pgbackrest --stanza=${STANZA_Q} backup --type=diff
EOF

echo "==> Scheduler pgBackRest activo:"
echo "    Full cron: ${FULL_CRON}"
echo "    Diff cron: ${DIFF_CRON}"
exec crond -f -l 6
