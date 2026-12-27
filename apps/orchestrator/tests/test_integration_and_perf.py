"""Full HTTP + WebSocket integration tests and latency/concurrency smoke benchmarks."""

from __future__ import annotations

import statistics
import time

from fastapi.testclient import TestClient

from cloud_skydive import main as orch_main
from cloud_skydive.instant_grammar import parse_instant_command
from cloud_skydive.router.circuit_breaker import RunCircuitBreaker
from cloud_skydive.safety.tier0_sanitizer import sanitize_untrusted_text
from cloud_skydive.safety.tier3_gate import AuthVault, ReviewingGate


def _reset_singletons() -> None:
    orch_main.reviewing_gate = ReviewingGate(timeout_seconds=60)
    orch_main.circuit_breaker = RunCircuitBreaker(max_steps=25, max_spend_usd=2.0, compaction_ceiling=180_000)
    orch_main.auth_vault = AuthVault()


def test_http_vault_and_gate_integration_contracts() -> None:
    _reset_singletons()
    orch_main.auth_vault.store("github", "https://github.com/login", "top-secret-pw")
    client = TestClient(orch_main.app)

    # Vault fill: exact origin succeeds WITHOUT ever leaking secret in JSON response
    ok = client.post("/api/auth/vault/fill", json={"alias": "github", "active_url": "https://github.com/login"})
    assert ok.status_code == 200
    assert "top-secret-pw" not in ok.text
    assert ok.json()["status"] == "injected_via_cdp_outside_llm_context"

    # Vault fill: phishing origin rejected 403
    bad_origin = client.post(
        "/api/auth/vault/fill",
        json={"alias": "github", "active_url": "https://github.com.phish.test/login"},
    )
    assert bad_origin.status_code == 403

    # Vault fill: missing alias returns 404
    missing = client.post(
        "/api/auth/vault/fill",
        json={"alias": "nonexistent", "active_url": "https://github.com/login"},
    )
    assert missing.status_code == 404

    # Gate resolve: MCP call blocked with 403
    req, nonce = orch_main.reviewing_gate.open_gate(
        action_type="send_message", summary="Send mail", reason="External send"
    )
    mcp_attempt = client.post(
        "/api/gate/resolve",
        json={"gate_id": req.gate_id, "approved": True, "physical_click": False, "source": "mcp_tool", "nonce": nonce},
    )
    assert mcp_attempt.status_code == 403

    # Gate resolve: forged nonce rejected 403
    forged = client.post(
        "/api/gate/resolve",
        json={
            "gate_id": req.gate_id,
            "approved": True,
            "physical_click": True,
            "source": "physical_browser_click",
            "nonce": "wrong",
        },
    )
    assert forged.status_code == 403

    # Gate resolve: valid physical click succeeds
    ok_gate = client.post(
        "/api/gate/resolve",
        json={
            "gate_id": req.gate_id,
            "approved": True,
            "physical_click": True,
            "source": "physical_browser_click",
            "nonce": nonce,
        },
    )
    assert ok_gate.status_code == 200
    assert ok_gate.json()["gate"]["status"] == "APPROVED"

    # Gate resolve: unknown gate returns 404
    nf = client.post(
        "/api/gate/resolve",
        json={
            "gate_id": "gate_missing",
            "approved": True,
            "physical_click": True,
            "source": "physical_browser_click",
            "nonce": "x",
        },
    )
    assert nf.status_code == 404


