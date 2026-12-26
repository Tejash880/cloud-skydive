"""Freefall-adapted deterministic instant command grammar (~1 ms decision path).

Intercepts routine navigation and control utterances before invoking any LLM.
Every matched command still traverses Tier 0 safety validation before dispatch.
"""

from __future__ import annotations

import re
import time
from dataclasses import dataclass
from typing import Literal

InstantAction = Literal[
    "scroll_down",
    "scroll_up",
    "next_tab",
    "prev_tab",
    "go_back",
    "go_forward",
    "zoom_in",
    "zoom_out",
    "refresh",
    "pause",
    "stop",
    "repeat_last",
]


@dataclass(frozen=True)
class InstantMatch:
    matched: bool
    command: InstantAction | None = None
    decision_latency_ms: float = 0.0
    desktop_shortcut: str | None = None


_GRAMMAR_RULES: tuple[tuple[re.Pattern[str], InstantAction, str], ...] = (
    (re.compile(r"^\s*(?:stop|abort|cancel|halt|freeze)(?:\s+now|\s+it)?\s*[.!]?\s*$", re.I), "stop", "ABORT"),
    (re.compile(r"^\s*(?:pause|hold on|wait)(?:\s+skydive)?\s*[.!]?\s*$", re.I), "pause", "PAUSE"),
    (re.compile(r"^\s*(?:scroll|page|move)\s+down(?:\s+a\s+bit)?\s*[.!]?\s*$", re.I), "scroll_down", "Page_Down"),
    (re.compile(r"^\s*(?:scroll|page|move)\s+up(?:\s+a\s+bit)?\s*[.!]?\s*$", re.I), "scroll_up", "Page_Up"),
    (re.compile(r"^\s*(?:next|right)\s+tab\s*[.!]?\s*$", re.I), "next_tab", "Ctrl+Tab"),
    (re.compile(r"^\s*(?:prev(?:ious)?|left)\s+tab\s*[.!]?\s*$", re.I), "prev_tab", "Ctrl+Shift+Tab"),
    (re.compile(r"^\s*(?:go\s+)?back\s*[.!]?\s*$", re.I), "go_back", "Alt+Left"),
    (re.compile(r"^\s*(?:go\s+)?forward\s*[.!]?\s*$", re.I), "go_forward", "Alt+Right"),
    (re.compile(r"^\s*zoom\s+in\s*[.!]?\s*$", re.I), "zoom_in", "Ctrl+plus"),
    (re.compile(r"^\s*zoom\s+out\s*[.!]?\s*$", re.I), "zoom_out", "Ctrl+minus"),
    (re.compile(r"^\s*(?:refresh|reload)(?:\s+page)?\s*[.!]?\s*$", re.I), "refresh", "Ctrl+r"),
    (re.compile(r"^\s*(?:again|repeat(?:\s+that|\s+last)?)\s*[.!]?\s*$", re.I), "repeat_last", "REPEAT"),
)


def parse_instant_command(utterance: str) -> InstantMatch:
    """Match routine commands in ~0.01-1 ms without calling any LLM."""
    t0 = time.perf_counter()
    cleaned = utterance.strip()
    if len(cleaned) <= 40:
        for pattern, action, shortcut in _GRAMMAR_RULES:
            if pattern.match(cleaned):
                elapsed = (time.perf_counter() - t0) * 1000.0
                return InstantMatch(
                    matched=True,
                    command=action,
                    decision_latency_ms=round(elapsed, 4),
                    desktop_shortcut=shortcut,
                )
    elapsed = (time.perf_counter() - t0) * 1000.0
    return InstantMatch(matched=False, decision_latency_ms=round(elapsed, 4))
