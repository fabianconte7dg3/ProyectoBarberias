#!/usr/bin/env bash
# Restauración Point-in-Time Recovery (PITR) de PostgreSQL con pgBackRest.
#
# Detiene api, pgbouncer, backup y postgres (los que existan en el compose),
# restaura el backup base más cercano anterior al instante solicitado y reproduce
# los archivos WAL hasta ese punto exacto (--target-action=promote), dejando
# PostgreSQL listo en lectura/escritura. NO vuelve a arrancar api ni pgbouncer
# automáticamente: el operador debe validar los datos primero y arrancarlos.
#
# Uso:
#   ./scripts/restore-postgres-pitr.sh \
#     --target-time "2026-12-07 15:10:00+00" \
#     [--compose-file infrastructure/docker-compose.production.yml] \
#     [--env-file infrastructure/.env.production] \
#     [--yes]
#
# Usa --target-time "latest" para recuperar hasta el último WAL archivado.
set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-infrastructure/docker-compose.production.yml}"
ENV_FILE="${ENV_FILE:-infrastructure/.env.production}"
PG_SERVICE="${PG_SERVICE:-postgres}"
BACKUP_SERVICE="${BACKUP_SERVICE:-backup}"
API_SERVICE="${API_SERVICE:-api}"
PGBOUNCER_SERVICE="${PGBOUNCER_SERVICE:-pgbouncer}"
TARGET_TIME="${TARGET_TIME:-}"
AUTO_CONFIRM="${AUTO_CONFIRM:-false}"
PG_VOLUME="${PG_VOLUME:-}"
BACKUP_VOLUME="${BACKUP_VOLUME:-}"
PG_IMAGE="${PG_IMAGE:-}"
DOCKER_NETWORK="${DOCKER_NETWORK:-}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --compose-file) COMPOSE_FILE="$2"; shift 2 ;;
    --env-file) ENV_FILE="$2"; shift 2 ;;
    --pg-service) PG_SERVICE="$2"; shift 2 ;;
    --backup-service) BACKUP_SERVICE="$2"; shift 2 ;;
    --api-service) API_SERVICE="$2"; shift 2 ;;
    --pgbouncer-service) PGBOUNCER_SERVICE="$2"; shift 2 ;;
    --target-time) TARGET_TIME="$2"; shift 2 ;;
    --pg-volume) PG_VOLUME="$2"; shift 2 ;;
    --backup-volume) BACKUP_VOLUME="$2"; shift 2 ;;
    --image) PG_IMAGE="$2"; shift 2 ;;
    --network) DOCKER_NETWORK="$2"; shift 2 ;;
    --yes|-y) AUTO_CONFIRM="true"; shift ;;
    -h|--help)
      sed -n '2,18p' "$0"
      exit 0
      ;;
    *)
      echo "Opción desconocida: $1" >&2
      exit 1
      ;;
  esac
done

if [[ -z "$TARGET_TIME" ]]; then
  echo "ERROR: Falta --target-time (ej. '2026-12-07 15:10:00+00' o 'latest')." >&2
  exit 1
fi
[[ -f "$COMPOSE_FILE" ]] || { echo "ERROR: No existe COMPOSE_FILE=$COMPOSE_FILE" >&2; exit 1; }
[[ -f "$ENV_FILE" ]] || { echo "ERROR: No existe ENV_FILE=$ENV_FILE" >&2; exit 1; }

