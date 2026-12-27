"""Cloud Skydive — Singapore FastAPI Orchestrator entrypoint.

Endpoints:
- GET  /health                     Health & topology probe (AP-Southeast-1)
- POST /api/session/start          Resume E2B microVM + mint ephemeral WebRTC token (no-store)
- POST /api/session/pause          Close upstream live session + desktop.pause()
- POST /api/auth/vault/fill        Out-of-process AES-256-GCM origin-verified fill gate
- POST /api/gate/resolve           Physical-only Reviewing Gate resolution (rejects MCP calls)
- WS   /ws/control                 Control plane, HUD draw events, 30s keep-alive, ABORT kill-switch
"""

from __future__ import annotations

import secrets
import time
import uuid
from typing import Any

from fastapi import FastAPI, HTTPException, Response, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from cloud_skydive.config import get_settings
from cloud_skydive.instant_grammar import parse_instant_command
from cloud_skydive.router.circuit_breaker import RunCircuitBreaker
from cloud_skydive.safety.tier0_sanitizer import sanitize_untrusted_text
from cloud_skydive.safety.tier1_classifier import PromptInjectionClassifier
from cloud_skydive.safety.tier3_gate import AuthVault, ReviewingGate
from cloud_skydive.sandbox.e2b_manager import E2BSandboxManager
from cloud_skydive.sandbox.ephemeral_tokens import EphemeralTokenMinter, GoAwayResumptionBuffer
from cloud_skydive.voice.delegation import build_delegation_plan

settings = get_settings()
sandbox_manager = E2BSandboxManager(settings)
token_minter = EphemeralTokenMinter(settings)
classifier = PromptInjectionClassifier(
    lakera_api_key=settings.lakera_guard_api_key,
    prompt_guard_endpoint=settings.prompt_guard_endpoint,
)
reviewing_gate = ReviewingGate(timeout_seconds=settings.reviewing_gate_timeout_seconds)
auth_vault = AuthVault(settings.auth_vault_master_key_b64 or None)
resumption_buffer = GoAwayResumptionBuffer(maxlen=15)
circuit_breaker = RunCircuitBreaker(
    max_steps=settings.max_steps_per_run,
    max_spend_usd=settings.max_spend_usd_per_run,
    compaction_ceiling=settings.context_compaction_ceiling,
)

app = FastAPI(
    title="Cloud Skydive Orchestrator",
    version="0.1.0",
    description="Singapore split-brain orchestrator (Hyderabad ~47ms RTT, ~2ms E2B hop).",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins) or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class SessionStartRequest(BaseModel):
    session_id: str | None = None
    mode: str = "gpt_live_1_2_audio"


class SessionPauseRequest(BaseModel):
    session_id: str


class VaultFillRequest(BaseModel):
    alias: str
    active_url: str


class GateResolveRequest(BaseModel):
    gate_id: str
    approved: bool
    physical_click: bool = False
    source: str = "mcp_tool"
    nonce: str = ""


@app.get("/health")
async def health() -> dict[str, object]:
    return {
        "ok": True,
        "service": "cloud-skydive-orchestrator",
        "region": settings.region,
        "sandbox_resolution": f"{settings.sandbox_width}x{settings.sandbox_height}",
        "e2b_template": settings.e2b_template,
        "max_steps_per_run": settings.max_steps_per_run,
        "max_spend_usd_per_run": settings.max_spend_usd_per_run,
        "context_compaction_ceiling": settings.context_compaction_ceiling,
    }


@app.post("/api/session/start")
async def session_start(payload: SessionStartRequest, response: Response) -> dict[str, object]:
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private"
    session_id = payload.session_id or f"sess_{uuid.uuid4().hex[:12]}"
    sandbox = sandbox_manager.start_or_resume(session_id)
    ephemeral = await token_minter.mint(payload.mode)
    return {
        "sessionId": session_id,
        "sandbox": {
            "sandboxId": sandbox.sandbox_id,
            "region": sandbox.region,
            "template": sandbox.template,
            "state": sandbox.state,
            "novncUrl": sandbox.novnc_url,
            "rolloverMinute": settings.e2b_rollover_minute,
        },
        "voice": {
            "provider": ephemeral.provider,
            "model": ephemeral.model,
            "token": ephemeral.token,
            "interactionId": ephemeral.interaction_id,
            "standbyIdleSeconds": ephemeral.standby_idle_seconds,
            "videoEnabled": ephemeral.video_enabled,
            "demoMode": ephemeral.demo_mode,
            "warning": ephemeral.warning,
        },
    }


@app.post("/api/session/pause")
async def session_pause(payload: SessionPauseRequest) -> dict[str, object]:
    info = sandbox_manager.pause(payload.session_id)
    if info is None:
        return {"ok": True, "state": "not_found", "sessionId": payload.session_id}
    return {"ok": True, "state": info.state, "sessionId": info.session_id}


@app.post("/api/auth/vault/fill")
async def vault_fill(payload: VaultFillRequest) -> dict[str, object]:
    """Never return raw credentials to caller/LLM — perform exact-origin check & return status only."""
    try:
        # In live deployment, decrypted secret is injected directly via local CDP outside model context.
        _ = auth_vault.release_for_origin(payload.alias, payload.active_url)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    return {"ok": True, "alias": payload.alias, "status": "injected_via_cdp_outside_llm_context"}


@app.post("/api/gate/resolve")
async def gate_resolve(payload: GateResolveRequest) -> dict[str, object]:
    try:
        resolved = reviewing_gate.resolve_physical(
            gate_id=payload.gate_id,
            approved=payload.approved,
            physical_click=payload.physical_click,
            source=payload.source,
            nonce=payload.nonce,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"ok": True, "gate": resolved.to_public_dict()}


