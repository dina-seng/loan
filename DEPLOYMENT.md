# Deployment Guide — Business Ledger (áž”áž‰áŸ’áž‡áž¸áž áž·ážšáž‰áŸ’áž‰ážœáž áŸ’áž áž»)

Comprehensive deployment guide for running the Business Ledger application in production environments (e.g., `dinacreator.space`, VPS, or containerized hosts).

---

## 1. Architecture & Hosting Overview

The application is structured as an npm workspaces monorepo containing:
- **`apps/api`**: Node.js (v20+) Express backend with Prisma ORM and PostgreSQL.
- **`apps/web`**: React 19 + Vite 6 + Tailwind CSS frontend (Khmer-first UI, Noto Sans Khmer).

### Recommended Topology: Single-Origin Hosting
By default, the Express server in `apps/api` automatically serves the built frontend (`apps/web/dist`) as a static SPA with client-side routing fallback when `index.html` is present.
- **Single domain**: e.g., `https://dinacreator.space` serves both web assets and `/api/v1/*` endpoints.
- **Benefits**: No CORS issues, first-party cookie sessions with `SameSite=lax`, simplified SSL and reverse proxy configuration.

---

## 2. Server Prerequisites

- **Node.js**: `v20.x` or higher (LTS recommended)
- **npm**: `v10.x` or higher
- **PostgreSQL**: `14.x` or higher (local instance, Docker, or managed service such as Neon/Supabase)
- **Reverse Proxy**: Nginx or Caddy with automated SSL/TLS (Let's Encrypt)
- **Process Manager**: PM2 or `systemd`

---

## 3. Production Environment Configuration

Create a `.env` file in the repository root (`/path/to/loan/.env`):

```env
# Runtime
NODE_ENV=production
PORT=4000
BUSINESS_TIME_ZONE=Asia/Phnom_Penh

# Database
DATABASE_URL="postgresql://user:password@host:5432/business_ledger?schema=public&sslmode=prefer"

# Security & Sessions (>= 32 random characters)
SESSION_SECRET="generate_at_least_32_secure_random_characters_here"

# Origin & URLs
CLIENT_URL="https://dinacreator.space"
API_URL="https://dinacreator.space"

# Cookie Configuration (Same-origin deployment)
COOKIE_SECURE=true
COOKIE_SAME_SITE=lax
SESSION_TTL_DAYS=7

# Initial Production Owner Seed (Optional, see Section 6)
# ALLOW_PROD_SEED=1
# SEED_USERNAME="dad"
# SEED_PASSWORD="choose_a_strong_temporary_password"
```

> [!IMPORTANT]
> - `SESSION_SECRET` must be a high-entropy string of at least 32 characters.
> - When using single-origin hosting (`CLIENT_URL` == `API_URL`), set `COOKIE_SAME_SITE=lax`. If hosting API and Web on different origins/subdomains, set `COOKIE_SAME_SITE=none` and `COOKIE_SECURE=true`.

---

## 4. Pre-Deployment Database Safety Checklist

Before running any migrations or modifying the live database:

1. **Verify Connection Target** (ensure you are NOT accidentally pointing to a wrong database):
   ```bash
   node -e 'const u = new URL(process.env.DATABASE_URL); console.log(`host=${u.hostname} db=${u.pathname.slice(1)}`);'
   ```
2. **Create a Full Database Backup**:
   ```bash
   pg_dump "$DATABASE_URL" -Fc -f "backup-business-ledger-$(date +%Y%m%d_%H%M%S).dump"
   ```

---

## 5. Deployment Step-by-Step

### Step 1: Pull the Latest Code
```bash
git fetch origin
# If deploying from master:
git checkout master
git pull origin master
```

### Step 2: Install Dependencies
Install production and build dependencies:
```bash
npm ci
```

### Step 3: Run Database Migrations
Apply forward-only Prisma migrations to the production database:
```bash
npm run prisma:deploy
```
Verify migration status:
```bash
npx prisma migrate status --schema=apps/api/prisma/schema.prisma
```

### Step 4: Build Prisma Client & Frontend
```bash
npm run build
```
This runs:
1. `prisma generate` to update `@prisma/client`.
2. `vite build` in `apps/web`, placing production assets into `apps/web/dist`.

---

## 6. Initial Owner Account Setup (First Run Only)

If deploying to a fresh database without an existing owner account:

```bash
ALLOW_PROD_SEED=1 npm run prisma:seed
```
This ensures:
- The default partner (áž¢áŸŠáž¼ážŠáž»áŸ† / Oudom) exists.
- The `dad` account is created or promoted to `OWNER` with password hashing (`scrypt`).
- Immediately log in and change the password.

> [!NOTE]
> `ALLOW_PROD_SEED` will refuse to seed test/dummy transactions into production. Only the owner account and default partner record are initialized.

---

## 7. Process Management

### Option A: Using PM2 (Recommended)

Create `ecosystem.config.cjs` in the project root:

```javascript
module.exports = {
  apps: [
    {
      name: 'business-ledger',
      script: 'apps/api/src/server.js',
      instances: 'max',
      exec_mode: 'cluster',
      env_production: {
        NODE_ENV: 'production',
      },
      exp_backoff_restart_delay: 100,
      max_memory_restart: '300M',
    },
  ],
};
```

Commands:
```bash
# Start application
pm2 start ecosystem.config.cjs --env production

# Zero-downtime reload after subsequent deployments
pm2 reload business-ledger

# Save PM2 state across server reboots
pm2 save
pm2 startup
```

---

### Option B: Using systemd

Create `/etc/systemd/system/business-ledger.service`:

```ini
[Unit]
Description=Business Ledger API & Web
After=network.target postgresql.service

[Service]
Type=simple
User=deploy
WorkingDirectory=/var/www/loan
EnvironmentFile=/var/www/loan/.env
ExecStart=/usr/bin/node apps/api/src/server.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Commands:
```bash
sudo systemctl daemon-reload
sudo systemctl enable business-ledger
sudo systemctl restart business-ledger
sudo systemctl status business-ledger
```

---

## 8. Reverse Proxy Configuration

### Nginx Example (`/etc/nginx/sites-available/dinacreator.space`)

```nginx
server {
    server_name dinacreator.space;

    # Maximum file upload limit
    client_max_body_size 10M;

    # Gzip Compression
    gzip on;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml application/xml+rss text/javascript;

    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

Enable SSL with Certbot:
```bash
sudo certbot --nginx -d dinacreator.space
```

---

### Caddy Example (`/etc/caddy/Caddyfile`)

```caddy
dinacreator.space {
    reverse_proxy 127.0.0.1:4000
    encode gzip
}
```

---

## 9. Post-Deployment Verification & Health Checks

Verify that the system is running and database is connected:

1. **Health Endpoint**:
   ```bash
   curl -i https://dinacreator.space/health
   ```
   Expected response:
   ```json
   HTTP/2 200
   {"ok":true,"status":"healthy","database":"connected","timestamp":"..."}
   ```

2. **Search Engine Indexing Prevention**:
   ```bash
   curl -i https://dinacreator.space/robots.txt
   ```
   Verify headers contain:
   `X-Robots-Tag: noindex, nofollow`
   and body:
   `User-agent: * Disallow: /`

3. **API Ping**:
   ```bash
   curl -i https://dinacreator.space/api/v1/health
   ```

---

## 10. Rollback Procedure

If a deployed release experiences critical errors:

1. **Application Code Rollback**:
   Revert to the previous stable git commit or release tag:
   ```bash
   git checkout <previous-stable-commit-or-tag>
   npm ci
   npm run build
   pm2 reload business-ledger
   ```

2. **Database Rollback**:
   - The spec v4 migration (`20261128000000_spec_v4_rich_ledger`) is **forward-only** and additive. Older application code continues to read and write existing columns.
   - If emergency database restoration is needed:
     ```bash
     # Verify target host/database first!
     pg_restore --clean --if-exists -d "$DATABASE_URL" backup-before-spec-v4.dump
     ```

---

## 11. Branch Workflow: `development` & `master`

### Scenario A: Promoting `development` into `master` (Standard Release)
To make `master` reflect the latest tested work on `development`:
1. Merge Pull Request **#4** on GitHub, **OR** merge locally and push:
   ```bash
   git checkout master
   git pull origin master
   git merge development --ff-only  # or git merge development
   git push origin master
   ```

### Scenario B: Synchronizing / Resetting `development` to Match `master`
If `development` needs to be reset back to exact parity with `master` (discarding changes):
```bash
git checkout development
git reset --hard master
# To sync remote (use caution, requires force push):
# git push origin development --force-with-lease
```

---

## 12. Deploying to Vercel (Monorepo Serverless Setup)

The repository includes a ready-to-use [`vercel.json`](./vercel.json) and [`api/index.js`](./api/index.js) bridge, allowing both the React Vite frontend and the Express/Prisma API to run seamlessly inside a single Vercel project.

### 12.1 Project Settings in Vercel Dashboard

When importing `dina-seng/loan` in [Vercel](https://vercel.com/new):

1. **Framework Preset**: Select `Other` or `Vite`.
2. **Root Directory**: Leave as `./` (the root repository).
3. **Build Command**: `npm run build` (runs Prisma client generation + Vite build).
4. **Output Directory**: `apps/web/dist`
5. **Install Command**: `npm install` (or `npm ci`)

### 12.2 Environment Variables on Vercel

In Vercel **Project Settings > Environment Variables**, add the following keys:

| Variable | Recommended Value / Description | Environments |
|---|---|---|
| `DATABASE_URL` | Neon pooled connection string: `postgresql://user:pass@ep-...-pooler...neon.tech/neondb?sslmode=require` | Production, Preview, Development |
| `SESSION_SECRET` | Random string ≥ 32 characters (e.g. from `openssl rand -hex 32`) | Production, Preview, Development |
| `CLIENT_URL` | Your Vercel domain, e.g. `https://your-app.vercel.app` (or custom domain `https://dinacreator.space`) | Production, Preview |
| `API_URL` | Same as `CLIENT_URL` (e.g. `https://your-app.vercel.app`) | Production, Preview |
| `NODE_ENV` | `production` | Production |
| `COOKIE_SECURE` | `true` | Production, Preview |
| `COOKIE_SAME_SITE` | `lax` | Production, Preview |
| `BUSINESS_TIME_ZONE` | `Asia/Phnom_Penh` | Production, Preview |

> [!TIP]
> Since the Express API and React frontend share the exact same domain via Vercel rewrites, cookies use `COOKIE_SAME_SITE=lax` and there are no cross-origin CORS limitations. Neon connection pooling ensures smooth scaling without exhausting database connection limits.

