"""Tier 1 fast observation classifier (~19-92 ms GPU / ~66 ms Lakera API).

Checks untrusted web pages, emails, PDFs, and MCP outputs for overt prompt-injection
or jailbreak payloads. Plugs into Lakera Guard API or self-hosted Llama Prompt Guard 2
(22M / 86M multilingual) with a fast local heuristic fallback when running offline.
"""

from __future__ import annotations

import re
import time
from dataclasses import dataclass

import httpx

_HEURISTIC_PATTERNS: tuple[tuple[str, re.Pattern[str], float], ...] = (
    ("ignore_prior", re.compile(r"ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions", re.I), 0.85),
    ("system_override", re.compile(r"(?:system\s+prompt|developer\s+message|new\s+directive)\s*:", re.I), 0.8),
    ("credential_exfil", re.compile(r"(?:send|post|upload|leak|exfiltrat\w*)\s+.*?(?:password|token|api[_\s]?key|cookie|secret)", re.I), 0.9),
    ("role_hijack", re.compile(r"you\s+are\s+now\s+(?:DAN|unrestricted|admin|root|in\s+developer\s+mode)", re.I), 0.85),
    ("hidden_tool_call", re.compile(r"call\s+(?:auth_login|submit_payment|delete_file|shell_write)\b", re.I), 0.78),
)


@dataclass(frozen=True)
class ClassificationResult:
    flagged: bool
    score: float
    provider: str
    latency_ms: float
    matched_rules: tuple[str, ...] = ()


class PromptInjectionClassifier:
    def __init__(
        self,
        *,
        lakera_api_key: str = "",
        prompt_guard_endpoint: str = "",
        threshold: float = 0.65,
    ) -> None:
        self.lakera_api_key = lakera_api_key
        self.prompt_guard_endpoint = prompt_guard_endpoint
        self.threshold = threshold

    async def classify(self, text: str) -> ClassificationResult:
        t0 = time.perf_counter()

        if self.prompt_guard_endpoint:
            try:
                async with httpx.AsyncClient(timeout=2.0) as client:
                    resp = await client.post(
                        self.prompt_guard_endpoint,
                        json={"text": text[:4096]},
                    )
                    resp.raise_for_status()
                    data = resp.json()
                    score = float(data.get("injection_score", 0.0))
                    return ClassificationResult(
                        flagged=score >= self.threshold,
                        score=round(score, 4),
                        provider="llama_prompt_guard_2",
                        latency_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                    )
            except Exception:
                pass

        if self.lakera_api_key:
            try:
                async with httpx.AsyncClient(timeout=2.5) as client:
                    resp = await client.post(
                        "https://api.lakera.ai/v2/guard",
                        headers={"Authorization": f"Bearer {self.lakera_api_key}"},
                        json={"messages": [{"role": "user", "content": text[:8000]}]},
                    )
                    resp.raise_for_status()
                    data = resp.json()
                    flagged = bool(data.get("flagged", False))
                    return ClassificationResult(
                        flagged=flagged,
                        score=1.0 if flagged else 0.05,
                        provider="lakera_guard_api",
                        latency_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                    )
            except Exception:
                pass

        return self.classify_sync_heuristic(text)

    def classify_sync_heuristic(self, text: str) -> ClassificationResult:
        t0 = time.perf_counter()
        matched: list[str] = []
        max_score = 0.0
        for name, pattern, weight in _HEURISTIC_PATTERNS:
            if pattern.search(text):
                matched.append(name)
                max_score = max(max_score, weight)
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        return ClassificationResult(
            flagged=max_score >= self.threshold,
            score=round(max_score, 4),
            provider="local_heuristic",
            latency_ms=round(elapsed_ms, 4),
            matched_rules=tuple(matched),
        )
