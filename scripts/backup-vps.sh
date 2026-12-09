#!/usr/bin/env bash
set -euo pipefail

# Daily backup script for EduPulse PostgreSQL + private document uploads on a VPS.
# Usage: ./scripts/backup-vps.sh
# Optional env overrides: BACKUP_DIR, RETENTION_DAYS, POSTGRES_USER, POSTGRES_DB

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${PROJECT_DIR}"

if [ -f "${PROJECT_DIR}/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "${PROJECT_DIR}/.env"
  set +a
fi

BACKUP_DIR="${BACKUP_DIR:-/var/backups/edupulse}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
POSTGRES_USER="${POSTGRES_USER:-edupulse}"
POSTGRES_DB="${POSTGRES_DB:-edupulse}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"

mkdir -p "${BACKUP_DIR}"

echo "[1/3] Dumping PostgreSQL database (${POSTGRES_DB})..."
docker compose exec -T db pg_dump -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" --clean --if-exists \
  | gzip > "${BACKUP_DIR}/db_${TIMESTAMP}.sql.gz"

echo "[2/3] Archiving private uploaded documents (/var/lib/edupulse/uploads)..."
docker compose exec -T app tar -czf - -C /var/lib/edupulse uploads \
  > "${BACKUP_DIR}/uploads_${TIMESTAMP}.tar.gz"

echo "[3/3] Pruning backups older than ${RETENTION_DAYS} days..."
find "${BACKUP_DIR}" -type f \( -name "db_*.sql.gz" -o -name "uploads_*.tar.gz" \) -mtime +"${RETENTION_DAYS}" -delete

echo "Backup complete:"
ls -lh "${BACKUP_DIR}/db_${TIMESTAMP}.sql.gz" "${BACKUP_DIR}/uploads_${TIMESTAMP}.tar.gz"
