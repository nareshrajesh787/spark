import gzip
import logging
import tempfile
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from media import encode, tone

import main
from main import app, blob_transport

client = TestClient(app)

SECRET = "test-secret"
URL = "https://store1.private.blob.vercel-storage.com/users/u/take.wav?sig=signed-token"
AUTH = {"Authorization": f"Bearer {SECRET}"}


class Blob:
    """Stands in for blob storage at the HTTP transport."""

    def __init__(self):
        self.response = httpx.Response(404)
        self.requested: list[str] = []

    def __call__(self, request):
        self.requested.append(str(request.url))
        return self.response


@pytest.fixture
def blob():
    fake = Blob()
    app.dependency_overrides[blob_transport] = lambda: httpx.MockTransport(fake)
    yield fake
    app.dependency_overrides.clear()


@pytest.fixture(autouse=True)
def secret(monkeypatch):
    monkeypatch.setenv("ACOUSTIC_SECRET", SECRET)


def analyse(url=URL, headers=AUTH):
    return client.post("/acoustic/analyze", json={"url": url}, headers=headers)


def wav(tmp_path, seconds=2, rate=48_000):
    return encode(tmp_path / "t.wav", tone(seconds, rate=rate), rate=rate).read_bytes()


def test_returns_acoustics_for_a_blob(tmp_path, blob):
    blob.response = httpx.Response(200, content=wav(tmp_path))

    response = analyse()

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"durationMs", "pitch", "loudness"}
    assert set(body["pitch"]) == {"medianHz", "rangeSemitones", "windows"}
    assert set(body["loudness"]) == {"meanDb", "rangeDb", "windows", "trailingOff"}
    assert body["durationMs"] == 2000
    assert blob.requested == [URL]


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Authorization": "Bearer wrong"},
        {"Authorization": SECRET},
        {"Authorization": f"Basic {SECRET}"},
        {"Authorization": "Bearer "},
        {"Authorization": "Bearer café".encode("latin-1")},
    ],
)
def test_refuses_without_the_secret(blob, headers):
    response = analyse(headers=headers)

    assert response.status_code == 401
    assert response.json() == {"error": "unauthorised"}
    assert blob.requested == []


@pytest.mark.parametrize("value", [None, ""])
@pytest.mark.parametrize("sent", ["Bearer ", "Bearer None", f"Bearer {SECRET}"])
def test_an_unset_secret_refuses_everything(monkeypatch, blob, value, sent):
    if value is None:
        monkeypatch.delenv("ACOUSTIC_SECRET")
    else:
        monkeypatch.setenv("ACOUSTIC_SECRET", value)

    assert analyse(headers={"Authorization": sent}).status_code == 401
    assert blob.requested == []


def test_checks_the_secret_before_reading_the_body():
    response = client.post(
        "/acoustic/analyze",
        content=b"{not json",
        headers={"Content-Type": "application/json"},
    )

    assert response.status_code == 401


@pytest.mark.parametrize("content", [b"{not json", b"[]", b"{}", b'{"url": 4}'])
def test_refuses_a_malformed_body(blob, content):
    response = client.post("/acoustic/analyze", content=content, headers=AUTH)

    assert response.status_code == 400
    assert response.json() == {"error": "bad-request"}
    assert blob.requested == []


@pytest.mark.parametrize(
    "url",
    [
        "http://store1.public.blob.vercel-storage.com/a.wav",
        "file:///etc/passwd",
        "https://example.com/a.wav",
        "https://169.254.169.254/latest/meta-data",
        "https://localhost/a.wav",
        "https://blob.vercel-storage.com/a.wav",
        "https://evilblob.vercel-storage.com/a.wav",
        "https://x.blob.vercel-storage.com.example.com/a.wav",
        "https://x.blob.vercel-storage.com./a.wav",
        "https://x.blob.vercel-storage.com@example.com/a.wav",
        "https://user:pass@x.blob.vercel-storage.com/a.wav",
        "https://x.blob.vercel-storage.com:8443/a.wav",
        "https://example.com\\@x.blob.vercel-storage.com/a.wav",
        "https://example.com#.blob.vercel-storage.com",
        "//x.blob.vercel-storage.com/a.wav",
        "https://x.blob.vercel-storage.com/\x00",
        "",
        "https://xn--a.blob.vercel-storage.com/a",
    ],
)
def test_refuses_addresses_outside_blob_storage(blob, url):
    response = analyse(url)

    assert response.status_code == 400
    assert response.json() == {"error": "bad-url"}
    assert blob.requested == []


def test_does_not_follow_redirects(blob):
    blob.response = httpx.Response(302, headers={"Location": "https://example.com/"})

    response = analyse()

    assert response.status_code == 502
    assert response.json() == {"error": "download-failed"}
    assert blob.requested == [URL]


