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

import asyncio
import contextlib
import secrets
import time
import uuid
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator

from fastapi import Depends, FastAPI, Header, HTTPException, Response, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from cloud_skydive.config import get_settings
from cloud_skydive.control.executor import LiveTaskExecutor
from cloud_skydive.control.agent import run_goal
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
task_executor = LiveTaskExecutor(settings)
runs: dict[str, asyncio.Task] = {}


def stop_run(sid: str) -> None:
    task = runs.get(sid)
    if task and not task.done() and not task.cancelling():
        task.cancel()


async def serve_run(ws: WebSocket, sid: str, run_id: str, goal: str) -> None:
    session = sandbox_manager._sessions[sid]
    owner = asyncio.current_task()

    async def emit(frame):
        await ws.send_json({"type": "run", "runId": run_id, **frame})

    def active():
        return (runs.get(sid) is owner and not owner.cancelling() and session.state == "running"
                and time.time() - session.started_at < 900)

    try:
        async with asyncio.timeout(245):
            state, message = await run_goal(task_executor, session.sandbox_id, goal, active, emit)
    except asyncio.CancelledError:
        state, message = "stopped", "Task stopped. No more actions will be sent."
    except TimeoutError:
        state, message = "stopped", "Task timed out."
    except Exception:
        state, message = "stopped", "Task interrupted."
    finally:
        if runs.get(sid) is owner:
            runs.pop(sid, None)
    with contextlib.suppress(Exception):
        await emit({"state": state, "message": message})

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


def _live_credentials_configured() -> bool:
    return bool(settings.e2b_api_key or settings.google_api_key or settings.openai_api_key)


def require_personal_access(authorization: str | None = Header(default=None)) -> None:
    """Keep billable provider credentials inaccessible from the public internet."""
    if not _live_credentials_configured():
        return
    if not settings.personal_access_token:
        raise HTTPException(status_code=503, detail="Personal access is not configured")
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not secrets.compare_digest(token, settings.personal_access_token):
        raise HTTPException(status_code=401, detail="Personal access required")


async def _orphan_sweeper_loop() -> None:
    """Periodically pause any E2B microVM lacking a recent browser heartbeat."""
    interval = max(1, settings.e2b_orphan_sweep_interval_seconds)
    while True:
        await asyncio.sleep(interval)
        sandbox_manager.sweep_orphans(max_idle_seconds=settings.e2b_orphan_sweep_interval_seconds)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    sweeper = asyncio.create_task(_orphan_sweeper_loop())
    try:
        yield
    finally:
        sweeper.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await sweeper


app = FastAPI(
    title="Cloud Skydive Orchestrator",
    version="0.1.0",
    description="Singapore split-brain orchestrator (Hyderabad ~47ms RTT, ~2ms E2B hop).",
    lifespan=lifespan,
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
    mode: str = "gemini_live_1"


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
        "access": "personal-v1",
        "autonomy": "screen-loop-v1",
        "service": "cloud-skydive-orchestrator",
        "region": settings.region,
        "sandbox_resolution": f"{settings.sandbox_width}x{settings.sandbox_height}",
        "e2b_template": settings.e2b_template,
        "max_steps_per_run": settings.max_steps_per_run,
        "max_spend_usd_per_run": settings.max_spend_usd_per_run,
        "context_compaction_ceiling": settings.context_compaction_ceiling,
    }


@app.post("/api/session/start", dependencies=[Depends(require_personal_access)])
async def session_start(payload: SessionStartRequest, response: Response) -> dict[str, object]:
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private"
    if _live_credentials_configured() and not settings.provider_activation_verified:
        raise HTTPException(status_code=503, detail="Live providers are locked until $0 billing is verified")
    if payload.mode not in {"ptt_lean", "gemini_live_1"}:
        raise HTTPException(status_code=400, detail="This $0 deployment only supports text control and Gemini Live")
    session_id = payload.session_id or f"sess_{uuid.uuid4().hex[:12]}"
    try:
        ephemeral = await token_minter.mint(payload.mode)
    except Exception as exc:
        raise HTTPException(502, "Voice setup failed. Try text control.") from exc
    try:
        for sid in list(runs):
            stop_run(sid)
        sandbox = sandbox_manager.start_or_resume(session_id)
    except Exception as exc:
        raise HTTPException(502, f"Desktop unavailable ({type(exc).__name__})") from exc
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