def test_websocket_end_to_end_control_safety_gate_and_abort() -> None:
    _reset_singletons()
    client = TestClient(orch_main.app)

    with client.websocket_connect("/ws/control") as ws:
        hello = ws.receive_json()
        assert hello["type"] == "status"

        # Ping/Pong keep-alive
        ws.send_json({"type": "ping", "ts": 12345})
        pong = ws.receive_json()
        assert pong == {"type": "pong", "ts": 12345}

        # Instant grammar fast-path + Tier 0 invisible Unicode stripping
        ws.send_json({"type": "instant_command", "text": "scroll down\U000E0041"})
        t0_evt = ws.receive_json()
        assert t0_evt["type"] == "safety_event" and t0_evt["event"]["tier"] == "tier0"
        hud_inst = ws.receive_json()
        assert hud_inst["type"] == "hud_event" and "Fast-Path: scroll_down" in hud_inst["event"]["text"]

        # Safe normal task -> budget_update + hud_event
        ws.send_json({"type": "task", "text": "open github repository issues", "mode": "ptt_lean"})
        b1 = ws.receive_json()
        assert b1["type"] == "budget_update" and b1["budget"]["stepsUsed"] == 1
        h1 = ws.receive_json()
        assert h1["type"] == "hud_event" and h1["event"]["type"] == "circle"

        # Irreversible task -> reviewing_gate -> spoofed non-physical click MUST NOT destroy real nonce!
        ws.send_json({"type": "task", "text": "send email to billing@example.com", "mode": "gemini_live_1"})
        b2 = ws.receive_json()
        assert b2["type"] == "budget_update"
        gate_msg = ws.receive_json()
        assert gate_msg["type"] == "reviewing_gate"
        gate_id = gate_msg["request"]["gateId"]

        ws.send_json({"type": "approval_response", "gateId": gate_id, "approved": True, "physicalClick": False})
        blocked = ws.receive_json()
        assert blocked["type"] == "safety_event" and blocked["event"]["verdict"] == "block"

        # Real physical click MUST still succeed after the spoofed attempt!
        ws.send_json({"type": "approval_response", "gateId": gate_id, "approved": True, "physicalClick": True})
        approved = ws.receive_json()
        assert approved["type"] == "reviewing_gate" and approved["request"]["status"] == "APPROVED"

        # Double-Esc ABORT cancels pending gate cleanly
        ws.send_json({"type": "task", "text": "delete temp backup file", "mode": "gemini_live_1"})
        assert ws.receive_json()["type"] == "budget_update"
        g2 = ws.receive_json()
        assert g2["type"] == "reviewing_gate"

        ws.send_json({"type": "abort", "reason": "double_esc"})
        ack = ws.receive_json()
        assert ack["type"] == "abort_ack" and ack["abortedGates"] == 1 and ack["latencyMs"] < 50.0


def test_websocket_circuit_breaker_blocks_further_tasks_when_tripped() -> None:
    _reset_singletons()
    orch_main.circuit_breaker = RunCircuitBreaker(max_steps=1, max_spend_usd=0.05)
    client = TestClient(orch_main.app)

    with client.websocket_connect("/ws/control") as ws:
        ws.receive_json()  # status
        ws.send_json({"type": "task", "text": "open docs page", "mode": "ptt_lean"})
        assert ws.receive_json()["type"] == "budget_update"
        assert ws.receive_json()["type"] == "hud_event"

        # 2nd step trips MAX_STEPS=1 -> MUST fail closed with safety block (NOT dispatch HUD!)
        ws.send_json({"type": "task", "text": "open another tab", "mode": "ptt_lean"})
        b = ws.receive_json()
        assert b["type"] == "budget_update" and b["budget"]["tripped"] is True
        block_evt = ws.receive_json()
        assert block_evt["type"] == "safety_event" and block_evt["event"]["verdict"] == "block"


def test_latency_slas_for_instant_grammar_and_tier0_sanitizer() -> None:
    samples_grammar: list[float] = []
    for _ in range(300):
        t0 = time.perf_counter()
        res = parse_instant_command("scroll down")
        samples_grammar.append((time.perf_counter() - t0) * 1000.0)
        assert res.matched is True

    samples_t0: list[float] = []
    sample_payload = "Invoice data " * 30 + "\U000E0041<div style='display:none'>evil</div>![a](https://x.test/1)"
    for _ in range(300):
        t0 = time.perf_counter()
        sanitize_untrusted_text(sample_payload)
        samples_t0.append((time.perf_counter() - t0) * 1000.0)

    p95_grammar = sorted(samples_grammar)[int(len(samples_grammar) * 0.95)]
    p95_t0 = sorted(samples_t0)[int(len(samples_t0) * 0.95)]
    assert p95_grammar < 1.0, f"Instant grammar p95 too slow: {p95_grammar:.3f} ms"
    assert p95_t0 < 2.0, f"Tier 0 sanitizer p95 too slow: {p95_t0:.3f} ms (median={statistics.median(samples_t0):.3f} ms)"


def test_http_burst_load_smoke() -> None:
    _reset_singletons()
    client = TestClient(orch_main.app)
    latencies: list[float] = []
    for _ in range(50):
        t0 = time.perf_counter()
        r = client.get("/health")
        latencies.append((time.perf_counter() - t0) * 1000.0)
        assert r.status_code == 200
    p95 = sorted(latencies)[int(len(latencies) * 0.95)]
    assert p95 < 50.0, f"/health burst p95 exceeded 50ms: {p95:.2f} ms"
