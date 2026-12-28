# Cloud Skydive

Personal browser-based cloud desktop prototype. The frontend runs on Vercel Hobby, the control API on Render Free, and the desktop on E2B Hobby credit. Gemini Flash-Lite handles screenshot-grounded text commands; Gemini Live 1 is the optional voice path. The project is intended for one user and **$0 out-of-pocket spending**.

**Live page:** https://cloud-skydive.vercel.app  
**Activation runbook:** [docs/ZERO_COST_ACTIVATION.md](docs/ZERO_COST_ACTIVATION.md)

## Current capabilities

- An explicit **Start session** action provisions an E2B desktop only after the account and personal-token checks pass.
- The E2B noVNC stream goes directly to the browser. Text commands can plan one action using a current screenshot. Common browser shortcuts use a deterministic path.
- A browser-direct Gemini Live 1 WebRTC microphone path is implemented, but awaits a live account test. Video sharing is disabled.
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

This is a prototype, not a feature match for OpenAI Skydive. It performs one desktop action per text command. Multi-step autonomous control, reliable abort during an in-flight action, credential autofill, and live WebRTC behavior still need end-to-end validation. The credential autofill endpoint returns `501` until it has a real injection path. The diagrams and older architecture documents describe a broader design than the deployed code.

## Repository

- `apps/web`: Next.js browser interface and backend proxy.
- `apps/orchestrator`: FastAPI control API, Gemini planner, E2B lifecycle, and safety checks.
- `packages/shared`: frontend protocol types and utilities.
- `infra/e2b-template`: custom desktop template and in-sandbox command daemon.
- `docs/ZERO_COST_ACTIVATION.md`: billing, deployment, and acceptance checklist.

Sources: [E2B billing](https://docs.e2b.dev/billing), [Render Free](https://render.com/docs/free), [Gemini Flash-Lite pricing](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite), [Gemini Live Interactions](https://aistudio.google.com/docs/live-api/live-interactions).
