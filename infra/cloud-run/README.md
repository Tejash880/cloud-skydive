# Deploy Orchestrator to Google Cloud Run Singapore (Free Tier)

Co-located in **`asia-southeast1` (Singapore)** alongside E2B Desktop (`ap-southeast-1`) so orchestrator-to-sandbox RPCs stay ~2 ms (do **not** deploy to Mumbai `asia-south1` while E2B runs in Singapore).

## Quick Deploy
```bash
# 1. Authenticate & pick project
gcloud config set project YOUR_PROJECT_ID

# 2. Deploy straight from source (apps/orchestrator/Dockerfile)
gcloud run deploy cloud-skydive-orchestrator \
  --source apps/orchestrator \
  --region asia-southeast1 \
  --allow-unauthenticated \
  --min-instances 0 \
  --max-instances 1 \
  --memory 512Mi \
  --cpu 1 \
  --timeout 3600 \
  --set-env-vars "CLOUD_SKYDIVE_REGION=ap-southeast-1,GEMINI_LIVE_MODEL=gemini-live-1,GEMINI_FALLBACK_MODEL=gemini-4-hydrogen,E2B_TEMPLATE=personal-skydive-2vcpu-4gb,MAX_STEPS_PER_RUN=25,MAX_ESTIMATED_SPEND_USD_PER_RUN=2.00,CONTEXT_COMPACTION_TOKEN_CEILING=180000"
```

## Add Runtime Secrets (do NOT commit keys)
```bash
gcloud run services update cloud-skydive-orchestrator \
  --region asia-southeast1 \
  --update-env-vars "E2B_API_KEY=...,GOOGLE_API_KEY=...,AUTH_VAULT_MASTER_KEY_B64=...,LAKERA_GUARD_API_KEY=..."
```

Then set **`ORCHESTRATOR_INTERNAL_URL`** on your **Vercel** project (`cloud-skydive`) to the printed Cloud Run HTTPS URL and redeploy.

## Free-Tier Safety Reminder
- **Gemini Free Tier** rate-limits requests and **uses prompts/screens to improve Google models**. Do **not** open banking tabs, personal email, or real passwords on the free tier. Switch to a Prepaid Gemini API key or OpenAI hard-capped key before working with sensitive accounts.
- **60-minute WebSocket limit:** Cloud Run drops idle/long WebSockets at 3,600 s; the frontend reconnects cleanly using the 15-turn GoAway resumption buffer.
