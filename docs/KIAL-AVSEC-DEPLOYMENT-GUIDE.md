# KIAL AVSEC Deployment Guide

This document explains how to deploy the KIAL AVSEC system on:

- Company/internal servers on **Windows**
- Company/internal servers on **Linux**
- Public internet access for external airport-associated parties
- AWS using Docker, from scratch
- Backup, redundancy, monitoring, and operational practices

The system has three main runtime pieces:

- **Frontend**: React/Vite app served by nginx or another web server.
- **Backend**: Node.js/Express API on port `5000`.
- **Database**: PostgreSQL.

It also stores uploaded certificate documents under the backend `uploads/` folder unless you move file storage to a shared storage/S3 design.

---

## 1. Deployment Architecture

### 1.1 Recommended Production Layout

```mermaid
flowchart LR
  Users[Internal + External Users] --> DNS[DNS: avsec.company-domain.com]
  DNS --> FW[Firewall / WAF / Reverse Proxy]
  FW --> HTTPS[HTTPS 443]
  HTTPS --> Web[Frontend nginx]
  Web -->|/api| API[Node Express Backend]
  Web -->|/uploads| API
  API --> DB[(PostgreSQL)]
  API --> Files[Uploaded Documents]
  API --> SMTP[SMTP Mail Server]
```

Recommended pattern:

- Put **one public domain** in front of the app, for example:
  - `https://avsec.kial.example.com`
- Serve the frontend from that domain.
- Proxy:
  - `/api` → backend service
  - `/uploads` → backend service
- Keep PostgreSQL private; never expose DB directly to the internet.
- Use HTTPS only.
- Allow external users to access only ports `80` and `443`, preferably only `443` after certificate setup.

### 1.2 Internal-only vs Internet-accessible

There are two different deployment modes:

| Mode | Who can access | How |
|------|----------------|-----|
| Intranet only | Company network/VPN users | Internal DNS + private IP |
| Internet accessible | External associated parties | Public DNS + public IP/load balancer + firewall/WAF |

For airport-associated external parties, do **not** expose the backend port directly. Expose only the reverse proxy/web entry point.

---

## 2. Production Checklist

Before going live:

- Use `NODE_ENV=production`.
- Generate a strong `JWT_SECRET`.
- Use a strong PostgreSQL password.
- Use HTTPS with a valid TLS certificate.
- Put the database on a private network.
- Configure SMTP for real email reminders.
- Decide where uploads are stored and backed up.
- Enable database backups.
- Enable upload backups.
- Restrict firewall ports.
- Enable monitoring and logs.
- Test login for all roles: `CSO`, `ENTITY_HEAD`, `STAFF`.
- Test document upload and preview.
- Test Excel import on staging before production.
- Test backup restore, not just backup creation.

Generate JWT secret:

```bash
openssl rand -base64 32
```

On Windows PowerShell, if OpenSSL is not installed:

```powershell
[Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Maximum 256 }))
```

---

## 3. Environment Variables

### 3.1 Backend `.env`

Create `backend/.env` on the server:

```env
PORT=5000
NODE_ENV=production

DATABASE_URL=postgresql://kial_user:STRONG_PASSWORD@postgres-host:5432/kial_avsec?schema=public

JWT_SECRET=PASTE_STRONG_RANDOM_SECRET_HERE
JWT_EXPIRES_IN=7d

SMTP_HOST=smtp.company.com
SMTP_PORT=587
SMTP_USER=avsec-notify@company.com
SMTP_PASS=SMTP_PASSWORD
SMTP_FROM=avsec-notify@company.com

ENABLE_CRON=true
MAX_FILE_SIZE=10485760
UPLOAD_PATH=./uploads
```

Notes:

- In production, the backend exits if `JWT_SECRET` is missing.
- If SMTP variables are missing, the app uses mock email logging. That is fine for development, not production.
- `ENABLE_CRON=true` should run on only one backend instance unless you intentionally coordinate cron jobs. If you run multiple backend replicas, set cron true on only one instance or move reminders to a dedicated worker.

### 3.2 Frontend environment

