"""Layer 3 — Anthropic computer_toolset_20260801 GA visual grounding driver.

Enforces BOTH strict GA API rules from the blueprint:
1. Pin resolution to 1280x800 or 1280x720 (rejects >2576 px long edge or >4784 visual tokens;
   >20 image requests capped at 2000 px per side).
2. Execute batched tool_use blocks strictly sequentially — if action k fails, return
   is_error=True and reply to every remaining block with the exact string:
   "Not executed: an earlier computer action in this turn failed."
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Callable

EXACT_BATCH_SKIP_MESSAGE = "Not executed: an earlier computer action in this turn failed."
GA_MAX_LONG_EDGE_PX = 2576
GA_MAX_LONG_EDGE_MANY_IMAGES_PX = 2000
GA_MAX_VISUAL_TOKENS = 4784


def validate_ga_image_dimensions(width: int, height: int, *, image_count: int = 1) -> tuple[bool, str]:
    if width <= 0 or height <= 0:
        return False, "invalid_dimensions"
    long_edge = max(width, height)
    cap = GA_MAX_LONG_EDGE_MANY_IMAGES_PX if image_count > 20 else GA_MAX_LONG_EDGE_PX
    if long_edge > cap:
        return False, f"long_edge_exceeds_ga_limit:{long_edge}>{cap}"
    # Conservative token estimate matching tile/patch scaling
    est_tokens = math.ceil((width * height) / 750)
    if est_tokens > GA_MAX_VISUAL_TOKENS:
        return False, f"visual_tokens_exceed_ga_limit:{est_tokens}>{GA_MAX_VISUAL_TOKENS}"
    return True, "ok"


@dataclass(frozen=True)
class BatchActionResult:
    tool_use_id: str
    is_error: bool
    content: str


def execute_vision_batch_sequential(
    tool_blocks: list[dict[str, Any]],
    executor: Callable[[dict[str, Any]], str],
) -> list[BatchActionResult]:
    """Run batched computer tool_use actions strictly sequentially with GA failure semantics."""
    results: list[BatchActionResult] = []
    earlier_failed = False

    for block in tool_blocks:
        tool_id = str(block.get("id", "unknown"))
        if earlier_failed:
            results.append(
                BatchActionResult(
                    tool_use_id=tool_id,
                    is_error=True,
                    content=EXACT_BATCH_SKIP_MESSAGE,
                )
            )
            continue
        try:
            output = executor(block)
            results.append(BatchActionResult(tool_use_id=tool_id, is_error=False, content=output))
        except Exception as exc:
            earlier_failed = True
            results.append(
                BatchActionResult(
                    tool_use_id=tool_id,
                    is_error=True,
                    content=f"Action failed: {exc}",
                )
            )

    return results
