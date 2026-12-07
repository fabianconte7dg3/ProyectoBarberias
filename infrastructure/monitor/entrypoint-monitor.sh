#!/usr/bin/env bash
set -euo pipefail

is_enabled() {
  case "${1:-false}" in
    1|true|TRUE|yes|YES|y|Y|on|ON) return 0 ;;
    *) return 1 ;;
  esac
}

if ! is_enabled "${MONITOR_ENABLED:-true}"; then
  touch /tmp/monitor.disabled
  echo "==> MONITOR_ENABLED=false: servicio de monitoreo en espera."
  exec tail -f /dev/null
fi

rm -f /tmp/monitor.disabled

if is_enabled "${BACKUP_ENABLED:-false}" && is_enabled "${MONITOR_BACKUP_CHECK:-true}"; then
  /usr/local/bin/pgbackrest-configure.sh
fi

exec python3 -u /usr/local/bin/monitor.py