The frontend uses:

```env
VITE_API_BASE_URL=https://avsec.company-domain.com/api
```

If frontend and backend are served from the same domain through nginx proxy, you can also build with:

```env
VITE_API_BASE_URL=/api
```

Important:

- Vite reads `VITE_*` variables at **build time**, not runtime.
- The current frontend Dockerfile does not pass a build arg for this, so either:
  - create `frontend/.env.production` before building, or
  - modify the Dockerfile to accept `ARG VITE_API_BASE_URL`.

Recommended Dockerfile improvement:

```dockerfile
FROM node:20-alpine as build

RUN npm install -g pnpm
WORKDIR /app

COPY package.json pnpm-lock.yaml ./
RUN pnpm install

COPY . .

ARG VITE_API_BASE_URL=/api
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL

RUN pnpm build

FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
```

---

## 4. Database Setup

### 4.1 PostgreSQL Requirements

Use PostgreSQL 14+ or newer.

Create database and user:

```sql
CREATE DATABASE kial_avsec;
CREATE USER kial_user WITH ENCRYPTED PASSWORD 'STRONG_PASSWORD';
GRANT ALL PRIVILEGES ON DATABASE kial_avsec TO kial_user;
```

Depending on PostgreSQL version, also grant schema privileges:

```sql
\c kial_avsec
GRANT ALL ON SCHEMA public TO kial_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO kial_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO kial_user;
```

### 4.2 Prisma Setup

On first deployment:

```bash
cd backend
pnpm install
pnpm prisma generate
pnpm prisma migrate deploy
pnpm db:seed
```

Use `migrate deploy` in production, not `migrate dev`.

If using Docker:

```bash
docker compose exec backend pnpm prisma migrate deploy
docker compose exec backend pnpm db:seed
```

Seed note:

- `pnpm db:seed` creates sample credentials. Change or remove seed users for real production.
- At minimum, reset seeded passwords immediately after initial setup.

---

## 5. File Upload Storage

The backend stores uploaded documents locally:

```text
backend/uploads/documents/
```

This is simple but important for deployment:

- If you run one backend server, local disk is acceptable if backed up.
- If you run multiple backend servers, local disk causes problems because a file uploaded to server A may not exist on server B.

Production storage options:

| Option | Best for | Notes |
|--------|----------|-------|
| Local disk + backup | Single server | Easiest. Must back up `uploads/`. |
| Shared network storage | On-prem multi-server | Use SMB/NFS/shared disk mounted to all backend instances. |
| Object storage/S3 | Cloud or HA | Best long-term design, but code must be adjusted to upload/read from S3. |

For current code without changes, use either:

- Single backend instance with persistent disk.
- Shared folder mounted as `backend/uploads`.

---

## 6. Deployment on Company Windows Servers

There are two practical Windows deployment paths.

### 6.1 Recommended Windows Path: Docker Desktop / Docker Engine

This is the cleanest because the repo already has Dockerfiles.

#### Step 1: Prepare the server

Install:

- Git
- Docker Desktop or Docker Engine for Windows Server
- PostgreSQL, unless using a separate DB server
- A reverse proxy:
  - nginx for Windows, or
  - IIS with URL Rewrite + Application Request Routing

Open firewall:

- Allow inbound `80` and `443` from required networks/internet.
- Do **not** expose `5000` publicly.
- Do **not** expose PostgreSQL publicly.

#### Step 2: Clone/copy the repo

```powershell
cd C:\
mkdir apps
cd C:\apps
git clone <repo-url> kial-final
cd C:\apps\kial-final
```

If no Git access exists on the server, copy the source folder by secure file transfer.

#### Step 3: Create backend env file

Create:

```text
C:\apps\kial-final\backend\.env
```

Use production values from section 3.

#### Step 4: Create Docker Compose file

At repo root, create `docker-compose.prod.yml`:

