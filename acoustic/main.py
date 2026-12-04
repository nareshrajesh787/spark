"""The private acoustic service: it downloads a take, measures it and keeps nothing."""

import logging
import re
import tempfile
import threading
import time
from typing import IO, Annotated

import httpx
from fastapi import APIRouter, Depends, FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, StrictStr, ValidationError

from analyze import AudioError, measure, read
from auth import Refusal, require_secret

# The size limit of a take (`web/src/takes/limits.ts`).
MAX_BYTES = 100 * 1024 * 1024
# For the whole download; the function itself is stopped after 300 s.
DOWNLOAD_SECONDS = 120
# A 20-minute take needs about 500 MB to measure and the function has 2 GB.
CONCURRENT_TAKES = 2
SLOT_WAIT_SECONDS = 60
slots = threading.BoundedSemaphore(CONCURRENT_TAKES)
BLOB_HOST = re.compile(r"([a-z0-9-]+\.)+blob\.vercel-storage\.com")

# httpx logs each request's address, and these addresses grant access to audio.
logging.getLogger("httpx").setLevel(logging.WARNING)

# Callers keep the path prefix, so routes live under it.
router = APIRouter(prefix="/acoustic")


class AnalyzeRequest(BaseModel):
    url: StrictStr


async def analyze_request(request: Request) -> AnalyzeRequest:
    # Read by hand so that nothing is parsed before the secret is checked.
    try:
        return AnalyzeRequest.model_validate_json(await request.body())
    except ValidationError:
        raise Refusal(400, "bad-request") from None


def blob_transport() -> httpx.BaseTransport | None:
    """The network, unless a test stands in for it."""
    return None


def blob_url(url: str) -> httpx.URL:
    """Only blob storage is ever fetched. The address is checked as parsed by
    the client that fetches it."""
    try:
        parsed = httpx.URL(url)
        host = parsed.host  # decodes punycode, which can fail
    except (httpx.InvalidURL, ValueError):
        raise Refusal(400, "bad-url") from None
    if (
        parsed.scheme != "https"
        or parsed.userinfo
        or parsed.port is not None
        or not BLOB_HOST.fullmatch(host)
    ):
        raise Refusal(400, "bad-url")
    return parsed


def download(url: httpx.URL, into: IO[bytes], transport) -> None:
    size = 0
    deadline = time.monotonic() + DOWNLOAD_SECONDS
    try:
        with (
            httpx.Client(transport=transport, trust_env=False, timeout=30) as client,
            client.stream(
                "GET",
                url,
                headers={"Accept-Encoding": "identity"},
                follow_redirects=False,
            ) as response,
        ):
            # A compressed body could expand far past the cap in a single chunk.
            encoding = response.headers.get("content-encoding", "identity")
            if response.status_code != 200 or encoding.strip().lower() != "identity":
                raise Refusal(502, "download-failed")
            # Chunks as they arrive, so that a slow drip meets the deadline.
            for chunk in response.iter_bytes():
                if time.monotonic() > deadline:
                    raise Refusal(502, "download-failed")
                size += len(chunk)
                if size > MAX_BYTES:
                    raise Refusal(422, "too-long")
                into.write(chunk)
    except httpx.HTTPError:
        raise Refusal(502, "download-failed") from None
    into.flush()


@router.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@router.post("/analyze", dependencies=[Depends(require_secret)])
def analyze_take(
    body: Annotated[AnalyzeRequest, Depends(analyze_request)],
    transport: Annotated[httpx.BaseTransport | None, Depends(blob_transport)],
) -> dict:
    url = blob_url(body.url)
    if not slots.acquire(timeout=SLOT_WAIT_SECONDS):
        raise Refusal(503, "busy")
    try:
        with tempfile.NamedTemporaryFile() as file:
            download(url, file, transport)
            try:
                samples, span = read(file.name)
            except AudioError as error:
                raise Refusal(422, error.code) from None
        return measure(samples, span)
    finally:
        slots.release()


app = FastAPI()
app.include_router(router)


@app.exception_handler(Refusal)
def refused(_: Request, refusal: Refusal) -> JSONResponse:
    return JSONResponse({"error": refusal.code}, status_code=refusal.status)