@pytest.mark.parametrize("status", [403, 404, 500])
def test_reports_a_failed_download(blob, status):
    blob.response = httpx.Response(status)

    assert analyse().json() == {"error": "download-failed"}


def test_reports_a_network_error(blob):
    def broken(request):
        raise httpx.ConnectError("no route", request=request)

    app.dependency_overrides[blob_transport] = lambda: httpx.MockTransport(broken)

    response = analyse()

    assert response.status_code == 502
    assert response.json() == {"error": "download-failed"}


def test_undecodable(blob):
    blob.response = httpx.Response(200, content=b"hello")

    response = analyse()

    assert response.status_code == 422
    assert response.json() == {"error": "undecodable"}


def test_too_long(tmp_path, blob):
    blob.response = httpx.Response(200, content=wav(tmp_path, 1206, 8000))

    response = analyse()

    assert response.status_code == 422
    assert response.json() == {"error": "too-long"}


def test_stops_downloading_a_file_larger_than_any_take(monkeypatch, blob):
    monkeypatch.setattr("main.MAX_BYTES", 1000)
    blob.response = httpx.Response(200, content=b"x" * 1001)

    response = analyse()

    assert response.status_code == 422
    assert response.json() == {"error": "too-long"}


@pytest.mark.parametrize("good", [True, False])
def test_keeps_no_audio_and_logs_no_address(tmp_path, monkeypatch, caplog, blob, good):
    scratch = tmp_path / "scratch"
    scratch.mkdir()
    content = wav(tmp_path) if good else b"hello"
    monkeypatch.setattr(tempfile, "tempdir", str(scratch))
    blob.response = httpx.Response(200, content=content)
    caplog.set_level(logging.DEBUG)

    analyse()

    assert list(scratch.iterdir()) == []
    assert "signed-token" not in caplog.text


def stream(*chunks, pulled=None):
    for chunk in chunks:
        if pulled is not None:
            pulled.append(chunk)
        yield chunk


@pytest.mark.parametrize("encoding", ["gzip", "br", "deflate", "gzip, identity"])
def test_refuses_a_compressed_download_without_expanding_it(blob, encoding):
    pulled = []
    blob.response = httpx.Response(
        200,
        headers={"Content-Encoding": encoding},
        content=stream(gzip.compress(bytes(10_000)), pulled=pulled),
    )

    response = analyse()

    assert response.status_code == 502
    assert response.json() == {"error": "download-failed"}
    assert pulled == []


def test_accepts_an_explicit_identity_encoding(tmp_path, blob):
    blob.response = httpx.Response(
        200, headers={"Content-Encoding": "identity"}, content=wav(tmp_path)
    )

    assert analyse().status_code == 200


def test_gives_up_on_a_download_that_takes_too_long(monkeypatch, blob):
    now = [1000.0]

    def drip():
        for _ in range(1000):
            now[0] += 10
            pulled.append(1)
            yield b"x"

    pulled = []
    monkeypatch.setattr("main.time", SimpleNamespace(monotonic=lambda: now[0]))
    blob.response = httpx.Response(200, content=drip())

    response = analyse()

    assert response.status_code == 502
    assert response.json() == {"error": "download-failed"}
    assert len(pulled) == main.DOWNLOAD_SECONDS // 10 + 1


def test_turns_a_request_away_while_the_instance_is_full(monkeypatch, blob):
    monkeypatch.setattr("main.SLOT_WAIT_SECONDS", 0)
    held = [main.slots.acquire(blocking=False) for _ in range(main.CONCURRENT_TAKES)]
    try:
        response = analyse()
        extra = main.slots.acquire(blocking=False)
    finally:
        for _ in held:
            main.slots.release()

    assert all(held) and not extra
    assert response.status_code == 503
    assert response.json() == {"error": "busy"}
    assert blob.requested == []


def test_a_failed_request_gives_its_slot_back(tmp_path, monkeypatch, blob):
    monkeypatch.setattr("main.SLOT_WAIT_SECONDS", 0)
    for response in [httpx.Response(404), httpx.Response(200, content=b"hello")]:
        blob.response = response
        for _ in range(main.CONCURRENT_TAKES + 1):
            assert analyse().status_code != 503
    blob.response = httpx.Response(200, content=wav(tmp_path))

    assert analyse().status_code == 200


def test_holds_a_slot_while_measuring(tmp_path, monkeypatch, blob):
    free = []

    def spy(*measured):
        taken = 0
        while main.slots.acquire(blocking=False):
            taken += 1
        for _ in range(taken):
            main.slots.release()
        free.append(taken)
        return {}

    monkeypatch.setattr("main.measure", spy)
    blob.response = httpx.Response(200, content=wav(tmp_path))

    analyse()

    assert free == [main.CONCURRENT_TAKES - 1]
