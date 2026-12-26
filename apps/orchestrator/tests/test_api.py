from fastapi.testclient import TestClient

from cloud_skydive.main import app


def test_health_and_session_lifecycle_endpoints() -> None:
    client = TestClient(app)
    h = client.get("/health")
    assert h.status_code == 200
    data = h.json()
    assert data["region"] == "ap-southeast-1"
    assert data["sandbox_resolution"] == "1280x800"

    s = client.post("/api/session/start", json={"mode": "gpt_live_1_2_audio"})
    assert s.status_code == 200
    assert "no-store" in s.headers.get("cache-control", "")
    body = s.json()
    assert body["voice"]["provider"] == "openai_gpt_live_1_2"
    assert body["voice"]["videoEnabled"] is False

    p = client.post("/api/session/pause", json={"session_id": body["sessionId"]})
    assert p.status_code == 200
    assert p.json()["state"] == "paused"
