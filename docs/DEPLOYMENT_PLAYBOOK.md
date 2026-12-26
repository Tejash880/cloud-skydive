# Deployment Playbook (Hyderabad → Singapore)

1. **Build E2B Custom Template (`2 vCPU / 4 GiB`):**
   ```bash
   export E2B_API_KEY="e2b_..."
   python infra/e2b-template/template.py
   ```
   Confirm `getInfo()` reports `2 vCPU / 4 GiB` (`$0.1656/hr`) in `ap-southeast-1`.

2. **Apply Supabase Schema & RLS:**
   Run `infra/supabase/migrations/20261226000000_init_cloud_skydive.sql` on your Singapore Supabase project (`auth_vault_entries` stores AES-256-GCM ciphertext only).

3. **Deploy FastAPI Orchestrator to Railway Hobby Singapore (or Fly.io `sin`):**
   - Railway project created: `cloud-skydive` (`27f8e51e-b91f-43e5-a0bb-6636a1cb9d14`).
   - Root directory: `apps/orchestrator`. Config: `railway.toml`.
   - Keep API keys runtime-only and rotate periodically.
   - Alternative: `fly deploy --config apps/orchestrator/fly.toml` (`sin` region only — never `bom`!).

4. **Deploy Frontend (`apps/web`) to Vercel + Cloudflare Access Zero Trust:**
   - Set `ORCHESTRATOR_INTERNAL_URL` to your Railway Singapore HTTPS URL.
   - Deploy `infra/cloudflare/worker.js` with `CF_ACCESS_AUD` secret to enforce Zero Trust before any browser reaches `/api/session/start`.

5. **Enable Hard Monthly Spend Caps Before Entering Keys:**
   - E2B Console Limits page (project hard cap)
   - Anthropic Console monthly spend cap
   - OpenAI hard-cap enforcement toggle ON
   - Google AI Studio prepaid balance with auto-reload off or bounded
