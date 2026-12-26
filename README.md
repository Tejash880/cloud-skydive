# Cloud Skydive

**Zero-local-workload, browser-direct cloud alternative to OpenAI Skydive** engineered for **Hyderabad → Singapore (~47 ms RTT)** latency and a modeled **$26.92–$120.82/month** (₹2,500–₹11,219 @ ₹92.86/USD) at 40 active hrs/mo post credits — vs. **$200/month** (₹19,900 India list) for ChatGPT Pro 200.

## Connected Engineering Artifacts
- **Figma FigJam Diagrams:** [Cloud Skydive — Architecture & Safety Flows](https://www.figma.com/board/bFTvx50bUwJ4ujGPMuJzl0)
- **Notion Blueprint & Runbook:** [Cloud Skydive — Production Engineering Blueprint & Runbook](https://app.notion.com/p/44275965a5dd812d9584f3191ef7e336?pvs=204)
- **Canva Architecture Deck:** [Cloud Skydive Overview Presentation](https://canva.link/b9sn0v5to6jbfou)
- **Linear Project:** `Cloud Skydive` (`P-TEJ-1`, issues `TEJ-5`–`TEJ-10`)
- **Railway Project:** `cloud-skydive` (`27f8e51e-b91f-43e5-a0bb-6636a1cb9d14`)

## Repository Layout
```text
cloud-skydive/
├── apps/
│   ├── web/              # Next.js App Router stateless terminal, transparent <canvas> HUD, Reviewing Gate, TCO drawer
│   └── orchestrator/     # Python 3.12+ FastAPI Singapore orchestrator, Freefall grammar, 4-tier router & safety cascade
├── packages/
│   └── shared/           # Shared TypeScript protocol contracts, verified Dec 2026 TCO model (USD/INR), safety helpers
├── infra/
│   ├── e2b-template/     # Custom 2 vCPU / 4 GiB E2B Desktop ($0.1656/hr), AT-SPI2 exports, CDP :9222, localhost daemon
│   ├── cloudflare/       # Zero Trust Access JWT gate & strict security header Worker
│   ├── supabase/         # Postgres schema & strict RLS (ciphertext-only Auth Vault!)
│   └── hetzner-webrtc/   # Optional 60 FPS Neko WebRTC H.264/VP8 escape hatch (>100 hrs/mo)
└── docs/                 # Architecture, Deployment Playbook, Security Threat Model
```

## Quickstart (Zero Paid Keys Required for Demo Mode)
```bash
# 1. Install & test JS/TS workspaces
npm install
npm test
npm run typecheck
npm run build

# 2. Run the Next.js terminal locally (works in zero-cost demo mode)
npm run dev

# 3. Test the Singapore FastAPI orchestrator
cd apps/orchestrator
pytest
uvicorn cloud_skydive.main:app --reload --port 8000
```

## Six Mandatory Cost-Leak Protections Built In
1. **Custom E2B 2 vCPU / 4 GiB template** (`$0.1656/hr` vs `$0.5328/hr` stock) + minute-55 pause/resume rollover + 15-min orphan sweeper.
2. **Hard video teardown:** `track.stop()` + `peerConnection.removeTrack()` — never `track.enabled = false` (`$1,512/mo` black-frame trap).
3. **180K token compaction ceiling:** stays below OpenAI's `272K` 2× input / 1.5× output cliff (+80.9% penalty at 275K vs 270K).
4. **Hard spend caps & circuit breaker:** `MAX_STEPS = 25`, `$2.00/run` cap, plus vendor console hard caps.
5. **Browser-direct media bypass:** ephemeral WebRTC tokens + direct authenticated E2B noVNC keep PaaS media egress at `$0.00/mo`.
6. **Jan 1, 2027 Gemini step-up awareness:** `gemini-3.8-flash` modeled at `$0.75/$3.75` through Dec 31, 2026 and `$1.50/$7.50` starting Jan 1, 2027.

## Security Guarantees
- **Tier 0 (`<1 ms`):** Invisible Unicode Tag (`U+E0000–U+E007F`), zero-width, hidden CSS/DOM, XML CDATA, and Markdown image exfiltration stripping + domain allowlist / private CIDR blocking.
- **Tier 1 (`19–92 ms` GPU / `66 ms` API):** Pluggable Llama Prompt Guard 2 (22M/86M) and Lakera Guard API classifier with offline heuristic fallback.
- **Tier 2 (`500–736 ms` tail):** Multi-CaMeL trusted/untrusted provenance separation + OpenAI Decisions API typed rubric escalation.
- **Tier 3:** Out-of-process AES-256-GCM Auth Vault (exact `scheme://host:port` verification, zero plaintext in LLM context or DB), Physical-Only Reviewing Gate (60s auto-deny, immune to MCP calls), and double-Esc WSS `ABORT` kill-switch.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DEPLOYMENT_PLAYBOOK.md](docs/DEPLOYMENT_PLAYBOOK.md), and [docs/SECURITY.md](docs/SECURITY.md) for full details.
