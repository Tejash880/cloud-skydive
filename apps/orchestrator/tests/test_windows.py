import base64
from dataclasses import replace
from unittest.mock import AsyncMock, Mock
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
import cloud_skydive.main as m
from cloud_skydive.control.executor import PlannedAction

headers = {"Authorization":"Bearer testonly"}
frame = {"goal":"read a heading", "screen":base64.b64encode(
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x05\x00\x00\x00\x03\x20").decode()}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(m,"settings",replace(m.settings,provider_activation_verified=True,
                        personal_access_token="testonly",google_api_key="testonly",e2b_api_key=""))
    monkeypatch.setattr(m.sandbox_manager,"start_or_resume",Mock(side_effect=AssertionError("E2B")))
    return TestClient(m.app)


def test_windows_locked(client,monkeypatch):
    for path in ["voice","plan"]:
        url="/api/windows/"+path
        assert client.post(url,json=frame).status_code==401
    monkeypatch.setattr(m,"settings",replace(m.settings,provider_activation_verified=False))
    assert client.post("/api/windows/voice",headers=headers).status_code==503
    assert client.post("/api/windows/plan",json=frame,headers=headers).status_code==503


def test_windows_voice(client,monkeypatch):
    mock=AsyncMock(return_value=SimpleNamespace(token="short",interaction_id="live"))
    monkeypatch.setattr(m.token_minter,"mint",mock)
    r=client.post("/api/windows/voice",headers=headers)
    mock.assert_awaited_once_with("windows_live")
    assert r.json()=={"token":"short","interactionId":"live"} and "no-store" in r.headers["cache-control"]


@pytest.mark.parametrize("action,result",[
    (PlannedAction("scroll",direction="down"),"scroll"),
    (PlannedAction("click",x=22,y=12,reason="Send payment"),"blocked"),
    (PlannedAction("key",key="Return"),"blocked"),
    (PlannedAction("navigate",url="https://github.com"),"blocked"),
    (PlannedAction("done",reason="The heading is Test"),"done")
])
def test_windows_policy(client,monkeypatch,action,result):
    mock=AsyncMock(return_value=action)
    monkeypatch.setattr(m.task_executor,"_plan_with_gemini",mock)
    def post(**kw):
        return client.post("/api/windows/plan",json=dict(frame,**kw),headers=headers)
    assert post(screen="bad").status_code==400
    assert post(goal="Send email").json()["action"]=="blocked"
    mock.assert_not_called()
    assert post().json()["action"]==result
    mock.assert_awaited_once()