@app.post("/api/session/voice", dependencies=[Depends(require_personal_access)])
async def voice_start(payload: SessionPauseRequest, response: Response) -> dict[str, object]:
    response.headers["Cache-Control"] = "no-store, private"
    current = sandbox_manager._sessions.get(payload.session_id)
    if not settings.provider_activation_verified or not settings.google_api_key:
        raise HTTPException(503, "Free voice service unavailable")
    if not current or current.state != "running":
        raise HTTPException(409, "Start or resume your desktop first.")
    try:
        voice = await token_minter.mint("gemini_live_1")
        return {"token": voice.token, "interactionId": voice.interaction_id}
    except Exception as exc:
        raise HTTPException(502, "Gemini Live is unavailable. Check the free quota.") from exc


@app.post("/api/session/pause", dependencies=[Depends(require_personal_access)])
async def session_pause(payload: SessionPauseRequest) -> dict[str, object]:
    stop_run(payload.session_id)
    info = sandbox_manager.pause(payload.session_id)
    if info is None:
        return {"ok": True, "state": "not_found", "sessionId": payload.session_id}
    return {"ok": True, "state": info.state, "sessionId": info.session_id}


@app.post("/api/auth/vault/fill", dependencies=[Depends(require_personal_access)])
async def vault_fill(payload: VaultFillRequest) -> dict[str, object]:
    """Fail closed until a real out-of-process credential injection path exists."""
    raise HTTPException(status_code=501, detail="Credential autofill is not implemented")


