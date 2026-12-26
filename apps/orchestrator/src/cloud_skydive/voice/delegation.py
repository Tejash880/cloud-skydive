"""Split-brain delegation protocol for gpt-live-1.2 & Gemini Live NON_BLOCKING calls."""

from __future__ import annotations

import uuid
from dataclasses import dataclass

from cloud_skydive.instant_grammar import parse_instant_command
from cloud_skydive.router.model_router import select_model_route
from cloud_skydive.safety.tier0_sanitizer import sanitize_untrusted_text
from cloud_skydive.safety.tier1_classifier import PromptInjectionClassifier
from cloud_skydive.safety.tier3_gate import IRREVERSIBLE_ACTIONS


@dataclass(frozen=True)
class DelegationPlan:
    task_id: str
    sanitized_goal: str
    layer: str
    model: str
    requires_reviewing_gate: bool
    suspected_action_type: str | None
    tier0_flags: tuple[str, ...]
    tier1_flagged: bool
    hud_label: str


def _detect_irreversible(text: str) -> str | None:
    lower = text.lower()
    if any(k in lower for k in ("pay ", "checkout", "purchase", "transfer", "upi", "stripe")):
        return "submit_payment"
    if any(k in lower for k in ("delete ", "remove file", "rm ", "wipe")):
        return "delete_file"
    if any(k in lower for k in ("send email", "send message", "post tweet", "reply to", "submit form")):
        return "send_message"
    if any(k in lower for k in ("upload ", "attach file")):
        return "file_upload"
    if any(k in lower for k in ("login", "sign in", "password")):
        return "auth_login"
    if any(k in lower for k in ("sudo ", "chmod ", "write script", "shell")):
        return "shell_write"
    return None


def build_delegation_plan(
    utterance: str,
    *,
    lean_mode: bool = False,
    classifier: PromptInjectionClassifier | None = None,
) -> DelegationPlan:
    task_id = f"task_{uuid.uuid4().hex[:10]}"
    t0 = sanitize_untrusted_text(utterance)
    instant = parse_instant_command(t0.sanitized_text)

    if instant.matched and instant.command is not None:
        return DelegationPlan(
            task_id=task_id,
            sanitized_goal=t0.sanitized_text,
            layer="instant_grammar",
            model="deterministic-regex",
            requires_reviewing_gate=False,
            suspected_action_type=None,
            tier0_flags=t0.flags,
            tier1_flagged=False,
            hud_label=f"Instant: {instant.command} ({instant.decision_latency_ms:.2f} ms)",
        )

    clf = classifier or PromptInjectionClassifier()
    t1 = clf.classify_sync_heuristic(t0.sanitized_text)
    suspected = _detect_irreversible(t0.sanitized_text)
    lower = t0.sanitized_text.lower()

    if any(k in lower for k in ("figma", "canva", "canvas", "draw", "chart", "excalidraw", "icon")):
        layer = "layer3_vision"
        route = select_model_route("high_stakes_vision" if "critical" in lower else "hybrid_default", lean_mode=lean_mode)
    elif any(k in lower for k in ("libreoffice", "vs code", "vscode", "gimp", "file manager", "terminal")):
        layer = "layer2_atspi"
        route = select_model_route("hybrid_default", lean_mode=lean_mode)
    else:
        layer = "layer1_cdp"
        route = select_model_route("simple_dom" if len(t0.sanitized_text) < 50 else "hybrid_default", lean_mode=lean_mode)

    requires_gate = t1.flagged or (suspected in IRREVERSIBLE_ACTIONS)
    return DelegationPlan(
        task_id=task_id,
        sanitized_goal=t0.sanitized_text,
        layer=layer,
        model=route.model,
        requires_reviewing_gate=requires_gate,
        suspected_action_type=suspected or ("shell_write" if t1.flagged else None),
        tier0_flags=t0.flags,
        tier1_flagged=t1.flagged,
        hud_label=f"{layer} -> {route.model}",
    )
