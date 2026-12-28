# Cloud Skydive

Personal browser-based cloud desktop prototype. The frontend runs on Vercel Hobby, the control API on Render Free, and the desktop on E2B Hobby credit. Gemini Flash-Lite handles screenshot-grounded text commands; Gemini Live 1 is the optional voice path. The project is intended for one user and **$0 out-of-pocket spending**.

**Live page:** https://cloud-skydive.vercel.app  
**Activation runbook:** [docs/ZERO_COST_ACTIVATION.md](docs/ZERO_COST_ACTIVATION.md)

## My Computer on Windows

To control one local window, open the [Windows companion](apps/windows/README.md). This mode uses the verified Gemini free project and does not start E2B. Choose one app, review proposed clicks and typing, and press Esc to stop. The [connection check](https://cloud-skydive.vercel.app/my-computer) uses synthetic data.

## Current capabilities

- An explicit **Start session** action provisions an E2B desktop only after the account and personal-token checks pass.
- The interactive desktop streams directly to the browser. Multi-step tasks use fresh screenshots, action history, visible progress, a 25-step ceiling and a four-minute deadline. The planner stops on reported completion, repeated actions, quota errors, or sensitive requests. Switch off multi-step mode for individual text actions.
- Live audio streams directly over the Gemini Live WebSocket with a short-lived token. Select Gemini Live 1 after starting a desktop. Choose Start microphone for two-way conversation or Test voice for a short, non-private sample. Only explicit desktop tool requests run the agent. A new temporary token is issued on connection. Say “stop” or use STOP to interrupt. Pause closes the media connection.
- Pause on timeout, browser unload pause, and an orphan sweeper limit idle E2B compute usage. A failed stream setup pauses the VM.
- HTTP and WebSocket control require a personal access token whenever provider keys are configured. `PROVIDER_ACTIVATION_VERIFIED` stays false until the vendor billing state has been checked.

## $0 spending rule

E2B Hobby credit is one-time and E2B compute is metered. Keep **no payment method** on E2B; E2B says the workspace blocks when credit runs out. Set a project spending limit and check Usage. Use a Google AI Studio project on the **Free tier without Cloud Billing**, with quota for `gemini-3.5-flash-lite` and `gemini-live-1`. Never add OpenAI or Anthropic paid API keys to this deployment. The in-app spend counter is an estimate and does not enforce vendor billing.

The backend is deliberately locked if keys are present while `PROVIDER_ACTIVATION_VERIFIED=false`. See the activation runbook before changing that flag.

## Development checks

```bash
npm ci
npm test
npm run typecheck
npm run build

cd apps/orchestrator
python -m pip install -e '.[dev]'
python -m pytest -q
```

The GitHub Actions **Verify Cloud Skydive** workflow runs these checks on Linux. The default E2B desktop needs no build. The optional custom template build runs only when manually dispatched from `main` with an E2B repository secret.

## Limits

The desktop agent is experimental. Screen interpretation, sensitive-action detection and spoken-command recognition can make mistakes. Work on non-sensitive pages and supervise tasks. Screenshots go to Gemini for AI steps. The URL allowlist applies to navigation commands and does not isolate network traffic. STOP prevents further steps but cannot retract an action already dispatched. Use manual control for sensitive work. Credential autofill is disabled. The diagrams and older architecture documents describe a broader design than the deployed code.

## Repository

- `apps/web`: Next.js browser interface and backend proxy.
- `apps/orchestrator`: FastAPI control API, Gemini planner, E2B lifecycle, and safety checks.
- `packages/shared`: frontend protocol types and utilities.
- `infra/e2b-template`: custom desktop template and in-sandbox command daemon.
- `docs/ZERO_COST_ACTIVATION.md`: billing, deployment, and acceptance checklist.

Sources: [E2B billing](https://docs.e2b.dev/billing), [Render Free](https://render.com/docs/free), [Gemini Flash-Lite pricing](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite), [Gemini Live Interactions](https://aistudio.google.com/docs/live-api/live-interactions).
