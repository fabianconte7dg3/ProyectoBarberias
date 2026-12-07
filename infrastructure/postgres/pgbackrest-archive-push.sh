#!/usr/bin/env bash
set -euo pipefail

case "${BACKUP_ENABLED:-false}" in
  1|true|TRUE|yes|YES|y|Y|on|ON) ;;
  *) exit 0 ;;
esac

exec pgbackrest \
  --config="${PGBACKREST_CONFIG:-/etc/pgbackrest/pgbackrest.conf}" \
  --stanza="${BACKUP_STANZA:-volumetrix}" \
  archive-push "$1"
