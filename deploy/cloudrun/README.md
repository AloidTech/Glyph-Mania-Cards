# Deploy Glyph Mania Backend to Google Cloud Run (Always Free)

This guide deploys the persistent Node.js + WebSocket + TensorFlow.js multiplayer backend (`server.ts`) to **Google Cloud Run** using the root [Dockerfile](../../Dockerfile), paired with the live **Vercel** frontend at `https://glyph-mania-cards.vercel.app`.

> **Important:** Set **Maximum instances = `1`** so both players in an online duel always connect to the same in-memory room manager.

---

## Option A — Cloud Run Console (No CLI needed, ~2 minutes)

1. Open [Google Cloud Run Console](https://console.cloud.google.com/run) (create/select a project with a billing account attached — stays within the Always Free quota at light usage).
2. Click **Deploy container → Service** (or **Create Service**).
3. Select **Continuously deploy from a repository (Source or Function)** → **Set up with Cloud Build**:
   - Connect GitHub repository: **`AloidTech/Glyph-Mania-Cards`**
   - Branch: **`^main$`**
   - Build Type: **`Dockerfile`**
   - Source location: **`/Dockerfile`**
4. Configure the service settings:
   - **Service name**: `glyph-mania-api`
   - **Region**: **`europe-west1` (Belgium)** *(Tier 1 Always Free region, closest Tier 1 region to West Africa)*
   - **Authentication**: **Allow public access** (Allow unauthenticated invocations)
   - **Billing**: Request-based (default)
   - **Service scaling**:
     - **Minimum number of instances**: **`0`** *(keeps idle cost at \$0)*
     - **Maximum number of instances**: **`1`** *(critical for shared in-memory rooms)*
   - **Ingress**: All
5. Under **Container(s), Volumes, Networking, Security**:
   - **Container port**: **`8080`**
   - **Capacity**: **`1 vCPU`**, **`1 GiB`** memory *(or `512 MiB`)*
   - **Request timeout**: **`3600`** seconds *(60 min max for WebSockets)*
   - **Networking → Session affinity**: **Enabled**
   - **Variables & Secrets** (Environment variables):
     - `ALLOWED_ORIGINS` = `https://glyph-mania-cards.vercel.app,https://*.vercel.app`
     - `SESSION_SECRET` = `<random 32+ character hex string>` *(e.g., from `openssl rand -hex 32`)*
     - `BACKEND_ONLY` = `true`
     - `NODE_ENV` = `production`
6. Click **Create**. Wait ~1–2 minutes for the build and rollout to finish.
7. Copy the generated URL (e.g. `https://glyph-mania-api-xxxxxx.a.run.app`) and verify:
   ```
   https://<YOUR_CLOUD_RUN_URL>/healthz
   # Expected: {"ok":true,"recognizerReady":true}
   ```

---

## Option B — One-command `gcloud` CLI deploy

If you have the [Google Cloud CLI](https://cloud.google.com/sdk/docs/install) installed and authenticated (`gcloud auth login` + `gcloud config set project <PROJECT_ID>`):

```bash
SESSION_SECRET="$(openssl rand -hex 32)"

gcloud run deploy glyph-mania-api \
  --source . \
  --region europe-west1 \
  --allow-unauthenticated \
  --min-instances 0 \
  --max-instances 1 \
  --memory 1Gi \
  --cpu 1 \
  --timeout 3600 \
  --port 8080 \
  --session-affinity \
  --set-env-vars "NODE_ENV=production,BACKEND_ONLY=true,ALLOWED_ORIGINS=https://glyph-mania-cards.vercel.app,https://*.vercel.app,SESSION_SECRET=${SESSION_SECRET}"
```

*(On PowerShell, pass `--set-env-vars "^@^NODE_ENV=production@BACKEND_ONLY=true@ALLOWED_ORIGINS=https://glyph-mania-cards.vercel.app,https://*.vercel.app@SESSION_SECRET=$secret"` so the comma inside `ALLOWED_ORIGINS` is parsed cleanly.)*

---

## Connect to Vercel Frontend

Once Cloud Run gives you `https://<YOUR_CLOUD_RUN_URL>`:

1. Add `VITE_API_BASE_URL=https://<YOUR_CLOUD_RUN_URL>` (no trailing slash) to your **Vercel** project (`glyph-mania-cards`) Environment Variables.
2. Trigger a production redeploy on Vercel so Vite bakes in the backend URL.
3. Add `glyph-mania-cards.vercel.app` to **Firebase Console → Authentication → Settings → Authorized domains** (project `pure-engine-8m2sj`) for Google Sign-In.
