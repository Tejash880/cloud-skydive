# Security Model & OWASP LLM01 / ASI01 Mitigations

| Threat | Mitigation | Implementation |
| --- | --- | --- |
| Invisible Unicode smuggling (`U+E0000–U+E007F`), zero-width, bidi | Tier 0 inline stripping (`<1 ms`) | `tier0_sanitizer.py`, `packages/shared/src/safety.ts` |
| Hidden CSS/DOM (`display:none`, `opacity:0`, off-screen), CDATA | Tier 0 regex/DOM pruning | `tier0_sanitizer.py` |
| Markdown image URL exfiltration (EchoLeak CVE-2025-32711) | Defanged to `[BLOCKED_EXTERNAL_IMAGE:...]` | `tier0_sanitizer.py` |
| Private/link-local SSRF or WebRTC UDP leaks | Firecracker egress allowlist + Chromium flags | `infra/e2b-template/egress-allowlist.json`, `start-desktop.sh` |
| Indirect prompt injection in scraped web/email/PDF | Tier 1 Prompt Guard 2 / Lakera Guard + Tier 2 multi-CaMeL + Decisions API | `tier1_classifier.py`, `tier2_provenance.py` |
| Phishing redirect credential theft | Out-of-process AES-256-GCM Auth Vault verifying exact `scheme://host:port` before fill | `tier3_gate.py` (`AuthVault`) |
| LLM/MCP bypassing human confirmation | Physical-only Reviewing Gate with SHA-256 nonce check & 60s auto-deny | `tier3_gate.py` (`ReviewingGate`), `ReviewingGateModal.tsx` |
| Runaway actions after user interrupts | Double-Esc / Stop button out-of-band WSS `ABORT` killing executor group | `main.py`, `daemon.py`, `page.tsx` |
