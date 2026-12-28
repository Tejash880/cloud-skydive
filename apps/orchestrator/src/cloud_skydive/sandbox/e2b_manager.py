"""A single personal E2B Desktop with authenticated noVNC and bounded leases."""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Literal

from cloud_skydive.config import Settings

SandboxState = Literal["running", "paused", "rolling_over", "demo"]


@dataclass
class SandboxSessionInfo:
    session_id: str
    sandbox_id: str
    region: str
    template: str
    state: SandboxState
    novnc_url: str | None
    started_at: float
    last_heartbeat_at: float
    last_timeout_refresh_at: float | None = None
    last_rollover_at: float | None = None
    metadata: dict[str, object] = field(default_factory=dict)


class E2BSandboxManager:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._sessions: dict[str, SandboxSessionInfo] = {}

    def build_create_kwargs(self) -> dict[str, object]:
        return {
            "template": self.settings.e2b_template,
            # noVNC cannot send custom ingress headers. Authenticate VNC itself
            # and keep loopback-only services inaccessible from the internet.
            "network": {"allow_public_traffic": True, "expose_localhost_ports": False},
            "metadata": {"app": "cloud-skydive"},
            "resolution": (self.settings.sandbox_width, self.settings.sandbox_height),
            "timeout": self.settings.e2b_timeout_seconds,
            "lifecycle": {
                "on_timeout": "pause",
                "paused_retention": self.settings.e2b_paused_retention_seconds,
            },
        }

    def start_or_resume(self, session_id: str) -> SandboxSessionInfo:
        now = time.time()
        # A personal workspace must never run two desktop instances by accident.
        for other_id, other in self._sessions.items():
            if other_id != session_id and other.state == "running":
                self.pause(other_id)
        existing = self._sessions.get(session_id)
        if existing is not None:
            if self.settings.e2b_api_key and not existing.sandbox_id.startswith("demo-"):
                from e2b_desktop import Sandbox  # type: ignore[import-not-found]

                Sandbox.connect(existing.sandbox_id, timeout=self.settings.e2b_timeout_seconds)
                existing.started_at = now
                existing.last_timeout_refresh_at = now
            existing.state = "running" if self.settings.e2b_api_key else "demo"
            existing.last_heartbeat_at = now
            return existing

        if not self.settings.e2b_api_key:
            info = SandboxSessionInfo(
                session_id=session_id,
                sandbox_id=f"demo-sg-{session_id[:8]}",
                region=self.settings.region,
                template=self.settings.e2b_template,
                state="demo",
                novnc_url=None,
                started_at=now,
                last_heartbeat_at=now,
                metadata={"note": "E2B_API_KEY unset — running in zero-cost interactive demo mode."},
            )
            self._sessions[session_id] = info
            return info

        # Live E2B Desktop creation using the exact pause-on-timeout blueprint contract
        from e2b_desktop import Sandbox  # type: ignore[import-not-found]

        desktop = Sandbox.create(**self.build_create_kwargs())
        try:
            desktop.stream.start(require_auth=True)
            auth_key = desktop.stream.get_auth_key()
            if not auth_key:
                raise RuntimeError("Missing desktop password")
            novnc_url = desktop.stream.get_url(view_only=False) + "#password=" + auth_key
        except Exception:
            # A failed stream setup must not leave an untracked billable VM running.
            desktop.pause()
            raise
        info = SandboxSessionInfo(
            session_id=session_id,
            sandbox_id=desktop.sandbox_id,
            region=self.settings.e2b_region,
            template=self.settings.e2b_template,
            state="running",
            novnc_url=novnc_url,
            started_at=now,
            last_heartbeat_at=now,
            last_timeout_refresh_at=now,
        )
        self._sessions[session_id] = info
        return info

    def heartbeat(self, session_id: str) -> None:
        info = self._sessions.get(session_id)
        if info is None:
            return
        now = time.time()
        if info.state == "running" and now - info.started_at >= 15 * 60:
            self.pause(session_id)
            return
        info.last_heartbeat_at = now
        if (
            info.state == "running"
            and self.settings.e2b_api_key
            and (info.last_timeout_refresh_at is None or now - info.last_timeout_refresh_at >= 60)
        ):
            from e2b_desktop import Sandbox  # type: ignore[import-not-found]

            try:
                Sandbox.set_timeout(info.sandbox_id, timeout=self.settings.e2b_timeout_seconds)
                info.last_timeout_refresh_at = now
            except Exception as exc:
                info.metadata["heartbeat_error"] = type(exc).__name__

    def pause(self, session_id: str) -> SandboxSessionInfo | None:
        info = self._sessions.get(session_id)
        if info is None:
            return None
        if self.settings.e2b_api_key and not info.sandbox_id.startswith("demo-"):
            from e2b_desktop import Sandbox  # type: ignore[import-not-found]

            if info.state != "paused":
                Sandbox.pause(info.sandbox_id)
        info.state = "paused"
        return info

    def needs_rollover(self, session_id: str, now: float | None = None) -> bool:
        info = self._sessions.get(session_id)
        if info is None or info.state != "running":
            return False
        current = now if now is not None else time.time()
        anchor = info.last_rollover_at or info.started_at
        return (current - anchor) >= self.settings.e2b_rollover_minute * 60

    def sweep_orphans(self, *, max_idle_seconds: int = 900, now: float | None = None) -> list[str]:
        """Pause any microVM without a browser heartbeat inside the orphan sweep window."""
        current = now if now is not None else time.time()
        paused_ids: list[str] = []
        for sid, info in self._sessions.items():
            if info.state in ("running", "demo") and (current - info.last_heartbeat_at) > max_idle_seconds:
                self.pause(sid)
                paused_ids.append(sid)
        return paused_ids

