"""Four-tier model router balancing accuracy, latency, and Dec 2026 API costs."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Literal

TaskComplexity = Literal["verify", "simple_dom", "hybrid_default", "high_stakes_vision", "injection_fallback"]


@dataclass(frozen=True)
class ModelRoute:
    tier: TaskComplexity
    provider: Literal["openai", "anthropic", "google"]
    model: str
    effort: Literal["low", "medium"] | None
    input_per_m_usd: float
    cached_input_per_m_usd: float
    output_per_m_usd: float
    note: str


def gemini_38_flash_rate(as_of: date | None = None) -> tuple[float, float, bool]:
    """Track Jan 1, 2027 2x introductory price expiration ($0.75/$3.75 -> $1.50/$7.50)."""
    d = as_of or date.today()
    if d >= date(2027, 1, 1):
        return 1.50, 7.50, True
    return 0.75, 3.75, False


def select_model_route(
    complexity: TaskComplexity,
    *,
    lean_mode: bool = False,
) -> ModelRoute:
    if complexity == "verify":
        return ModelRoute(
            tier="verify",
            provider="openai",
            model="decisions-api",
            effort=None,
            input_per_m_usd=0.10,
            cached_input_per_m_usd=0.01,
            output_per_m_usd=0.0,
            note="~10x faster than Responses API (5 typed judgments in ~736 ms).",
        )
    if complexity == "simple_dom":
        return ModelRoute(
            tier="simple_dom",
            provider="openai",
            model="gpt-6-luna",
            effort="low",
            input_per_m_usd=0.10,
            cached_input_per_m_usd=0.01,
            output_per_m_usd=0.50,
            note="Ultra-cheap DOM router; avoids Haiku 5.5 100K 5x cliff.",
        )
    if complexity == "high_stakes_vision":
        return ModelRoute(
            tier="high_stakes_vision",
            provider="anthropic",
            model="claude-opus-5-6",
            effort="low",
            input_per_m_usd=4.00,
            cached_input_per_m_usd=0.20,
            output_per_m_usd=20.00,
            note="89.9% offline OSWorld 2.1; prefer Vertex/Bedrock for ZDR & lower TTFT.",
        )
    if complexity == "injection_fallback":
        return ModelRoute(
            tier="injection_fallback",
            provider="google",
            model="gemini-4-hydrogen",
            effort=None,
            input_per_m_usd=1.50,
            cached_input_per_m_usd=0.075,
            output_per_m_usd=7.50,
            note="GA Computer Use + opt-in screenshot prompt-injection scanning.",
        )

    if lean_mode:
        return ModelRoute(
            tier="hybrid_default",
            provider="openai",
            model="gpt-6.1-terra",
            effort="medium",
            input_per_m_usd=1.00,
            cached_input_per_m_usd=0.05,
            output_per_m_usd=5.00,
            note="Half Sonnet rate; enforce 180K compaction ceiling below 272K 2x trapdoor.",
        )

    return ModelRoute(
        tier="hybrid_default",
        provider="anthropic",
        model="claude-sonnet-5-6",
        effort="medium",
        input_per_m_usd=2.00,
        cached_input_per_m_usd=0.10,
        output_per_m_usd=10.00,
        note="Cap at Medium effort — at High, Opus 5.6 Low scores higher at ~same cost.",
    )
