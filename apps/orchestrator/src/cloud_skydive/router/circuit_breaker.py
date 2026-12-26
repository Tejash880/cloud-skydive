"""Per-run circuit breaker enforcing MAX_STEPS=25 and $2.00 hard spend cap."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class BudgetSnapshot:
    steps_used: int
    max_steps: int
    estimated_spend_usd: float
    max_spend_usd: float
    context_tokens: int
    compaction_ceiling: int
    retained_screenshots: int
    tripped: bool
    trip_reason: str | None = None

    def to_client_dict(self) -> dict[str, object]:
        return {
            "stepsUsed": self.steps_used,
            "maxSteps": self.max_steps,
            "estimatedSpendUsd": round(self.estimated_spend_usd, 4),
            "maxSpendUsd": self.max_spend_usd,
            "contextTokens": self.context_tokens,
            "compactionCeiling": self.compaction_ceiling,
            "retainedScreenshots": self.retained_screenshots,
            "tripped": self.tripped,
            "tripReason": self.trip_reason,
        }


class RunCircuitBreaker:
    def __init__(
        self,
        *,
        max_steps: int = 25,
        max_spend_usd: float = 2.00,
        compaction_ceiling: int = 180_000,
    ) -> None:
        self.max_steps = max_steps
        self.max_spend_usd = max_spend_usd
        self.compaction_ceiling = compaction_ceiling
        self.steps_used = 0
        self.estimated_spend_usd = 0.0
        self.context_tokens = 0
        self.retained_screenshots = 0
        self.tripped = False
        self.trip_reason: str | None = None

    def record_step(
        self,
        *,
        spend_delta_usd: float,
        context_tokens: int = 0,
        retained_screenshots: int = 0,
    ) -> BudgetSnapshot:
        self.steps_used += 1
        self.estimated_spend_usd += max(0.0, spend_delta_usd)
        self.context_tokens = context_tokens
        self.retained_screenshots = retained_screenshots

        if self.steps_used > self.max_steps:
            self.tripped = True
            self.trip_reason = f"MAX_STEPS exceeded ({self.steps_used}/{self.max_steps})"
        elif self.estimated_spend_usd > self.max_spend_usd:
            self.tripped = True
            self.trip_reason = f"MAX_SPEND exceeded (${self.estimated_spend_usd:.2f}/${self.max_spend_usd:.2f})"

        return self.snapshot()

    def snapshot(self) -> BudgetSnapshot:
        return BudgetSnapshot(
            steps_used=self.steps_used,
            max_steps=self.max_steps,
            estimated_spend_usd=self.estimated_spend_usd,
            max_spend_usd=self.max_spend_usd,
            context_tokens=self.context_tokens,
            compaction_ceiling=self.compaction_ceiling,
            retained_screenshots=self.retained_screenshots,
            tripped=self.tripped,
            trip_reason=self.trip_reason,
        )
