"""Cheapest-first 4-step post-action verification funnel.

1. Structural State Delta (0 tokens): URL, DOM mutation, focused ARIA / AT-SPI widget
2. Fast Framebuffer Diff (0 tokens): <6 ms X11 perceptual hash diff
3. Typed Rubric Verification: OpenAI Decisions API ($0.10/M input, ~736 ms)
4. Full Visual Re-Grounding: append screenshot only when Steps 1-3 flag drift
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

VerificationStep = Literal["structural_delta", "phash_diff", "decisions_api", "visual_reground"]


@dataclass(frozen=True)
class VerificationOutcome:
    verified: bool
    step_resolved: VerificationStep
    tokens_burned: int
    needs_visual_reground: bool
    reason: str


class VerificationFunnel:
    def verify(
        self,
        *,
        structural_changed: bool,
        phash_changed: bool,
        high_value_milestone: bool = False,
        rubric_passed: bool | None = None,
    ) -> VerificationOutcome:
        if high_value_milestone and rubric_passed is not None:
            if rubric_passed:
                return VerificationOutcome(
                    verified=True,
                    step_resolved="decisions_api",
                    tokens_burned=180,
                    needs_visual_reground=False,
                    reason="Milestone confirmed via typed Decisions API rubric.",
                )
            return VerificationOutcome(
                verified=False,
                step_resolved="visual_reground",
                tokens_burned=1200,
                needs_visual_reground=True,
                reason="Decisions API flagged milestone mismatch; escalating to fresh screenshot.",
            )

        if structural_changed:
            return VerificationOutcome(
                verified=True,
                step_resolved="structural_delta",
                tokens_burned=0,
                needs_visual_reground=False,
                reason="Verified via URL/DOM/AT-SPI state delta (0 tokens).",
            )

        if phash_changed:
            return VerificationOutcome(
                verified=True,
                step_resolved="phash_diff",
                tokens_burned=0,
                needs_visual_reground=False,
                reason="Verified via <6ms X11 framebuffer perceptual hash diff (0 tokens).",
            )

        return VerificationOutcome(
            verified=False,
            step_resolved="visual_reground",
            tokens_burned=1200,
            needs_visual_reground=True,
            reason="Zero structural and pixel delta after action; escalate to Layer 3 Vision.",
        )