COMPOSE_CMD=(docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE")

# Leer variables clave desde ENV_FILE sin exportarlas al shell padre de forma insegura
read_env_var() {
  local key="$1" default_val="${2:-}"
  local val
  val="$(grep -E "^${key}=" "$ENV_FILE" | tail -n1 | cut -d= -f2- || true)"
  if [[ "$val" == \"*\" && "$val" == *\" && ${#val} -ge 2 ]]; then
    val="${val:1:${#val}-2}"
  elif [[ "$val" == \'*\' && "$val" == *\' && ${#val} -ge 2 ]]; then
    val="${val:1:${#val}-2}"
  fi
  printf '%s' "${val:-$default_val}"
}

STANZA="$(read_env_var BACKUP_STANZA volumetrix)"
PG_USER="$(read_env_var POSTGRES_USER postgres)"
PG_DB="$(read_env_var POSTGRES_DB volumetrix)"
PG_PW="$(read_env_var POSTGRES_PASSWORD "")"
BACKUP_ENABLED_VAL="$(read_env_var BACKUP_ENABLED false)"

PG_CONTAINER="$("${COMPOSE_CMD[@]}" ps -aq "$PG_SERVICE" | head -n1 || true)"
if [[ -n "$PG_CONTAINER" ]]; then
  [[ -n "$PG_IMAGE" ]] || PG_IMAGE="$(docker inspect --format='{{.Config.Image}}' "$PG_CONTAINER")"
  [[ -n "$PG_VOLUME" ]] || PG_VOLUME="$(docker inspect --format='{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}' "$PG_CONTAINER")"
  [[ -n "$BACKUP_VOLUME" ]] || BACKUP_VOLUME="$(docker inspect --format='{{range .Mounts}}{{if eq .Destination "/var/lib/pgbackrest"}}{{.Name}}{{end}}{{end}}' "$PG_CONTAINER")"
  [[ -n "$DOCKER_NETWORK" ]] || DOCKER_NETWORK="$(docker inspect --format='{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$PG_CONTAINER" | awk '{print $1}')"
fi

if [[ -z "$PG_IMAGE" || -z "$PG_VOLUME" || -z "$DOCKER_NETWORK" ]]; then
  echo "ERROR: No se pudieron autodetectar imagen/volumen/red desde '$PG_SERVICE'." >&2
  echo "       Asegúrate de que el stack existe o pasa --image, --pg-volume y --network." >&2
  exit 1
fi

SERVICES_LIST="$("${COMPOSE_CMD[@]}" config --services)"

# 1. Detener servicios que escriben/leen Postgres durante el restore (api, pgbouncer, backup, postgres)
STOP_TARGETS=()
for svc in "$API_SERVICE" "$PGBOUNCER_SERVICE" "$BACKUP_SERVICE" "$PG_SERVICE"; do
  if grep -qx "$svc" <<< "$SERVICES_LIST"; then
    STOP_TARGETS+=("$svc")
  fi
done

echo "==> Plan de restauración PITR:"
echo "    Compose:     $COMPOSE_FILE"
echo "    Stanza:      $STANZA"
echo "    Target time: $TARGET_TIME"
echo "    PG Volume:   $PG_VOLUME"
echo "    Backup Vol:  ${BACKUP_VOLUME:-<ninguno / S3>}"
echo "    Red Docker:  $DOCKER_NETWORK"
echo "    Detener:     ${STOP_TARGETS[*]}"

if [[ "$AUTO_CONFIRM" != "true" ]]; then
  read -r -p "Esto reemplazará los datos actuales de '$PG_VOLUME'. ¿Continuar? [y/N] " REPLY
  if [[ ! "$REPLY" =~ ^[yYsS]$ ]]; then
    echo "Cancelado."
    exit 1
  fi
fi

echo "==> Deteniendo servicios: ${STOP_TARGETS[*]}..."
"${COMPOSE_CMD[@]}" stop "${STOP_TARGETS[@]}"

# Preparar env-file mínimo (solo BACKUP_*/POSTGRES_*/PG*/TZ) con permisos 0600
RESTORE_ENV_TMP=""
cleanup_tmp() {
  if [[ -n "$RESTORE_ENV_TMP" && -f "$RESTORE_ENV_TMP" ]]; then
    rm -f "$RESTORE_ENV_TMP"
  fi
}
trap cleanup_tmp EXIT

umask 077
RESTORE_ENV_TMP="$(mktemp)"
while IFS= read -r env_key; do
  [[ -n "$env_key" ]] || continue
  printf '%s=%s\n' "$env_key" "$(read_env_var "$env_key" "")" >> "$RESTORE_ENV_TMP"
done < <(grep -E '^(BACKUP_|POSTGRES_|PG|TZ=)' "$ENV_FILE" | cut -d= -f1 | awk '!seen[$0]++')
chmod 600 "$RESTORE_ENV_TMP"

# 2. Ejecutar pgbackrest restore en un contenedor efímero sobre PG_VOLUME
RESTORE_MOUNTS=(-v "${PG_VOLUME}:/var/lib/postgresql/data:rw")
if [[ -n "$BACKUP_VOLUME" ]]; then
  RESTORE_MOUNTS+=(-v "${BACKUP_VOLUME}:/var/lib/pgbackrest:ro")
fi

echo "==> Ejecutando pgbackrest restore..."
docker run --rm \
  --network "$DOCKER_NETWORK" \
  --env-file "$RESTORE_ENV_TMP" \
  -e TARGET_TIME="$TARGET_TIME" \
  -e BACKUP_STANZA="$STANZA" \
  "${RESTORE_MOUNTS[@]}" \
  --entrypoint /bin/bash \
  "$PG_IMAGE" -euo pipefail -c '
    /usr/local/bin/pgbackrest-configure.sh
    chown -R postgres:postgres /var/lib/postgresql/data /etc/pgbackrest /var/spool/pgbackrest /var/log/pgbackrest
    DELTA_FLAG=""
    if [ -n "$(ls -A /var/lib/postgresql/data 2>/dev/null)" ]; then
      DELTA_FLAG="--delta"
    fi
    if [ "$TARGET_TIME" = "latest" ]; then
      gosu postgres pgbackrest \
        --config=/etc/pgbackrest/pgbackrest.conf \
        --stanza="$BACKUP_STANZA" \
        $DELTA_FLAG \
        --type=default \
        --target-action=promote \
        restore
    else
      gosu postgres pgbackrest \
        --config=/etc/pgbackrest/pgbackrest.conf \
        --stanza="$BACKUP_STANZA" \
        $DELTA_FLAG \
        --type=time \
        --target="$TARGET_TIME" \
        --target-action=promote \
        restore
    fi
  '

# 3. Levantar Postgres y esperar a que termine replay WAL + promoción
echo "==> Levantando $PG_SERVICE para completar reproducción de WAL..."
"${COMPOSE_CMD[@]}" up -d "$PG_SERVICE"

PG_CONTAINER="$("${COMPOSE_CMD[@]}" ps -aq "$PG_SERVICE" | head -n1)"
PROMOTED="false"
for _ in $(seq 1 60); do
  HEALTH="$(docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$PG_CONTAINER" 2>/dev/null || echo "starting")"
  if [[ "$HEALTH" == "healthy" || "$HEALTH" == "running" ]]; then
    IN_REC="$(docker exec -i -e PGPASSWORD="$PG_PW" "$PG_CONTAINER" \
      psql -U "$PG_USER" -d "$PG_DB" -tAc "SELECT pg_is_in_recovery();" 2>/dev/null | tr -d '[:space:]' || true)"
    if [[ "$IN_REC" == "f" ]]; then
      PROMOTED="true"
      break
    fi
  fi
  sleep 2
done

if [[ "$PROMOTED" != "true" ]]; then
  echo "ERROR: PostgreSQL no completó la recuperación PITR a tiempo. Revisa logs de $PG_SERVICE." >&2
  exit 1
fi

# 4. Reactivar solo backup scheduler si BACKUP_ENABLED=true; NO arrancar api ni pgbouncer solos
if grep -qx "$BACKUP_SERVICE" <<< "$SERVICES_LIST"; then
  case "$BACKUP_ENABLED_VAL" in
    1|true|TRUE|yes|YES|y|Y|on|ON)
      echo "==> Reactivando $BACKUP_SERVICE..."
      "${COMPOSE_CMD[@]}" up -d "$BACKUP_SERVICE"
      ;;
  esac
fi

START_AFTER=()
for svc in "$PGBOUNCER_SERVICE" "$API_SERVICE"; do
  if grep -qx "$svc" <<< "$SERVICES_LIST"; then
    START_AFTER+=("$svc")
  fi
done

echo ""
echo "==> Restauración PITR completada (target='$TARGET_TIME', pg_is_in_recovery=f)."
if [[ ${#START_AFTER[@]} -gt 0 ]]; then
  echo "    ${START_AFTER[*]} permanecen DETENIDOS intencionalmente."
  echo "    1) Valida los datos en Postgres:"
  echo "       ${COMPOSE_CMD[*]} exec $PG_SERVICE psql -U $PG_USER -d $PG_DB -c '\\dt'"
  echo "    2) Cuando confirmes que el estado restaurado es el esperado, vuelve a arrancarlos:"
  echo "       ${COMPOSE_CMD[*]} up -d ${START_AFTER[*]}"
fi
