"""Layer 1 — Browser fast-path via direct CDP Accessibility.getFullAXTree pruning.

Filters raw AXTree nodes down to interactive roles, visible names, and bounding
boxes (~200-600 tokens vs ~3,800-4,000+ unpruned Playwright snapshots).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

INTERACTIVE_ROLES: frozenset[str] = frozenset(
    {
        "button",
        "link",
        "textbox",
        "searchbox",
        "combobox",
        "checkbox",
        "radio",
        "tab",
        "menuitem",
        "option",
        "switch",
        "slider",
        "heading",
    }
)


@dataclass(frozen=True)
class PrunedAxNode:
    uid: str
    role: str
    name: str
    bounds: tuple[int, int, int, int] | None = None
    focused: bool = False


def prune_ax_tree(raw_nodes: list[dict[str, Any]], *, max_nodes: int = 80) -> list[PrunedAxNode]:
    pruned: list[PrunedAxNode] = []
    for node in raw_nodes:
        if node.get("ignored"):
            continue
        role_val = str(node.get("role", {}).get("value", "") if isinstance(node.get("role"), dict) else node.get("role", "")).lower()
        if role_val not in INTERACTIVE_ROLES:
            continue
        name_val = str(node.get("name", {}).get("value", "") if isinstance(node.get("name"), dict) else node.get("name", "")).strip()
        if not name_val and role_val not in ("textbox", "searchbox", "combobox"):
            continue
        bounds = None
        if isinstance(node.get("bounds"), dict):
            b = node["bounds"]
            bounds = (int(b.get("x", 0)), int(b.get("y", 0)), int(b.get("w", 0)), int(b.get("h", 0)))
        uid = str(node.get("nodeId") or f"el_{len(pruned)}")
        pruned.append(
            PrunedAxNode(
                uid=uid,
                role=role_val,
                name=name_val[:120],
                bounds=bounds,
                focused=bool(node.get("focused", False)),
            )
        )
        if len(pruned) >= max_nodes:
            break
    return pruned


def estimate_snapshot_tokens(nodes: list[PrunedAxNode]) -> int:
    rendered = "\n".join(f"[{n.uid}] {n.role} {n.name!r} {n.bounds or ''}" for n in nodes)
    return max(1, len(rendered) // 4) if rendered else 0
