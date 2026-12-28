from dataclasses import replace

from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

import cloud_skydive.main as main_module
from cloud_skydive.main import app


def test_health_and_session_lifecycle_endpoints() -> None:
    client = TestClient(app)
    h = client.get("/health")
    assert h.status_code == 200
    data = h.json()
    assert data["region"] == "ap-southeast-1"
    assert data["sandbox_resolution"] == "1280x800"

    s = client.post("/api/session/start", json={"mode": "ptt_lean"})
    assert s.status_code == 200
    assert "no-store" in s.headers.get("cache-control", "")
    body = s.json()
    assert body["voice"]["provider"] == "ptt_local"
    assert body["voice"]["videoEnabled"] is False

    p = client.post("/api/session/pause", json={"session_id": body["sessionId"]})
    assert p.status_code == 200
    assert p.json()["state"] == "paused"


def test_live_credentials_require_personal_access(monkeypatch) -> None:
    monkeypatch.setattr(main_module, "settings", replace(main_module.settings, e2b_api_key="fake"))
    client = TestClient(app)
    assert client.post("/api/session/start", json={"mode": "ptt_lean"}).status_code == 503

    monkeypatch.setattr(main_module, "settings", replace(main_module.settings, personal_access_token="test-secret"))
    assert client.post("/api/session/start", json={"mode": "ptt_lean"}).status_code == 401
    assert client.post(
        "/api/session/start",
        json={"mode": "ptt_lean"},
        headers={"Authorization": "Bearer wrong"},
    ).status_code == 401
    try:
        with client.websocket_connect("/ws/control", subprotocols=["skydive", "token.wrong"]):
            raise AssertionError("Unauthorized WebSocket connected")
    except WebSocketDisconnect:
        pass

    # Even valid credentials cannot spend credits until the provider billing state
    # has been checked and the explicit activation switch is enabled.
    assert client.post(
        "/api/session/start",
        json={"mode": "ptt_lean"},
        headers={"Authorization": "Bearer test-secret"},
    ).status_code == 503

    monkeypatch.setattr(
        main_module,
        "settings",
        replace(main_module.settings, provider_activation_verified=True),
    )
    with client.websocket_connect("/ws/control", subprotocols=["skydive", "token.test-secret"]) as ws:
        assert ws.receive_json()["type"] == "status"

