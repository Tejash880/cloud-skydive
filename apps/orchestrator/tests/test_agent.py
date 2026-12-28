import asyncio
import json
import time
from dataclasses import replace
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import httpx
import pytest
from fastapi.testclient import TestClient

import cloud_skydive.main as main
from cloud_skydive.control.agent import run_goal
from cloud_skydive.control.executor import PlannedAction as A


@pytest.fixture
def agent():
    return SimpleNamespace(
        settings=replace(main.settings, google_api_key="fake", e2b_api_key="fake",
                         allowed_domains=("github.com",), max_steps_per_run=6),
        _capture_screen=Mock(return_value=b"test"),
        _plan_with_gemini=AsyncMock(),
        _dispatch_to_e2b_daemon=Mock(return_value={"ok": True}),
    )


def run(agent, actions, goal="Inspect the page", active=lambda: True):
    agent._plan_with_gemini.side_effect = actions
    return asyncio.run(run_goal(agent, "vm", goal, active, AsyncMock(), settle=0))


def test_live_loop_reobserves_and_verifies(agent):
    result = run(agent, [A("scroll", direction="down"), A("done", reason="Heading visible")],
                 "Open https://github.com then scroll down")
    assert result == ("done", "Heading visible")
    assert agent._capture_screen.call_count == 2
    assert agent._dispatch_to_e2b_daemon.call_count == 2
    history = json.loads(agent._plan_with_gemini.call_args.args[0])["actions_already_taken"]
    assert [x["action"] for x in history] == ["navigate", "scroll"]


@pytest.mark.parametrize("action", [
    A("navigate", url="https://other.example"),
    A("key", key="Ctrl+Alt+t"), A("type", text="test\n"),
    A("click", x=30, y=40, reason="Submit payment"), A("click", y=42),
    A("type", text="https://github.com"), A("noop"), A("done"),
])
def test_unsafe_or_missing_action_stops(agent, action):
    assert run(agent, [action])[0] == "blocked"
    agent._dispatch_to_e2b_daemon.assert_not_called()


def test_review_before_screenshot(agent):
    assert run(agent, [], "Send email")[0] == "blocked"
    agent._capture_screen.assert_not_called()


def test_repeat_and_step_limits(agent):
    assert run(agent, [A("click", x=5, y=5)] * 2)[0] == "stopped"
    assert agent._dispatch_to_e2b_daemon.call_count == 1
    assert "limit" in run(agent, [A("click", x=i, y=4) for i in range(9)])[1]
    assert agent._dispatch_to_e2b_daemon.call_count == 7


def test_pause_during_plan(agent):
    assert run(agent, [A("click", x=3, y=5)], active=lambda: not agent._plan_with_gemini.called)[0] == "stopped"
    agent._dispatch_to_e2b_daemon.assert_not_called()


def test_quota_no_paid_fallback(agent):
    error = httpx.HTTPStatusError("quota", request=httpx.Request("GET","https://example.org"),
                                  response=httpx.Response(429))
    assert "quota" in run(agent, [error])[1]
    agent._dispatch_to_e2b_daemon.assert_not_called()


def existing(monkeypatch):
    session = SimpleNamespace(state="running", sandbox_id="vm", started_at=time.time())
    monkeypatch.setitem(main.sandbox_manager._sessions, "agent-test", session)
    return session


def test_socket_interrupt_and_exclusivity(monkeypatch, agent):
    existing(monkeypatch)
    monkeypatch.setattr(main, "task_executor", agent)

    async def wait_for_stop(*args, **kwargs):
        await asyncio.sleep(30)
        return A("click", x=1, y=2)
    agent._plan_with_gemini.side_effect = wait_for_stop
    goal = {"type":"run", "text":"read heading", "sessionId":"agent-test", "runId":"a"}
    with TestClient(main.app).websocket_connect("/ws/control") as ws:
        assert ws.receive_json()["type"] == "status"
        ws.send_json(goal)
        assert ws.receive_json()["type"] == "budget_update"
        assert ws.receive_json()["state"] == "observing"
        ws.send_json(dict(goal,runId="b"))
        assert ws.receive_json()["state"] == "blocked"
        ws.send_json({"type":"ping"})
        assert ws.receive_json()["type"] == "pong"
        ws.send_json({"type":"abort"})
        replies = [ws.receive_json(), ws.receive_json()]
        assert {r["type"] for r in replies} == {"abort_ack","run"}
        assert any(r.get("state") == "stopped" for r in replies)
    agent._dispatch_to_e2b_daemon.assert_not_called()


def test_voice_requires_verified_running_session(monkeypatch):
    session = existing(monkeypatch)
    client = TestClient(main.app)
    path = "/api/session/voice"
    payload = {"session_id":"agent-test"}
    monkeypatch.setattr(main, "settings", replace(main.settings, personal_access_token="example",
                        provider_activation_verified=True, google_api_key="fake"))
    mock = AsyncMock(return_value=SimpleNamespace(token="ephemeral",interaction_id="abc"))
    monkeypatch.setattr(main.token_minter, "mint", mock)
    assert client.post(path, json=payload).status_code == 401
    headers = {"Authorization":"Bearer example"}
    response = client.post(path, json=payload, headers=headers)
    assert "no-store" in response.headers["cache-control"]
    assert response.json() == {"token":"ephemeral", "interactionId":"abc"}
    session.state = "paused"
    assert client.post(path, json=payload, headers=headers).status_code == 409
    mock.assert_awaited_once_with("gemini_live_1")
