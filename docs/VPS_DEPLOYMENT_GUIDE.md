# EduPulse VPS Deployment Guide (PostgreSQL + Private Document Storage)

This guide explains how to deploy **EduPulse** on an Ubuntu/Debian VPS using **PostgreSQL 16** (inside Docker Compose) and **private disk storage** for uploaded school documents.

---

## Architecture on the VPS

- **PostgreSQL 16 (`db` service):** Stores all structured school records (`User`, `StudentProfile`, `Term`, `SchoolClass`, `Course`, `Assignment`, `Submission`, `AttendanceRecord`, `HomeroomAttendanceRecord`, `StudentConductNote`, `StudentInvoice`, `InvoicePayment`, `SchoolDocument` metadata, `AuditLog`, etc.) in a persistent Docker volume (`edupulse_pgdata`). Bound only to `127.0.0.1:5432` so it is never exposed directly to the public internet.
- **EduPulse App (`app` service):** Runs the Next.js server and automatically runs `npx prisma migrate deploy` on startup before serving traffic on `127.0.0.1:3000`.
- **Private Document Storage (`edupulse_uploads` volume):** Uploaded files (PDFs, Word/Excel files, fee receipts, pupil records, images) are stored at `/var/lib/edupulse/uploads` inside the persistent `edupulse_uploads` Docker volume — completely outside webroot so unauthenticated users can never download files directly.
- **Reverse Proxy (Caddy):** Terminates HTTPS with automatic Let's Encrypt SSL certificates and forwards traffic cleanly to `127.0.0.1:3000`.

---

## 1. Initial VPS Setup (Ubuntu 24.04 / 22.04)

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y ca-certificates curl ufw

# Firewall: allow SSH, HTTP (for SSL cert challenge), and HTTPS only
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable

# Install Docker Engine & Docker Compose plugin
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
newgrp docker
```

Verify Docker Compose works:

```bash
docker --version
docker compose version
```

---

## 2. Clone the Project & Configure Production Secrets

```bash
sudo mkdir -p /opt/edupulse
sudo chown $USER:$USER /opt/edupulse
git clone <YOUR_GIT_REPO_URL> /opt/edupulse
cd /opt/edupulse
```

Create your production `.env` file:

```bash
cp .env.example .env
chmod 600 .env
```

Generate strong random secrets (`POSTGRES_PASSWORD` and `JWT_SECRET`):

```bash
openssl rand -hex 24   # use for POSTGRES_PASSWORD
openssl rand -hex 32   # use for JWT_SECRET
```

Edit `.env` with your production values:

```env
POSTGRES_USER="edupulse"
POSTGRES_PASSWORD="<PASTE_GENERATED_DB_PASSWORD>"
POSTGRES_DB="edupulse"
DATABASE_URL="postgresql://edupulse:<PASTE_GENERATED_DB_PASSWORD>@localhost:5432/edupulse?schema=public"

JWT_SECRET="<PASTE_GENERATED_JWT_SECRET>"
COOKIE_SECURE="true"
STORAGE_ROOT="/var/lib/edupulse/uploads"

# Initial Admin bootstrap (used once by npm run db:seed; min 12 chars for password)
INITIAL_ADMIN_EMAIL="admin@yourdomain.co.zw"
INITIAL_ADMIN_NAME="School Administrator"
INITIAL_ADMIN_PASSWORD="<STRONG_INITIAL_ADMIN_PASSWORD>"

GEMINI_API_KEY="<YOUR_GEMINI_API_KEY>"
GEMINI_MODEL="gemini-2.5-flash"
GEMINI_FALLBACK_MODELS="gemini-3.8-flash,gemini-3.5-flash-lite,gemini-2.5-flash,gemini-2.5-flash-lite"

# Optional: NVIDIA NIM provider (OpenAI-compatible API from build.nvidia.com)
# NVIDIA_API_KEY="nvapi-..."
# NVIDIA_MODEL="qwen/qwen4-35b-a3b"
```

---

## 3. Build & Start PostgreSQL + EduPulse

```bash
cd /opt/edupulse
docker compose up -d --build
```

Check container health and logs:

```bash
docker compose ps
docker compose logs -f app
```

The app container automatically runs `npx prisma migrate deploy` to create all PostgreSQL tables and then starts the web server on `127.0.0.1:3000`.

Create your **only initial Admin account** (no dummy teachers, students, or sample school records are created):

```bash
docker compose exec app npm run db:seed
```

Once your Admin account is created and you have signed in, you can remove `INITIAL_ADMIN_PASSWORD` from `.env` (re-running `db:seed` is idempotent and never overwrites existing user passwords).

---

## 4. Enable HTTPS Domain Routing with Caddy

Install Caddy on the host VPS:

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.tar.gz' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy
```

Edit `/etc/caddy/Caddyfile` (replace `school.yourdomain.co.zw` with your domain pointing to the VPS IP):

```caddyfile
school.yourdomain.co.zw {
    reverse_proxy 127.0.0.1:3000
}
```

Reload Caddy:

```bash
sudo systemctl reload caddy
```

Caddy automatically obtains and renews TLS certificates so `COOKIE_SECURE="true"` works over HTTPS.

---

## 5. Automated Daily Backups (Database + Uploaded Documents)

Make the backup script executable and test it once:

```bash
cd /opt/edupulse
chmod +x scripts/backup-vps.sh
sudo mkdir -p /var/backups/edupulse
sudo chown $USER:$USER /var/backups/edupulse
./scripts/backup-vps.sh
```

Schedule daily backups at `02:00 AM` via `crontab -e`:

```cron
0 2 * * * /opt/edupulse/scripts/backup-vps.sh >> /var/log/edupulse-backup.log 2>&1
```

### Restoring from a Backup

```bash
# Restore PostgreSQL dump
gunzip -c /var/backups/edupulse/db_YYYYMMDD_HHMMSS.sql.gz | docker compose exec -T db psql -U edupulse -d edupulse

# Restore private document files
docker compose exec -T app tar -xzf - -C /var/lib/edupulse < /var/backups/edupulse/uploads_YYYYMMDD_HHMMSS.tar.gz
```

---

## 6. Running PostgreSQL Locally During Development

To run PostgreSQL locally on Windows/macOS/Linux with Docker Desktop:

1. Start Docker Desktop.
2. Start only PostgreSQL:
   ```bash
   docker compose up -d db
   ```
3. Point `.env` `DATABASE_URL` to your local PostgreSQL instance:
   ```env
   POSTGRES_PASSWORD="<YOUR_LOCAL_DB_PASSWORD>"
   DATABASE_URL="postgresql://edupulse:<YOUR_LOCAL_DB_PASSWORD>@localhost:5432/edupulse?schema=public"
   JWT_SECRET="<YOUR_LOCAL_32_PLUS_CHAR_SECRET>"
   STORAGE_ROOT="./storage/uploads"
   COOKIE_SECURE="false"
   ```
4. Apply migrations and seed:
   ```bash
   npx prisma migrate deploy
   npm run db:seed
   npm run test
   ```
