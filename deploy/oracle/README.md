# Deploy Glyph Mania Backend to Oracle Cloud (Always Free)

This guide runs the persistent Node.js + WebSocket + TensorFlow.js multiplayer backend (`server.ts`) on an **Oracle Cloud Always Free** Ubuntu ARM64 VM behind **Caddy** (automatic HTTPS + WebSocket upgrades), paired with **Vercel** serving the Vite React frontend.

## 1. Create the Oracle Cloud Always Free VM

1. Sign in to the [Oracle Cloud Console](https://cloud.oracle.com/).
2. Go to **Compute -> Instances -> Create Instance**.
3. Choose:
   - **Image**: Ubuntu **24.04** (or 22.04) **aarch64 / ARM**
   - **Shape**: **Ampere -> VM.Standard.A1.Flex** (Always Free eligible: up to **4 OCPUs, 24 GB RAM** total; `2 OCPU / 12 GB RAM` is plenty)
   - **Networking**: Assign a **public IPv4 address**
   - **SSH Keys**: Download or paste your SSH public key
4. Open the instance's **Subnet -> Security List -> Add Ingress Rules** and allow:
   - Source CIDR `0.0.0.0/0`, IP Protocol `TCP`, Destination Port `80`
   - Source CIDR `0.0.0.0/0`, IP Protocol `TCP`, Destination Port `443`
   - *(Optional, HTTP/3)* Source CIDR `0.0.0.0/0`, IP Protocol `UDP`, Destination Port `443`
5. Note the VM's **Public IPv4 address**.

## 2. Upload the Repo & Run the VM Setup Script

From your local machine (or `git clone` if pushed to GitHub):

```bash
ssh ubuntu@<PUBLIC_IP>
git clone <YOUR_REPO_URL> glyph-mania
cd glyph-mania
bash deploy/oracle/setup-vm.sh
```

If `setup-vm.sh` added your user to the `docker` group, run:

```bash
newgrp docker
```

*(Note: `setup-vm.sh` also inserts TCP `80`/`443` rules ahead of Oracle Ubuntu's default `iptables` `REJECT` rule and persists them with `iptables-persistent`.)*

## 3. Configure `.env.oracle`

```bash
cd deploy/oracle
cp .env.oracle.example .env.oracle
openssl rand -hex 32   # copy this value for SESSION_SECRET
nano .env.oracle
```

Set:
- `API_DOMAIN`:
  - **Custom domain**: point an `A` record (e.g. `api.yourdomain.com`) to `<PUBLIC_IP>` and set `API_DOMAIN=api.yourdomain.com`.
  - **No domain needed**: use `<PUBLIC_IP>.sslip.io` (e.g. `129.146.12.34.sslip.io`) — Caddy will still issue a real Let's Encrypt HTTPS certificate automatically.
- `ALLOWED_ORIGINS`: your exact Vercel URL, e.g. `https://your-project.vercel.app` (you can add `,https://*.vercel.app` to allow preview deployments).
- `SESSION_SECRET`: the output of `openssl rand -hex 32`.

## 4. Start the Backend

```bash
docker compose up -d --build
docker compose logs -f app
```

Verify from anywhere once Caddy finishes issuing the TLS certificate:

```bash
curl https://<API_DOMAIN>/healthz
# Expected: {"ok":true,"recognizerReady":true}
```

## 5. Connect Your Vercel Frontend

1. Deploy the repository root to Vercel (the included `vercel.json` and `.vercelignore` configure Vite static hosting automatically).
2. In **Vercel Project Settings -> Environment Variables**, add:
   - `VITE_API_BASE_URL` = `https://<API_DOMAIN>` *(no trailing slash)*
3. Trigger a redeploy on Vercel so Vite bakes in `VITE_API_BASE_URL`.
4. Update `ALLOWED_ORIGINS` in `deploy/oracle/.env.oracle` if your final Vercel URL changed, then restart the app container:
   ```bash
   cd deploy/oracle
   docker compose up -d --force-recreate app
   ```
5. In **Firebase Console -> Authentication -> Settings -> Authorized domains**, add your Vercel domain (e.g. `your-project.vercel.app`) so Google Sign-In works.

## Updating the Backend Later

```bash
cd ~/glyph-mania
git pull
cd deploy/oracle
docker compose up -d --build app
```
