from fastapi.testclient import TestClient

from main import app

client = TestClient(app)


def test_health_ok():
    response = client.get("/acoustic/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_parselmouth_loads():
    response = client.get("/acoustic/health/parselmouth")
    assert response.status_code == 200
    assert "praat_version" in response.json()
