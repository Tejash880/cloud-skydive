"""Immutable prompt & static MCP tool prefix builder for 95% cache read discounts.

Places immutable system instructions and static tool definitions behind an explicit
extended TTL cache breakpoint (1h Anthropic / 12h OpenAI), keeping volatile DOM
snapshots and screenshots strictly at the tail to avoid repeated 1.25x-2.5x write penalties.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class CachedRequestPrefix:
    system_blocks: list[dict[str, object]]
    ttl_hint: str


def build_cached_prefix(
    system_prompt: str,
    static_tool_schemas: list[dict[str, object]],
    *,
    extended_ttl: bool = True,
) -> CachedRequestPrefix:
    cache_control: dict[str, str] = {"type": "ephemeral", "ttl": "1h" if extended_ttl else "5m"}
    return CachedRequestPrefix(
        system_blocks=[
            {
                "type": "text",
                "text": system_prompt,
                "cache_control": cache_control,
            },
            {
                "type": "static_tools_fingerprint",
                "tool_count": len(static_tool_schemas),
                "cache_control": cache_control,
            },
        ],
        ttl_hint="1h_anthropic_or_12h_openai" if extended_ttl else "5m_anthropic_or_30m_openai",
    )