```yaml
services:
  postgres:
    image: postgres:16-alpine
    container_name: kial-postgres
    restart: unless-stopped
    environment:
      POSTGRES_DB: kial_avsec
      POSTGRES_USER: kial_user
      POSTGRES_PASSWORD: CHANGE_THIS_STRONG_PASSWORD
    volumes:
      - postgres_data:/var/lib/postgresql/data
    networks:
      - kial_net

  backend:
    build:
      context: ./backend
    container_name: kial-backend
    restart: unless-stopped
    env_file:
      - ./backend/.env
    environment:
      DATABASE_URL: postgresql://kial_user:CHANGE_THIS_STRONG_PASSWORD@postgres:5432/kial_avsec?schema=public
    depends_on:
      - postgres
    volumes:
      - uploads_data:/app/uploads
    networks:
      - kial_net

  frontend:
    build:
      context: ./frontend
      args:
        VITE_API_BASE_URL: /api
    container_name: kial-frontend
    restart: unless-stopped
    ports:
      - "8080:80"
    depends_on:
      - backend
    networks:
      - kial_net

volumes:
  postgres_data:
  uploads_data:

networks:
  kial_net:
```

Important:

- This assumes you added the frontend Dockerfile `ARG VITE_API_BASE_URL` improvement from section 3.2.
- If not, create `frontend/.env.production` with `VITE_API_BASE_URL=/api` before building.

#### Step 5: Start containers

```powershell
docker compose -f docker-compose.prod.yml up -d --build
```

Check status:

```powershell
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f backend
```

#### Step 6: Run migrations

```powershell
docker compose -f docker-compose.prod.yml exec backend pnpm prisma migrate deploy
docker compose -f docker-compose.prod.yml exec backend pnpm db:seed
```

#### Step 7: Test locally on server

Open:

```text
http://localhost:8080
```

Health check:

```powershell
curl http://localhost:8080/api/health
```

If `/api/health` does not work through frontend nginx, test backend inside Docker network:

```powershell
docker compose -f docker-compose.prod.yml exec backend wget -qO- http://localhost:5000/health
```

### 6.2 Windows Reverse Proxy with IIS

Use IIS if the company standard is Windows/IIS.

Install IIS features:

- Web Server (IIS)
- URL Rewrite module
- Application Request Routing (ARR)

Enable proxy in ARR:

1. Open IIS Manager.
2. Select server.
3. Open **Application Request Routing Cache**.
4. Click **Server Proxy Settings**.
5. Enable proxy.

Proxy approach:

- IIS listens on `https://avsec.company-domain.com`.
- IIS forwards requests to Docker frontend at `http://localhost:8080`.
- Docker frontend nginx then serves SPA and proxies `/api` to backend.

IIS URL Rewrite rule example:

```xml
<rule name="ReverseProxyToKialFrontend" stopProcessing="true">
  <match url="(.*)" />
  <action type="Rewrite" url="http://localhost:8080/{R:1}" />
</rule>
```

TLS certificate:

- Install company certificate in Windows Certificate Store.
- Bind it to the IIS site on port `443`.
- Redirect HTTP to HTTPS.

### 6.3 Native Windows Without Docker

This is possible but less recommended.

Install:

- Node.js 20 LTS
- pnpm
- PostgreSQL
- nginx for Windows or IIS reverse proxy

Backend:

```powershell
cd C:\apps\kial-final\backend
pnpm install
pnpm prisma generate
pnpm prisma migrate deploy
pnpm start
```

Use a Windows service manager:

- NSSM
- PM2
- Windows Task Scheduler (less ideal)

PM2 example:

```powershell
npm install -g pm2
pm2 start server.js --name kial-backend
pm2 save
```

Frontend:

```powershell
cd C:\apps\kial-final\frontend
echo VITE_API_BASE_URL=/api > .env.production
pnpm install
pnpm build
```

Serve `frontend/dist` using IIS or nginx.

---

## 7. Deployment on Company Linux Servers

Linux is usually simpler for Docker production deployments.

### 7.1 Prepare Ubuntu Server

Update:

```bash
sudo apt update
sudo apt upgrade -y
```

Install Docker:

