from types import SimpleNamespace
from unittest.mock import MagicMock
import sys
import time

from cloud_skydive.config import Settings
from cloud_skydive.sandbox.e2b_manager import E2BSandboxManager
from cloud_skydive.control.executor import LiveTaskExecutor


def test_personal_timeout_and_resume(monkeypatch):
    sdk = MagicMock()
    monkeypatch.setitem(sys.modules, "e2b_desktop", SimpleNamespace(Sandbox=sdk))
    desktop = sdk.create.return_value
    desktop.sandbox_id = "vm-test"
    desktop.stream.get_url.return_value = "https://example.org/vnc.html?autoconnect=true"
    desktop.stream.get_auth_key.return_value = "testonly"
    settings = Settings(e2b_api_key="fake", e2b_template="desktop")
    manager = E2BSandboxManager(settings)
    session = manager.start_or_resume("private")
    desktop.stream.start.assert_called_once_with(require_auth=True)
    assert session.novnc_url.endswith("#password=testonly")
    session.started_at = time.time() - 901
    manager.heartbeat("private")
    manager.pause("private")
    assert session.state == "paused"
    sdk.pause.assert_called_once_with("vm-test")
    sdk.connect.assert_not_called()
    manager.start_or_resume("private")
    sdk.connect.assert_called_once_with("vm-test", timeout=300)
    assert session.state == "running"
    sdk.create.assert_called_once()
    sdk.connect.return_value.screenshot.return_value = bytearray(b"png")
    executor = LiveTaskExecutor(settings)
    assert executor._capture_screen("vm-test") == b"png"
    assert executor.execute_shortcut("vm-test", "Ctrl+Tab")
    sdk.connect.return_value.press.assert_called_once_with("Ctrl+Tab")
