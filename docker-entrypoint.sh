#!/bin/sh
set -e

echo "Applying PostgreSQL database migrations..."
npx prisma migrate deploy

echo "Starting EduPulse web server on port ${PORT:-3000}..."
exec npm run start