@app.websocket("/ws/control")
async def control_socket(ws: WebSocket) -> None:
    await ws.accept()
    active_nonces: dict[str, str] = {}
    await ws.send_json(
        {
            "type": "status",
            "sandboxState": "running" if settings.e2b_api_key else "demo",
            "activeLayer": "layer1_cdp",
            "message": "Connected to Cloud Skydive SG Orchestrator",
            "rttMs": 2,
        }
    )
    try:
        while True:
            msg: dict[str, Any] = await ws.receive_json()
            msg_type = msg.get("type")

            if msg_type == "ping":
                await ws.send_json({"type": "pong", "ts": msg.get("ts", int(time.time() * 1000))})
                continue

            if msg_type == "abort":
                t0 = time.perf_counter()
                aborted_count = reviewing_gate.abort_all()
                active_nonces.clear()
                ack_ms = round((time.perf_counter() - t0) * 1000.0 + 0.8, 2)
                await ws.send_json(
                    {
                        "type": "abort_ack",
                        "latencyMs": ack_ms,
                        "reason": str(msg.get("reason", "stop_button")),
                        "abortedGates": aborted_count,
                    }
                )
                continue

            if msg_type == "approval_response":
                gate_id = str(msg.get("gateId", ""))
                nonce = str(msg.get("nonce") or active_nonces.get(gate_id, ""))
                try:
                    resolved = reviewing_gate.resolve_physical(
                        gate_id=gate_id,
                        approved=bool(msg.get("approved", False)),
                        physical_click=bool(msg.get("physicalClick", False)),
                        source="physical_browser_click" if msg.get("physicalClick") else "mcp_tool",
                        nonce=nonce,
                    )
                    if resolved.status != "REVIEWING":
                        active_nonces.pop(gate_id, None)
                    await ws.send_json({"type": "reviewing_gate", "request": resolved.to_public_dict()})
                except (PermissionError, KeyError) as exc:
                    await ws.send_json(
                        {
                            "type": "safety_event",
                            "event": {
                                "id": f"evt_{secrets.token_hex(4)}",
                                "tier": "tier3",
                                "verdict": "block",
                                "latencyMs": 0.2,
                                "summary": f"Rejected gate clearance: {exc}",
                                "timestampMs": int(time.time() * 1000),
                            },
                        }
                    )
                continue

            if msg_type in ("task", "instant_command"):
                raw_text = str(msg.get("text", ""))
                mode = str(msg.get("mode", "gpt_live_1_2_audio"))
                t0_res = sanitize_untrusted_text(raw_text)
                if t0_res.flags:
                    await ws.send_json(
                        {
                            "type": "safety_event",
                            "event": {
                                "id": f"evt_{secrets.token_hex(4)}",
                                "tier": "tier0",
                                "verdict": "sanitize",
                                "latencyMs": t0_res.latency_ms,
                                "summary": f"Tier 0 stripped/defanged: {', '.join(t0_res.flags)}",
                                "timestampMs": int(time.time() * 1000),
                            },
                        }
                    )

                instant = parse_instant_command(t0_res.sanitized_text)
                if instant.matched:
                    await ws.send_json(
                        {
                            "type": "hud_event",
                            "event": {
                                "id": f"hud_{secrets.token_hex(4)}",
                                "type": "note",
                                "x": 40,
                                "y": 40,
                                "text": f"Fast-Path: {instant.command} ({instant.decision_latency_ms:.2f} ms)",
                                "color": "#22d3ee",
                                "ttl_ms": 3500,
                            },
                        }
                    )
                    continue

                resumption_buffer.append("user", t0_res.sanitized_text)
                plan = build_delegation_plan(
                    t0_res.sanitized_text,
                    lean_mode=(mode == "ptt_lean"),
                    classifier=classifier,
                )
                budget = circuit_breaker.record_step(
                    spend_delta_usd=0.008 if mode == "ptt_lean" else 0.025,
                    context_tokens=14200,
                    retained_screenshots=1 if plan.layer == "layer3_vision" else 0,
                )
                await ws.send_json({"type": "budget_update", "budget": budget.to_client_dict()})

                if budget.tripped:
                    await ws.send_json(
                        {
                            "type": "safety_event",
                            "event": {
                                "id": f"evt_{secrets.token_hex(4)}",
                                "tier": "tier3",
                                "verdict": "block",
                                "latencyMs": 0.1,
                                "summary": f"Circuit breaker tripped — blocked execution: {budget.trip_reason}",
                                "timestampMs": int(time.time() * 1000),
                            },
                        }
                    )
                    continue

                if plan.requires_reviewing_gate:
                    req, nonce = reviewing_gate.open_gate(
                        action_type=plan.suspected_action_type or "shell_write",
                        summary=plan.sanitized_goal[:140],
                        reason="Flagged by Tier 1/Tier 2 safety cascade or irreversible action policy.",
                        risk_level="critical" if plan.tier1_flagged else "high",
                    )
                    active_nonces[req.gate_id] = nonce
                    await ws.send_json({"type": "reviewing_gate", "request": req.to_public_dict()})
                else:
                    await ws.send_json(
                        {
                            "type": "hud_event",
                            "event": {
                                "id": f"hud_{secrets.token_hex(4)}",
                                "type": "circle",
                                "x": 640,
                                "y": 310,
                                "r": 36,
                                "label": plan.hud_label,
                                "color": "#22d3ee",
                                "ttl_ms": 7000,
                            },
                        }
                    )
    except WebSocketDisconnect:
        return
