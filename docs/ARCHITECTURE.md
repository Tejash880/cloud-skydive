# Architecture — Split-Brain Singapore Topology

## Why Split-Brain + Singapore Co-Location?
From Hyderabad, empirical RTTs are **14.5–20 ms to Mumbai**, **46–48 ms to Singapore**, and **201–247 ms to US**. Because E2B Desktop's closest APAC region is `ap-southeast-1` (Singapore), splitting the orchestrator in Mumbai and the microVM in Singapore adds **~68 ms per RPC** and triples Fly.io outbound egress (`$0.12/GB` vs `$0.04/GB`). Co-locating both inside Singapore yields **~47 ms** browser-to-SG RTT and **~2 ms** orchestrator-to-sandbox hops.

```mermaid
flowchart LR
  Browser["Galaxy Book3 Pro 360 (Chrome/Edge + Canvas HUD)"]
  CF["Cloudflare Access Zero Trust"]
  Orch["SG Orchestrator (FastAPI / Railway Hobby SG)"]
  E2B["E2B Desktop MicroVM (2 vCPU / 4 GiB, 1280x800)"]
  Voice["OpenAI gpt-live-1.2 / Google gemini-live-1 (WebRTC)"]
  Models["Claude Sonnet/Opus 5.6 · gpt-6.1-terra · Decisions API"]

  Browser <-->|"Direct Ephemeral WebRTC"| Voice
  Browser <-->|"Direct Auth noVNC (0 PaaS egress)"| E2B
  Browser <-->|"HTTPS / WSS /ws/control"| CF
  CF --> Orch
  Orch <-->|"~2 ms CDP / AT-SPI2 / Daemon"| E2B
  Orch -.-> Models
```

## Three-Layer Control Plane
1. **Layer 1 — Direct CDP (`layer1_cdp.py`):** Prunes `Accessibility.getFullAXTree` to interactive roles and bounding boxes (~200–600 tokens).
2. **Layer 2 — Linux AT-SPI2 (`layer2_atspi.py`):** Controls LibreOffice, VS Code, GTK/Qt apps using `GTK_MODULES`, `OOO_FORCE_DESKTOP`, `QT_LINUX_ACCESSIBILITY_ALWAYS_ON`.
3. **Layer 3 — Visual Fallback (`layer3_vision.py`):** Anthropic `computer_toolset_20260801` GA with native `zoom`, pinned `1280×800`, and strict sequential batch failure handling (`"Not executed: an earlier computer action in this turn failed."`).
