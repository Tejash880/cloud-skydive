"""Layer 2 — Linux AT-SPI2 semantic desktop control (LibreOffice, VS Code, GTK/Qt)."""

from __future__ import annotations

from dataclasses import dataclass

AT_SPI_ENV_EXPORTS: dict[str, str] = {
    "GTK_MODULES": "gail:atk-bridge",
    "OOO_FORCE_DESKTOP": "gnome",
    "QT_LINUX_ACCESSIBILITY_ALWAYS_ON": "1",
}


@dataclass(frozen=True)
class AtSpiWidget:
    widget_id: str
    app_name: str
    role: str
    label: str
    bounds: tuple[int, int, int, int]
    focused: bool = False


def format_atspi_tree(widgets: list[AtSpiWidget], *, max_widgets: int = 60) -> str:
    lines: list[str] = []
    for w in widgets[:max_widgets]:
        focus_mark = " *FOCUS*" if w.focused else ""
        lines.append(
            f"[{w.widget_id}] {w.app_name}:{w.role} {w.label[:80]!r} @ {w.bounds}{focus_mark}"
        )
    return "\n".join(lines)
