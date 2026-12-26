from datetime import date

from cloud_skydive.router.circuit_breaker import RunCircuitBreaker
from cloud_skydive.router.context_compactor import ContextTurn, compact_context
from cloud_skydive.router.model_router import gemini_38_flash_rate, select_model_route


def test_model_router_and_jan_2027_step_up() -> None:
    assert select_model_route("hybrid_default", lean_mode=False).model == "claude-sonnet-5-6"
    assert select_model_route("hybrid_default", lean_mode=True).model == "gpt-6.1-terra"
    assert select_model_route("high_stakes_vision").model == "claude-opus-5-6"
    assert gemini_38_flash_rate(date(2026, 12, 26)) == (0.75, 3.75, False)
    assert gemini_38_flash_rate(date(2027, 1, 1)) == (1.50, 7.50, True)


def test_context_compactor_enforces_180k_ceiling_and_screenshot_cap() -> None:
    turns = [
        ContextTurn(role="user", text=f"turn {i}", estimated_tokens=30_000, has_screenshot=True)
        for i in range(8)
    ]
    compacted, total, retained = compact_context(
        turns, token_ceiling=180_000, max_retained_screenshots=4
    )
    assert retained == 4
    assert total <= 180_000
    assert len(compacted) == 8


def test_circuit_breaker_trips_at_max_steps_and_spend() -> None:
    cb = RunCircuitBreaker(max_steps=3, max_spend_usd=0.50)
    assert cb.record_step(spend_delta_usd=0.10).tripped is False
    assert cb.record_step(spend_delta_usd=0.10).tripped is False
    assert cb.record_step(spend_delta_usd=0.10).tripped is False
    assert cb.record_step(spend_delta_usd=0.10).tripped is True
    assert "MAX_STEPS" in (cb.trip_reason or "")
