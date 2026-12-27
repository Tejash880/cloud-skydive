"""Live black-box end-to-end test booting BOTH FastAPI (127.0.0.1:8000)
and the built Next.js production server (127.0.0.1:3000) wired together.

Run manually:
    python apps/orchestrator/tests/blackbox_live_e2e.py
"""

from __future__ import annotations

import asyncio
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import httpx
import websockets


async def _verify_ws() -> float:
    async with websockets.connect("ws://127.0.0.1:8000/ws/control") as ws:
        hello = json.loads(await ws.recv())
        assert hello["type"] == "status"

        await ws.send(json.dumps({"type": "ping", "ts": 999}))
        assert json.loads(await ws.recv()) == {"type": "pong", "ts": 999}

        await ws.send(json.dumps({"type": "instant_command", "text": "next tab"}))
        hud = json.loads(await ws.recv())
        assert hud["type"] == "hud_event" and "next_tab" in hud["event"]["text"]

        await ws.send(json.dumps({"type": "abort", "reason": "double_esc"}))
        ack = json.loads(await ws.recv())
        assert ack["type"] == "abort_ack"
        return float(ack["latencyMs"])


def main() -> None:
    root = Path(__file__).resolve().parents[3]
    orch_env = os.environ.copy()
    orch_env["PYTHONPATH"] = "src"
    web_env = os.environ.copy()
    web_env["ORCHESTRATOR_INTERNAL_URL"] = "http://127.0.0.1:8000"

    orch = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "cloud_skydive.main:app", "--host", "127.0.0.1", "--port", "8000", "--log-level", "error"],
        cwd=root / "apps" / "orchestrator",
        env=orch_env,
    )
    web = subprocess.Popen(
        ["cmd", "/c", "npx", "next", "start", "-H", "127.0.0.1", "-p", "3000"],
        cwd=root / "apps" / "web",
        env=web_env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    try:
        for name, url in [
            ("orchestrator", "http://127.0.0.1:8000/health"),
            ("web", "http://127.0.0.1:3000/api/health"),
        ]:
            for _ in range(40):
                try:
                    r = httpx.get(url, timeout=1.5)
                    if r.status_code == 200:
                        print(f"[UP] {name}: {r.json()}")
                        break
                except Exception:
                    time.sleep(0.5)
            else:
                raise RuntimeError(f"{name} failed to come up")

        # 1. HTML & security headers
        home = httpx.get("http://127.0.0.1:3000/", timeout=5)
        assert home.status_code == 200
        assert "Cloud Skydive" in home.text
        assert home.headers.get("x-content-type-options") == "nosniff"
        assert home.headers.get("referrer-policy") == "no-referrer"
        assert "microphone=(self)" in home.headers.get("permissions-policy", "")
        print("[PASS] GET / HTML + security headers")

        # 2. Next.js -> FastAPI live proxy (/api/session/start & /api/session/pause)
        s = httpx.post("http://127.0.0.1:3000/api/session/start", json={"mode": "gemini_live_1"}, timeout=5)
        assert s.status_code == 200
        assert "no-store" in s.headers.get("cache-control", "")
        sid = s.json()["sessionId"]
        assert s.json()["voice"]["provider"] == "google_gemini_live_1"
        print(f"[PASS] POST /api/session/start proxied to FastAPI (session={sid})")

        p = httpx.post("http://127.0.0.1:3000/api/session/pause", json={"sessionId": sid}, timeout=5)
        assert p.status_code == 200 and p.json()["ok"] is True
        print("[PASS] POST /api/session/pause proxied to FastAPI")

        # 3. Fail-closed gate approval (MUST reject non-physical AND propagate 404 from FastAPI)
        a_mcp = httpx.post(
            "http://127.0.0.1:3000/api/session/approve",
            json={"gateId": "g1", "approved": True, "physicalClick": False},
            timeout=5,
        )
        assert a_mcp.status_code == 403
        a_bad = httpx.post(
            "http://127.0.0.1:3000/api/session/approve",
            json={"gateId": "gate_unknown", "approved": True, "physicalClick": True, "nonce": "bad"},
            timeout=5,
        )
        assert a_bad.status_code == 404, f"Expected 404 fail-closed from FastAPI, got {a_bad.status_code}: {a_bad.text}"
        print("[PASS] POST /api/session/approve failed closed (403 MCP, 404 unknown gate via FastAPI)")

        # 4. Cost estimate endpoint
        c = httpx.get("http://127.0.0.1:3000/api/cost/estimate?stack=blended&hours=40&pttShare=0.8", timeout=5)
        assert c.status_code == 200 and c.json()["estimate"]["postCreditUsd"] == 45.8
        print("[PASS] GET /api/cost/estimate verified ($45.80/mo blended)")

        # 5. Live WebSocket round-trip
        ack_ms = asyncio.run(_verify_ws())
        print(f"[PASS] Live WS /ws/control ping + instant_command + abort (ack={ack_ms} ms)")

        # 6. Unknown route returns 404 (not 500)
        nf = httpx.get("http://127.0.0.1:3000/does-not-exist", timeout=5)
        assert nf.status_code == 404
        print("[PASS] GET /does-not-exist -> 404")

        print("ALL LIVE BLACK-BOX E2E CHECKS PASSED")
    finally:
        for proc in (orch, web):
            proc.terminate()
        for proc in (orch, web):
            try:
                proc.wait(timeout=5)
            except Exception:
                proc.kill()
        if os.name == "nt":
            # Ensure npx child node server is cleaned up on Windows
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(web.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


if __name__ == "__main__":
    main()
