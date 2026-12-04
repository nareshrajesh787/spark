from fastapi.testclient import TestClient

from main import app

client = TestClient(app)


def test_health_ok():
    response = client.get("/acoustic/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_the_native_library_probe_is_gone():
    assert client.get("/acoustic/health/parselmouth").status_code == 404
