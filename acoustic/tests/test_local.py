import pytest
from fastapi.testclient import TestClient
from media import encode, tone

import local
from main import blob_transport

SECRET = "test-secret"
AUTH = {"Authorization": f"Bearer {SECRET}"}
HOST = "https://eval.blob.vercel-storage.com"


@pytest.fixture
def client(tmp_path, monkeypatch):
    audio = tmp_path / "audio"
    audio.mkdir()
    encode(tmp_path / "outside.wav", tone(5))
    encode(audio / "my take.wav", tone(5))
    (audio / "link.wav").symlink_to(tmp_path / "outside.wav")
    monkeypatch.setenv("ACOUSTIC_SECRET", SECRET)
    local.app.dependency_overrides[blob_transport] = local.folder(audio)
    yield TestClient(local.app)
    local.app.dependency_overrides.clear()


def analyze(client, path, headers=AUTH):
    return client.post(
        "/acoustic/analyze", json={"url": f"{HOST}/{path}"}, headers=headers
    )


def test_measures_a_file_of_the_folder(client):
    response = analyze(client, "my%20take.wav")
    assert response.status_code == 200
    assert response.json()["durationMs"] == pytest.approx(5000, abs=100)


@pytest.mark.parametrize(
    "path", ["gone.wav", "..%2Foutside.wav", "%2E%2E/outside.wav", "link.wav", ""]
)
def test_serves_nothing_from_outside_it(client, path):
    assert analyze(client, path).json() == {"error": "download-failed"}


def test_still_needs_the_secret(client):
    assert analyze(client, "my%20take.wav", headers={}).status_code == 401
