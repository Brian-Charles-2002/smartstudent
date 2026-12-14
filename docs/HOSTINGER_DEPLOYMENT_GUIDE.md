# EduPulse — Hostinger KVM VPS Deployment Guide

This guide walks step by step through deploying **EduPulse** on a **Hostinger KVM VPS** using Docker Compose, PostgreSQL 16, private disk storage (`/var/lib/edupulse/uploads`), and automatic HTTPS via Caddy.

---

## Step 1: Buy & Provision the Hostinger VPS

1. In Hostinger, purchase a **KVM VPS** plan (do **not** buy Shared, WordPress, or Cloud Web Hosting — those do not run Docker + PostgreSQL):
   - **Recommended:** **KVM 2** (2 vCPU, 8 GB RAM, 100 GB NVMe).
   - **Minimum:** **KVM 1** (1 vCPU, 4 GB RAM, 50 GB NVMe — `scripts/hostinger-setup.sh` automatically creates a 2 GB swap file so builds succeed cleanly).
2. Choose the server location closest to Zimbabwe (typically **Frankfurt**, **Netherlands**, or **United Kingdom**).
3. Under **OS / Template**, choose **Ubuntu 24.04 LTS** (plain OS — do **not** install cPanel, CyberPanel, or Plesk).
4. Set a strong root password or add your SSH public key.

---

## Step 2: Configure Hostinger hPanel Firewall & Domain DNS

1. **Hostinger Firewall (`hPanel → VPS → Manage → Security → Firewall`):**
   Create and activate a firewall profile allowing **only**:
   - **TCP 22** (SSH)
   - **TCP 80** (HTTP / Let's Encrypt validation)
   - **TCP 443** (HTTPS)
   *(Do not open ports `5432` or `3000` publicly; `docker-compose.yml` binds both to `127.0.0.1`.)*
2. **Domain DNS:**
   In your domain registrar (or Hostinger DNS Zone), add an **A record** pointing your chosen subdomain or domain (for example, `portal.yourschool.co.zw`) to your Hostinger VPS public IPv4 address. Wait a few minutes for DNS propagation so Caddy can issue a free Let's Encrypt SSL certificate.

---

## Step 3: Push Your Latest Code from Your Computer

In PowerShell on your computer inside `School Project`:

```powershell
git push origin main
```

*(If your GitHub repo is private, create a read-only GitHub Personal Access Token or SSH Deploy Key so the Hostinger VPS can clone `https://github.com/Brian-Charles-2002/smartstudent.git`.)*

---

## Step 4: SSH into Hostinger & Run the Automated Setup Script

1. Connect to your VPS (copy your IP from Hostinger hPanel → VPS Overview):
   ```bash
   ssh root@<YOUR_HOSTINGER_VPS_IP>
   ```
2. Clone the repository into `/opt/edupulse` and run the Hostinger setup script:
   ```bash
   apt update && apt install -y git
   git clone https://github.com/Brian-Charles-2002/smartstudent.git /opt/edupulse
   cd /opt/edupulse
   sudo bash scripts/hostinger-setup.sh
   ```
3. The script automatically:
   - Adds a 2 GB swap file if the VPS has 4 GB RAM or less.
   - Installs Docker, Docker Compose, and Caddy.
   - Prompts you for your domain name, initial Admin email/name/password (min 12 chars), and optional Gemini/OpenAI API keys, while generating strong random `POSTGRES_PASSWORD` and `JWT_SECRET` values into `.env` (`chmod 600`).
   - Configures HTTPS in `/etc/caddy/Caddyfile`.
   - Builds and starts PostgreSQL 16 + EduPulse (`docker compose up -d --build`) and runs `prisma migrate deploy`.
   - Creates **only** your single initial Admin account (`npm run db:seed`), then clears `INITIAL_ADMIN_PASSWORD` from `.env`.
   - Schedules daily `02:00 AM` backups to `/var/backups/edupulse` via `scripts/backup-vps.sh`.

---

## Step 5: Sign In & Perform a 5-Minute Post-Deploy Smoke Test

1. Open `https://<your-domain>/login` in your browser and sign in with the Admin email and password you chose.
2. Verify core operations on a clean slate:
   - Go to **Academic Structure & Courses** (`/admin/courses`), create your first **Term** and mark it **Active**, then create a **Class** (e.g., `Grade 6 East` or `Form 1A`).
   - Go to **Users** (`/admin/users`) and create one **Teacher** and one **Student**.
   - Go to **Fees** (`/admin/fees`) and verify creating a fee template/invoice works.
   - Open the floating **AI Assistant** button (bottom-right) if you added an API key.

---

## Step 6: Day-to-Day Operations & Future Updates

- **Deploy new updates after pushing to GitHub:**
  ```bash
  cd /opt/edupulse
  sudo bash scripts/hostinger-update.sh
  ```
- **Check container status & logs:**
  ```bash
  cd /opt/edupulse
  docker compose ps
  docker compose logs -f app
  ```
- **Manual backup / off-server copy:**
  Backups run daily at `02:00 AM` into `/var/backups/edupulse`. Periodically copy `.sql.gz` and `uploads_*.tar.gz` off the VPS to another safe drive or cloud bucket.
