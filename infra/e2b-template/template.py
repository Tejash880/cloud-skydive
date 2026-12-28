"""Custom E2B Desktop template builder (AP-Southeast-1, 2 vCPU / 4 GiB).

Replaces E2B's stock 8 vCPU / 8 GiB desktop ($0.5328/hr) with a right-sized
2 vCPU / 4 GiB microVM ($0.1656/hr — 3.2x cheaper, 603.9 hrs on $100 Hobby credit).

Usage:
    pip install e2b-desktop
    E2B_API_KEY=... python infra/e2b-template/template.py
"""

from __future__ import annotations

import os
from pathlib import Path

TEMPLATE_ALIAS = os.getenv("E2B_TEMPLATE", "personal-skydive-2vcpu-4gb")
CPU_COUNT = 2
MEMORY_MB = 4096
DISPLAY_RES = "1280x800"
DISPLAY_DPI = 96

HERE = Path(__file__).parent


def build_template() -> None:
    try:
        from e2b import Template  # type: ignore[import-not-found]
    except ImportError as exc:
        raise SystemExit(
            "Install the E2B SDK first: pip install e2b e2b-desktop\n"
            f"Original error: {exc}"
        ) from exc

    template = (
        Template()
        .from_image("e2bdev/desktop:latest")
        .set_envs(
            {
                # Mandatory AT-SPI2 exports for GTK, LibreOffice, and Qt widget trees
                "GTK_MODULES": "gail:atk-bridge",
                "OOO_FORCE_DESKTOP": "gnome",
                "QT_LINUX_ACCESSIBILITY_ALWAYS_ON": "1",
                "DISPLAY": ":0",
                "SKYDIVE_RESOLUTION": DISPLAY_RES,
                "SKYDIVE_DPI": str(DISPLAY_DPI),
            }
        )
        .run_cmd(
            "apt-get update && apt-get install -y --no-install-recommends "
            "at-spi2-core python3-gi gir1.2-atspi-2.0 xdotool imagemagick "
            "curl ca-certificates nodejs npm && rm -rf /var/lib/apt/lists/*"
        )
        .run_cmd(
            "npm install -g chrome-devtools-mcp @playwright/mcp && "
            "pip install --no-cache-dir websockets httpx pillow imagehash || true"
        )
        .copy(str(HERE / "start-desktop.sh"), "/opt/skydive/start-desktop.sh")
        .copy(str(HERE / "daemon.py"), "/opt/skydive/daemon.py")
        .copy(str(HERE / "egress-allowlist.json"), "/opt/skydive/egress-allowlist.json")
        .run_cmd("chmod +x /opt/skydive/start-desktop.sh /opt/skydive/daemon.py")
        .set_start_cmd("/opt/skydive/start-desktop.sh", "test -S /tmp/skydive-daemon.sock")
    )

    result = Template.build(
        template,
        alias=TEMPLATE_ALIAS,
        cpu_count=CPU_COUNT,
        memory_mb=MEMORY_MB,
    )
    print(f"Built template alias={TEMPLATE_ALIAS} ({CPU_COUNT} vCPU / {MEMORY_MB} MiB): {result}")
    print("Verify getInfo() reports 2 vCPU / 4 GiB ($0.1656/hr) in AP-Southeast-1.")


if __name__ == "__main__":
    build_template()

