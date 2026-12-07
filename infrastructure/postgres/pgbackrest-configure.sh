#!/usr/bin/env bash
# Genera /etc/pgbackrest/pgbackrest.conf a partir de variables de entorno.
# Agnóstico de proveedor: soporta almacenamiento local (posix) o cualquier
# almacenamiento S3 compatible (AWS S3, Cloudflare R2, Backblaze B2, MinIO, etc.).
set -euo pipefail

umask 077

STANZA="${BACKUP_STANZA:-volumetrix}"
REPO_TYPE="${BACKUP_REPO_TYPE:-posix}"
LOCAL_PATH="${BACKUP_LOCAL_PATH:-/var/lib/pgbackrest}"
RETENTION_FULL="${BACKUP_RETENTION_FULL:-7}"
RETENTION_DIFF="${BACKUP_RETENTION_DIFF:-14}"
RETENTION_ARCHIVE_TYPE="${BACKUP_RETENTION_ARCHIVE_TYPE:-full}"
if [ "$RETENTION_ARCHIVE_TYPE" = "diff" ]; then
  RETENTION_ARCHIVE="${BACKUP_RETENTION_ARCHIVE:-$RETENTION_DIFF}"
else
  RETENTION_ARCHIVE="${BACKUP_RETENTION_ARCHIVE:-$RETENTION_FULL}"
fi
COMPRESS_TYPE="${BACKUP_COMPRESS_TYPE:-gz}"
ARCHIVE_ASYNC="${BACKUP_ARCHIVE_ASYNC:-y}"
ARCHIVE_PUSH_QUEUE_MAX="${BACKUP_ARCHIVE_PUSH_QUEUE_MAX:-1GiB}"
IO_TIMEOUT="${BACKUP_IO_TIMEOUT:-30}"
PG_PORT="${PGPORT:-5432}"
PG_USER="${POSTGRES_USER:-postgres}"
PG_DATA_DIR="${PGDATA:-/var/lib/postgresql/data}"
CONFIG_FILE="${PGBACKREST_CONFIG:-/etc/pgbackrest/pgbackrest.conf}"

mkdir -p "$(dirname "$CONFIG_FILE")" /var/log/pgbackrest /var/spool/pgbackrest

{
  echo "[global]"
  echo "process-max=${BACKUP_PROCESS_MAX:-2}"
  echo "start-fast=y"
  echo "compress-type=${COMPRESS_TYPE}"
  echo "log-level-console=${BACKUP_LOG_LEVEL:-info}"
  echo "log-level-file=off"
  echo "spool-path=/var/spool/pgbackrest"
  echo "archive-async=${ARCHIVE_ASYNC}"
  echo "archive-push-queue-max=${ARCHIVE_PUSH_QUEUE_MAX}"
  echo "io-timeout=${IO_TIMEOUT}"
  echo "repo1-retention-full=${RETENTION_FULL}"
  echo "repo1-retention-diff=${RETENTION_DIFF}"
  echo "repo1-retention-archive-type=${RETENTION_ARCHIVE_TYPE}"
  echo "repo1-retention-archive=${RETENTION_ARCHIVE}"

  if [ -n "${BACKUP_CIPHER_PASS:-}" ]; then
    echo "repo1-cipher-type=aes-256-cbc"
    echo "repo1-cipher-pass=${BACKUP_CIPHER_PASS}"
  fi

  if [ "$REPO_TYPE" = "s3" ]; then
    : "${BACKUP_S3_BUCKET:?Falta BACKUP_S3_BUCKET cuando BACKUP_REPO_TYPE=s3}"
    : "${BACKUP_S3_ENDPOINT:?Falta BACKUP_S3_ENDPOINT cuando BACKUP_REPO_TYPE=s3}"
    : "${BACKUP_S3_KEY:?Falta BACKUP_S3_KEY cuando BACKUP_REPO_TYPE=s3}"
    : "${BACKUP_S3_KEY_SECRET:?Falta BACKUP_S3_KEY_SECRET cuando BACKUP_REPO_TYPE=s3}"

    echo "repo1-type=s3"
    echo "repo1-path=${BACKUP_REPO_PATH:-/pgbackrest}"
    echo "repo1-s3-bucket=${BACKUP_S3_BUCKET}"
    echo "repo1-s3-endpoint=${BACKUP_S3_ENDPOINT}"
    echo "repo1-s3-region=${BACKUP_S3_REGION:-us-east-1}"
    echo "repo1-s3-key=${BACKUP_S3_KEY}"
    echo "repo1-s3-key-secret=${BACKUP_S3_KEY_SECRET}"
    echo "repo1-s3-uri-style=${BACKUP_S3_URI_STYLE:-path}"

    if [ -n "${BACKUP_S3_PORT:-}" ]; then
      echo "repo1-storage-port=${BACKUP_S3_PORT}"
    fi
    if [ -n "${BACKUP_S3_VERIFY_TLS:-}" ]; then
      echo "repo1-storage-verify-tls=${BACKUP_S3_VERIFY_TLS}"
    fi
    if [ -n "${BACKUP_S3_CA_FILE:-}" ]; then
      echo "repo1-storage-ca-file=${BACKUP_S3_CA_FILE}"
    fi
  elif [ "$REPO_TYPE" = "posix" ]; then
    echo "repo1-type=posix"
    echo "repo1-path=${LOCAL_PATH}"
  else
    echo "ERROR: BACKUP_REPO_TYPE='${REPO_TYPE}' no soportado (usa 'posix' o 's3')" >&2
    exit 1
  fi

  echo ""
  echo "[${STANZA}]"
  echo "pg1-path=${PG_DATA_DIR}"
  echo "pg1-port=${PG_PORT}"
  echo "pg1-socket-path=/var/run/postgresql"
  echo "pg1-user=${PG_USER}"
} > "$CONFIG_FILE"

chown postgres:postgres "$CONFIG_FILE"
chmod 640 "$CONFIG_FILE"
