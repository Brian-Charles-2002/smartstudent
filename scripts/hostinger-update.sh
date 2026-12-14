#!/usr/bin/env bash
set -euo pipefail

# Zero-mystery update script for EduPulse on Hostinger VPS.
# Usage: sudo bash scripts/hostinger-update.sh [--skip-backup]

SKIP_BACKUP=0
if [ "${1:-}" = "--skip-backup" ]; then
  SKIP_BACKUP=1
fi

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${PROJECT_DIR}"

if [ "${SKIP_BACKUP}" -eq 0 ] && [ -x "${PROJECT_DIR}/scripts/backup-vps.sh" ]; then
  echo "[1/4] Creating pre-update backup..."
  "${PROJECT_DIR}/scripts/backup-vps.sh"
else
  echo "[1/4] Skipping pre-update backup."
fi

echo "[2/4] Pulling latest commits..."
git pull --ff-only

echo "[3/4] Rebuilding & restarting containers (runs prisma migrate deploy automatically)..."
docker compose up -d --build

echo "[4/4] Verifying /api/health..."
for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
    echo "Update healthy: $(curl -fsS http://127.0.0.1:3000/api/health)"
    docker compose ps
    exit 0
  fi
  sleep 2
done

echo "Error: Updated container did not pass /api/health within 60 seconds." >&2
docker compose logs --tail=60 app >&2 || true
exit 1
