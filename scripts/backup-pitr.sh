#!/usr/bin/env bash
# Wrapper operativo para disparar o inspeccionar backups pgBackRest sobre un
# entorno Compose ya levantado (producción, staging o prueba).
#
# Uso:
#   ./scripts/backup-pitr.sh [info|check|full|diff|incr]
#
# Variables opcionales:
#   BACKUP_CONTAINER  (default: volumetrix_prod_backup)
#   BACKUP_STANZA     (default: volumetrix)
set -euo pipefail

ACTION="${1:-info}"
BACKUP_CONTAINER="${BACKUP_CONTAINER:-volumetrix_prod_backup}"
BACKUP_STANZA="${BACKUP_STANZA:-volumetrix}"

case "$ACTION" in
  info)
    docker exec -i "$BACKUP_CONTAINER" gosu postgres \
      pgbackrest --stanza="$BACKUP_STANZA" info
    ;;
  check)
    docker exec -i "$BACKUP_CONTAINER" gosu postgres \
      pgbackrest --stanza="$BACKUP_STANZA" check
    ;;
  full|diff|incr)
    echo "==> Ejecutando backup '${ACTION}' en ${BACKUP_CONTAINER} (stanza=${BACKUP_STANZA})..."
    docker exec -i "$BACKUP_CONTAINER" gosu postgres \
      pgbackrest --stanza="$BACKUP_STANZA" backup --type="$ACTION"
    ;;
  *)
    echo "Uso: $0 [info|check|full|diff|incr]" >&2
    exit 1
    ;;
esac