```bash
sudo apt install -y ca-certificates curl gnupg
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg
echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

Add your user to docker group:

```bash
sudo usermod -aG docker $USER
newgrp docker
```

### 7.2 Clone and configure

```bash
sudo mkdir -p /opt/kial
sudo chown $USER:$USER /opt/kial
cd /opt/kial
git clone <repo-url> kial-final
cd kial-final
```

Create:

```bash
nano backend/.env
```

Use production values from section 3.

Create `docker-compose.prod.yml` as shown in the Windows Docker section.

Start:

```bash
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml exec backend pnpm prisma migrate deploy
```

Optional seed:

```bash
docker compose -f docker-compose.prod.yml exec backend pnpm db:seed
```

### 7.3 Linux nginx reverse proxy

Install nginx:

```bash
sudo apt install -y nginx
```

Create:

```bash
sudo nano /etc/nginx/sites-available/kial-avsec
```

Config:

```nginx
server {
    listen 80;
    server_name avsec.company-domain.com;

    client_max_body_size 20M;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Enable:

```bash
sudo ln -s /etc/nginx/sites-available/kial-avsec /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

### 7.4 HTTPS on Linux

If using Let’s Encrypt:

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d avsec.company-domain.com
```

If using a company certificate:

- Put certificate and key under `/etc/ssl/company/`.
- Configure nginx `listen 443 ssl`.
- Add `ssl_certificate` and `ssl_certificate_key`.
- Redirect port 80 to 443.

Example:

```nginx
server {
    listen 80;
    server_name avsec.company-domain.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name avsec.company-domain.com;

    ssl_certificate /etc/ssl/company/avsec.crt;
    ssl_certificate_key /etc/ssl/company/avsec.key;

    client_max_body_size 20M;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

---

## 8. Making It Available on the Internet

### 8.1 Requirements

You need:

- Public DNS name, for example `avsec.company-domain.com`.
- Public IP or load balancer.
- Firewall/NAT rule from internet to reverse proxy.
- TLS certificate for the DNS name.
- Security approval from company IT/security.

### 8.2 Firewall Rules

Expose:

- `443/tcp` from internet to reverse proxy.
- `80/tcp` only for redirect or certificate issuance.

Do not expose:

- Backend `5000`.
- PostgreSQL `5432`.
- Docker internal networks.
- SSH/RDP broadly to internet.

Recommended admin access:

- RDP/SSH only from company VPN or admin IPs.
- Use MFA where possible.

### 8.3 DNS

Create DNS record:

```text
avsec.company-domain.com A <PUBLIC_IP>
```

If using a load balancer:

```text
avsec.company-domain.com CNAME <load-balancer-dns-name>
```

### 8.4 Security Controls

Recommended:

- HTTPS only.
- WAF if possible.
- IP allow-list if external parties are known and stable.
- Strong password policy.
- Shorter JWT expiry if required by policy.
- Centralized logs.
- Regular vulnerability updates.
- Separate staging and production environments.

---

## 9. Backups

You must back up two things:

1. PostgreSQL database.
2. Uploaded documents in `uploads/`.

### 9.1 PostgreSQL Backup

Manual backup:

```bash
pg_dump -h DB_HOST -U kial_user -d kial_avsec -F c -f kial_avsec_$(date +%F).dump
```

Restore:

```bash
createdb -h DB_HOST -U postgres kial_avsec_restore
pg_restore -h DB_HOST -U postgres -d kial_avsec_restore kial_avsec_YYYY-MM-DD.dump
```

Docker backup:

```bash
docker exec kial-postgres pg_dump -U kial_user -d kial_avsec -F c > backups/kial_avsec_$(date +%F).dump
```

Windows PowerShell Docker backup:

```powershell
mkdir C:\backups\kial
docker exec kial-postgres pg_dump -U kial_user -d kial_avsec -F c | Out-File -Encoding byte C:\backups\kial\kial_avsec_$(Get-Date -Format yyyy-MM-dd).dump
```

### 9.2 Upload Backup

If using Docker volume:

```bash
docker run --rm \
  -v kial-final_uploads_data:/data \
  -v $(pwd)/backups:/backup \
  alpine tar czf /backup/uploads_$(date +%F).tar.gz -C /data .
```

If using normal folder:

```bash
tar czf uploads_$(date +%F).tar.gz backend/uploads
```

Windows PowerShell:

```powershell
Compress-Archive -Path C:\apps\kial-final\backend\uploads -DestinationPath C:\backups\kial\uploads_$(Get-Date -Format yyyy-MM-dd).zip
```

### 9.3 Backup Schedule

Minimum:

- Database: daily.
- Uploads: daily.
- Retention:
  - Daily for 14 days.
  - Weekly for 8 weeks.
  - Monthly for 12 months.

Better:

- PostgreSQL continuous archiving / point-in-time recovery.
- Offsite backup copy.
- Encrypted backup storage.

### 9.4 Backup Validation

Do not trust backups until restore is tested.

Monthly:

1. Restore DB backup to test DB.
2. Restore upload backup to test folder.
3. Start staging app against restored DB/files.
4. Verify:
   - login
   - staff list
   - certificate document preview
   - dashboard

---

## 10. Redundancy and High Availability

### 10.1 Single-server deployment

Simplest:

- One server.
- One PostgreSQL instance.
- One backend.
- One frontend.
- Local uploads.

Pros:

- Easy to deploy.
- Lowest cost.

Cons:

- Server failure means downtime.
- Local file storage limits scaling.

Use this only if downtime tolerance is acceptable and backups are strong.

### 10.2 Better on-prem design

```mermaid
flowchart LR
  Users --> LB[Load Balancer / Reverse Proxy Pair]
  LB --> FE1[Frontend/Backend Server 1]
  LB --> FE2[Frontend/Backend Server 2]
  FE1 --> DB[(PostgreSQL Primary)]
  FE2 --> DB
  FE1 --> Shared[Shared Upload Storage]
  FE2 --> Shared
  DB --> DBReplica[(PostgreSQL Replica)]
```

Requirements:

- Load balancer or reverse proxy pair.
- Shared uploads storage.
- PostgreSQL primary + replica or managed HA database.
- Cron enabled on only one backend instance.
- Health checks.

### 10.3 PostgreSQL redundancy

Options:

- On-prem PostgreSQL streaming replication.
- Managed database in company data center.
- Regular backups with warm standby.
- AWS RDS Multi-AZ if hosted in AWS.

### 10.4 Application redundancy

Backend is mostly stateless because auth uses JWT.

Stateful parts:

- Database.
- Uploaded files.
- Cron reminders.

For multiple backend instances:

- Put uploads on shared storage or S3.
- Run cron on only one instance.
- Use centralized logs.

---

## 11. Monitoring and Maintenance

Monitor:

- Server CPU/RAM/disk.
- Docker container health.
- PostgreSQL connections and disk.
- Backend logs.
- nginx/IIS access/error logs.
- Failed login bursts.
- Failed uploads.
- Cron email failures.
- Certificate expiry job output.

Useful commands:

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f backend
docker compose -f docker-compose.prod.yml logs -f frontend
docker system df
```

Update process:

1. Take backup.
2. Pull latest code.
3. Rebuild containers.
4. Run migrations.
5. Restart.
6. Smoke test.

```bash
git pull
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml exec backend pnpm prisma migrate deploy
```

Rollback:

- Keep previous image/tag.
- Keep DB backup before migrations.
- For risky migrations, test restore on staging first.

---

## 12. AWS Docker Deployment from Scratch

This section uses a straightforward AWS setup:

- EC2 instance for Docker containers.
- RDS PostgreSQL for database.
- EBS/Docker volume for uploads.
- nginx container/frontend as web entry.
- Security Group exposing 80/443 only.
- Optional Route 53 DNS.
- Optional ACM/ALB for TLS, or Let’s Encrypt on EC2.

For higher production maturity, use ECS/Fargate + RDS + S3 + ALB, but EC2 + Docker Compose is easier to start with.

### 12.1 AWS Architecture

```mermaid
flowchart LR
  Internet --> Route53[Route 53 DNS]
  Route53 --> EC2[EC2 Docker Host]
  EC2 --> Frontend[Frontend nginx container]
  Frontend --> Backend[Backend container]
  Backend --> RDS[(RDS PostgreSQL)]
  Backend --> Uploads[EBS Docker volume]
  Backend --> SMTP[SMTP / SES]
```

### 12.2 Create AWS Account and IAM User

1. Sign in to AWS.
2. Enable MFA on root account.
3. Create an IAM admin user or use AWS IAM Identity Center.
4. Do not use root credentials for day-to-day work.

### 12.3 Create VPC or Use Default VPC

For a simple first deployment, the default VPC is acceptable.

For production:

- Public subnet for EC2/load balancer.
- Private subnet for RDS.
- NAT gateway if private instances need outbound internet.

### 12.4 Create Security Groups

#### EC2 Security Group

Inbound:

| Type | Port | Source |
|------|------|--------|
| HTTP | 80 | `0.0.0.0/0` |
| HTTPS | 443 | `0.0.0.0/0` |
| SSH | 22 | your office/VPN IP only |

Do not open port `5000`.

#### RDS Security Group

Inbound:

| Type | Port | Source |
|------|------|--------|
| PostgreSQL | 5432 | EC2 security group only |

### 12.5 Create RDS PostgreSQL

1. Open AWS RDS.
2. Create database.
3. Engine: PostgreSQL.
4. Template:
   - Dev/test for testing.
   - Production for live system.
5. DB instance identifier: `kial-avsec-prod`.
6. Master username: `kial_user` or `postgres`.
7. Strong password.
8. Public access: **No**.
9. VPC security group: RDS security group.
10. Enable automated backups.
11. Set backup retention, e.g. 7-30 days.
12. For production, enable Multi-AZ.

After creation, note the endpoint:

```text
kial-avsec-prod.xxxxxx.ap-south-1.rds.amazonaws.com
```

Database URL:

```text
postgresql://kial_user:PASSWORD@kial-avsec-prod.xxxxxx.ap-south-1.rds.amazonaws.com:5432/kial_avsec?schema=public
```

### 12.6 Launch EC2

1. Open EC2.
2. Launch instance.
3. AMI: Ubuntu Server 22.04 or 24.04 LTS.
4. Instance type:
   - Testing: `t3.small`
   - Production starting point: `t3.medium` or bigger
5. Storage:
   - At least 30-50 GB.
   - More if storing documents locally.
6. Security group: EC2 security group.
7. Key pair: create/download securely.

SSH:

```bash
ssh -i your-key.pem ubuntu@EC2_PUBLIC_IP
```

### 12.7 Install Docker on EC2

```bash
sudo apt update
sudo apt upgrade -y

sudo apt install -y ca-certificates curl gnupg git
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

sudo usermod -aG docker ubuntu
newgrp docker
```

Verify:

```bash
docker --version
docker compose version
```

### 12.8 Clone App on EC2

```bash
sudo mkdir -p /opt/kial
sudo chown ubuntu:ubuntu /opt/kial
cd /opt/kial
git clone <repo-url> kial-final
cd kial-final
```

### 12.9 Configure Backend Env

```bash
nano backend/.env
```

Example:

```env
PORT=5000
NODE_ENV=production
DATABASE_URL=postgresql://kial_user:DB_PASSWORD@RDS_ENDPOINT:5432/kial_avsec?schema=public
JWT_SECRET=PASTE_STRONG_RANDOM_SECRET
JWT_EXPIRES_IN=7d
SMTP_HOST=email-smtp.ap-south-1.amazonaws.com
SMTP_PORT=587
SMTP_USER=SES_SMTP_USER
SMTP_PASS=SES_SMTP_PASSWORD
SMTP_FROM=avsec-notify@company-domain.com
ENABLE_CRON=true
```

SMTP options:

- Use company SMTP.
- Or use AWS SES:
  - Verify domain/email in SES.
  - Move SES out of sandbox if emailing real external users.
  - Generate SMTP credentials.

### 12.10 Configure Frontend API URL

If using same-domain reverse proxy:

```bash
echo "VITE_API_BASE_URL=/api" > frontend/.env.production
```

If using a specific domain:

```bash
echo "VITE_API_BASE_URL=https://avsec.company-domain.com/api" > frontend/.env.production
```

### 12.11 Create Docker Compose for AWS

Create:

```bash
nano docker-compose.aws.yml
```

Content:

```yaml
services:
  backend:
    build:
      context: ./backend
    container_name: kial-backend
    restart: unless-stopped
    env_file:
      - ./backend/.env
    volumes:
      - uploads_data:/app/uploads
    networks:
      - kial_net

  frontend:
    build:
      context: ./frontend
    container_name: kial-frontend
    restart: unless-stopped
    ports:
      - "80:80"
    depends_on:
      - backend
    networks:
      - kial_net

volumes:
  uploads_data:

networks:
  kial_net:
```

Why no PostgreSQL container here?

- RDS is used for PostgreSQL.
- This is better than keeping production DB inside the EC2 Docker host.

### 12.12 Build and Start

```bash
docker compose -f docker-compose.aws.yml up -d --build
```

Check:

```bash
docker compose -f docker-compose.aws.yml ps
docker compose -f docker-compose.aws.yml logs -f backend
```

### 12.13 Run Migrations

```bash
docker compose -f docker-compose.aws.yml exec backend pnpm prisma migrate deploy
```

Seed only if needed:

```bash
docker compose -f docker-compose.aws.yml exec backend pnpm db:seed
```

Then immediately change seeded credentials.

### 12.14 Test with EC2 Public IP

Open:

```text
http://EC2_PUBLIC_IP
```

Health:

```bash
curl http://EC2_PUBLIC_IP/api/health
```

If health fails:

```bash
docker compose -f docker-compose.aws.yml logs backend
docker compose -f docker-compose.aws.yml logs frontend
```

Common issues:

- RDS security group does not allow EC2 SG.
- `DATABASE_URL` wrong.
- Frontend was built with wrong `VITE_API_BASE_URL`.
- Backend crashed because `JWT_SECRET` missing.

### 12.15 Domain with Route 53

If domain is in Route 53:

1. Open Route 53 hosted zone.
2. Create `A` record:
   - Name: `avsec`
   - Value: EC2 Elastic IP.

Use Elastic IP:

1. EC2 → Elastic IPs.
2. Allocate Elastic IP.
3. Associate with EC2.
4. Point DNS to Elastic IP.

### 12.16 HTTPS on AWS EC2 with Let’s Encrypt

Install nginx on EC2 as host reverse proxy:

```bash
sudo apt install -y nginx certbot python3-certbot-nginx
```

Change compose frontend port to local only:

```yaml
ports:
  - "127.0.0.1:8080:80"
```

Restart:

```bash
docker compose -f docker-compose.aws.yml up -d
```

Create nginx site:

```bash
sudo nano /etc/nginx/sites-available/kial-avsec
```

Config:

```nginx
server {
    listen 80;
    server_name avsec.company-domain.com;

    client_max_body_size 20M;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Enable:

```bash
sudo ln -s /etc/nginx/sites-available/kial-avsec /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

Issue certificate:

```bash
sudo certbot --nginx -d avsec.company-domain.com
```

Test renewal:

```bash
sudo certbot renew --dry-run
```

### 12.17 AWS Backups

RDS:

- Enable automated backups.
- Set retention to 7-30 days.
- Enable deletion protection for production.
- Use Multi-AZ for high availability.
- Take manual snapshot before deployments/migrations.

Uploads:

Current Docker volume is on EC2/EBS. Back it up.

Option 1: EBS snapshots:

- Put uploads on a separate EBS volume.
- Snapshot it daily.

Option 2: Sync uploads to S3:

Install AWS CLI:

```bash
sudo apt install -y awscli
aws configure
```

Backup Docker upload volume:

```bash
mkdir -p /opt/kial/backups
docker run --rm \
  -v kial-final_uploads_data:/data \
  -v /opt/kial/backups:/backup \
  alpine tar czf /backup/uploads_$(date +%F).tar.gz -C /data .

aws s3 cp /opt/kial/backups/uploads_$(date +%F).tar.gz s3://YOUR-BACKUP-BUCKET/uploads/
```

Database manual dump to S3:

```bash
docker compose -f docker-compose.aws.yml exec backend sh -c \
  'apk add --no-cache postgresql-client && pg_dump "$DATABASE_URL" -F c' \
  > /opt/kial/backups/kial_avsec_$(date +%F).dump

aws s3 cp /opt/kial/backups/kial_avsec_$(date +%F).dump s3://YOUR-BACKUP-BUCKET/db/
```

Better: rely on RDS automated backups for DB and use S3/EBS backup for uploads.

### 12.18 AWS Redundancy Upgrade Path

Starting point:

- One EC2
- RDS PostgreSQL
- Docker Compose

Next level:

- RDS Multi-AZ.
- EC2 Auto Recovery.
- EBS snapshots.
- S3 backups for uploads.
- CloudWatch logs/alarms.

High availability:

- ALB in public subnets.
- Two EC2 instances or ECS service in different AZs.
- Shared file storage:
  - S3-backed uploads after code change, or
  - EFS mounted to backend containers.
- RDS Multi-AZ.
- Cron job separated into one scheduled worker.

Best long-term AWS architecture:

```mermaid
flowchart LR
  Users --> R53[Route 53]
  R53 --> ALB[Application Load Balancer + ACM TLS]
  ALB --> ECS1[ECS Backend/Frontend Task AZ1]
  ALB --> ECS2[ECS Backend/Frontend Task AZ2]
  ECS1 --> RDS[(RDS PostgreSQL Multi-AZ)]
  ECS2 --> RDS
  ECS1 --> S3[S3 Upload Bucket]
  ECS2 --> S3
  ECS1 --> SES[AWS SES]
```

This requires code/storage changes if moving uploads from local filesystem to S3.

---

## 13. Production Smoke Test

After deployment:

1. Open app URL.
2. Login as CSO.
3. Open CSO dashboard.
4. Open entities list.
5. Open staff list.
6. Create or edit a test certificate.
7. Upload a test PDF.
8. Preview uploaded document.
9. Login as entity head.
10. Submit a staff/certificate update for approval.
11. Login as CSO and approve/reject it.
12. Verify audit logs.
13. Test export.
14. Test import on staging before doing it in production.
15. Check backend logs for errors.

---

## 14. Common Issues

### Frontend calls localhost in production

Cause:

- Frontend was built without `VITE_API_BASE_URL`.
- Default in code is `http://localhost:5000/api`.

Fix:

- Rebuild frontend with:

```env
VITE_API_BASE_URL=/api
```

or:

```env
VITE_API_BASE_URL=https://avsec.company-domain.com/api
```

### Login fails with 500

Check:

- `DATABASE_URL`.
- Prisma migrations applied.
- `JWT_SECRET` present.
- User exists.
- Backend logs.

### Document preview fails

Check:

- `/uploads/...` route is proxied.
- File exists in backend upload volume.
- nginx client body size allows uploads.
- Backend static `/uploads` is reachable.

### Cron emails not sending

Check:

- `ENABLE_CRON=true`.
- SMTP variables.
- SMTP firewall.
- Whether certificates are approved and expiring within 30 days.
- Note: current cron checks future expiries within 30 days; already-expired certificates are not included in reminder emails.

### Multiple emails duplicated

Cause:

- Multiple backend replicas with `ENABLE_CRON=true`.

Fix:

- Enable cron on only one backend instance.
- Or move cron to a separate scheduled worker.

---

## 15. Recommended Go-live Plan

1. Deploy staging first.
2. Restore or import sample data.
3. Test all role workflows.
4. Configure SMTP.
5. Configure DNS and HTTPS.
6. Run security review.
7. Configure backups.
8. Perform test restore.
9. Deploy production.
10. Seed/create real CSO user.
11. Change/remove default seed credentials.
12. Import production data.
13. Verify external user access.
14. Monitor logs during first week.

