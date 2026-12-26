"""Context compactor enforcing a hard 180K-200K token ceiling.

Avoids OpenAI's 272K token cliff (where gpt-6.1-terra / sol / astra reprice the
ENTIRE request at 2x input/cache and 1.5x output — +80.9% cost at 275K vs 270K).
Retains only the last 3-5 raw screenshots and folds older visuals into breadcrumbs.
"""

from __future__ import annotations

from dataclasses import dataclass, replace


@dataclass(frozen=True)
class ContextTurn:
    role: str
    text: str
    estimated_tokens: int
    has_screenshot: bool = False
    screenshot_breadcrumb: str | None = None


def compact_context(
    turns: list[ContextTurn],
    *,
    token_ceiling: int = 180_000,
    max_retained_screenshots: int = 4,
) -> tuple[list[ContextTurn], int, int]:
    """Return (compacted_turns, total_tokens, retained_screenshots)."""
    result = list(turns)

    # Pass 1: retain only the newest N raw screenshots; fold older ones into text breadcrumbs
    seen_screenshots = 0
    for idx in range(len(result) - 1, -1, -1):
        turn = result[idx]
        if turn.has_screenshot:
            seen_screenshots += 1
            if seen_screenshots > max_retained_screenshots:
                breadcrumb = turn.screenshot_breadcrumb or f"[Visual turn compacted: {turn.text[:80]}]"
                result[idx] = replace(
                    turn,
                    text=breadcrumb,
                    has_screenshot=False,
                    estimated_tokens=max(24, len(breadcrumb) // 4),
                )

    # Pass 2: if still above 180K ceiling, fold oldest turns until comfortably below ceiling
    total = sum(t.estimated_tokens for t in result)
    fold_idx = 0
    while total > token_ceiling and fold_idx < len(result) - 2:
        old = result[fold_idx]
        if not old.text.startswith("[Compacted]"):
            summary = f"[Compacted] {old.role}: {old.text[:60]}"
            new_tokens = max(16, len(summary) // 4)
            result[fold_idx] = ContextTurn(
                role=old.role,
                text=summary,
                estimated_tokens=new_tokens,
                has_screenshot=False,
            )
            total -= old.estimated_tokens - new_tokens
        fold_idx += 1

    retained = sum(1 for t in result if t.has_screenshot)
    return result, total, retained