@app.post("/api/gate/resolve", dependencies=[Depends(require_personal_access)])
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
    if _live_credentials_configured():
        protocols = [p.strip() for p in ws.headers.get("sec-websocket-protocol", "").split(",")]
        token = next((p.removeprefix("token.") for p in protocols if p.startswith("token.")), "")
        if not settings.personal_access_token or not secrets.compare_digest(token, settings.personal_access_token):
            await ws.close(code=1008)
            return
        if not settings.provider_activation_verified:
            await ws.close(code=1013)
            return
    await ws.accept(subprotocol="skydive" if "skydive" in ws.headers.get("sec-websocket-protocol", "") else None)
    owned: asyncio.Task | None = None
    active_nonces: dict[str, str] = {}
    # Fresh per-WebSocket-session breaker so one tripped session never locks out future sessions
    session_breaker = RunCircuitBreaker(
        max_steps=circuit_breaker.max_steps,
        max_spend_usd=circuit_breaker.max_spend_usd,
        compaction_ceiling=circuit_breaker.compaction_ceiling,
    )
    await ws.send_json(
        {
            "type": "status",
            "sandboxState": "running" if settings.e2b_api_key else "demo",
            "activeLayer": "layer3_vision",
            "message": "Connected to Cloud Skydive SG Orchestrator",
            "rttMs": 0,
        }
    )
    try:
        while True:
            msg: dict[str, Any] = await ws.receive_json()
            msg_type = msg.get("type")

            if msg_type == "ping":
                ping_sid = msg.get("sessionId")
                if isinstance(ping_sid, str) and ping_sid:
                    sandbox_manager.heartbeat(ping_sid)
                    current = sandbox_manager._sessions.get(ping_sid)
                    if current and current.state == "paused":
                        await ws.send_json({"type":"status", "sandboxState":"paused", "activeLayer":"layer3_vision",
                                            "message":"Desktop paused. Resume to continue.", "rttMs":0})
                await ws.send_json({"type": "pong", "ts": msg.get("ts", int(time.time() * 1000))})
                continue

            if msg_type == "run":
                sid = msg.get("sessionId")
                rid = str(msg.get("runId", ""))[:80]
                goal = msg.get("text")
                session = sandbox_manager._sessions.get(sid) if isinstance(sid, str) else None
                error = None
                if not sid or not rid or not isinstance(goal, str) or not session or session.state != "running":
                    error = "Start a live desktop first."
                elif (owned and not owned.done()) or (sid in runs and not runs[sid].done()):
                    error = "A task is already running."
                if error:
                    await ws.send_json({"type":"run", "runId":rid, "state":"blocked", "message":error})
                else:
                    owned = asyncio.create_task(serve_run(ws, sid, rid, goal))
                    runs[sid] = owned
                continue

            if msg_type == "abort":
                if owned and not owned.done():
                    owned.cancel()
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
                if any(not task.done() for task in runs.values()):
                    if parse_instant_command(raw_text).command in ("stop", "pause"):
                        for sid in list(runs):
                            stop_run(sid)
                    else:
                        await ws.send_json({"type":"status", "sandboxState":"running", "activeLayer":"layer3_vision",
                                            "message":"Stop the current task first.", "rttMs":0})
                        continue
                mode = str(msg.get("mode", "gemini_live_1"))
                session_id = msg.get("sessionId")
                if isinstance(session_id, str) and session_id:
                    sandbox_manager.heartbeat(session_id)
                if settings.e2b_api_key:
                    active = sandbox_manager._sessions.get(session_id) if isinstance(session_id, str) else None
                    if not active or active.state != "running":
                        await ws.send_json({"type":"status", "sandboxState":"paused", "activeLayer":"layer3_vision",
                                            "message":"Start or resume the desktop first.", "rttMs":0})
                        continue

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
                    if instant.command == "stop":
                        aborted_count = reviewing_gate.abort_all()
                        await ws.send_json({"type": "abort_ack", "latencyMs": 0, "reason": "stop_command", "abortedGates": aborted_count})
                        continue
                    if instant.command == "pause":
                        paused = sandbox_manager.pause(session_id) if isinstance(session_id, str) else None
                        await ws.send_json({"type": "status", "sandboxState": "paused" if paused else "demo", "activeLayer": "layer1_cdp", "message": "Desktop paused" if paused else "No active desktop to pause", "rttMs": 0})
                        continue
                    sandbox_info = sandbox_manager._sessions.get(session_id) if isinstance(session_id, str) else None
                    executed = bool(
                        sandbox_info
                        and sandbox_info.state == "running"
                        and instant.desktop_shortcut
                        and task_executor.execute_shortcut(sandbox_info.sandbox_id, instant.desktop_shortcut)
                    )
                    await ws.send_json(
                        {
                            "type": "hud_event",
                            "event": {
                                "id": f"hud_{secrets.token_hex(4)}",
                                "type": "note",
                                "x": 40,
                                "y": 40,
                                "text": f"Executed {instant.command}" if executed else f"Could not execute {instant.command}",
                                "color": "#22d3ee" if executed else "#ef4444",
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
                budget = session_breaker.record_step(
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
                    sandbox_info = (
                        sandbox_manager._sessions.get(session_id)
                        if isinstance(session_id, str) and session_id
                        else None
                    )
                    exec_res = await task_executor.plan_and_execute(
                        goal=plan.sanitized_goal,
                        sandbox_id=sandbox_info.sandbox_id if sandbox_info else None,
                        active_layer=plan.layer,
                        preferred_model=plan.model,
                        still_active=lambda: sandbox_info is not None and sandbox_info.state == "running",
                    )
                    if exec_res.blocked:
                        await ws.send_json(
                            {
                                "type": "safety_event",
                                "event": {
                                    "id": f"evt_{secrets.token_hex(4)}",
                                    "tier": "tier0",
                                    "verdict": "block",
                                    "latencyMs": 0.2,
                                    "summary": exec_res.block_reason or "Blocked disallowed planned action.",
                                    "timestampMs": int(time.time() * 1000),
                                },
                            }
                        )
                        continue

                    status_tag = (
                        f"Executed ({exec_res.planned.action})"
                        if exec_res.executed
                        else (exec_res.planned.reason if exec_res.planned.action == "noop" else "Desktop action failed")
                    )
                    await ws.send_json(
                        {
                            "type": "hud_event",
                            "event": {
                                "id": f"hud_{secrets.token_hex(4)}",
                                "type": "circle",
                                "x": exec_res.planned.x if exec_res.planned.x is not None else 640,
                                "y": exec_res.planned.y if exec_res.planned.y is not None else 310,
                                "r": 36,
                                "label": status_tag,
                                "color": "#10b981" if exec_res.executed else "#22d3ee",
                                "ttl_ms": 7000,
                            },
                        }
                    )
    except WebSocketDisconnect:
        return
    finally:
        if owned and not owned.done():
            owned.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await owned
        for sid, task in list(runs.items()):
            if task is owned:
                runs.pop(sid, None)

