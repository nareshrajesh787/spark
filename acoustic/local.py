"""The service reading recordings from a folder on this machine, for the
evaluation harness (`web/eval/`). Never deployed as an entry point.

    EVAL_AUDIO_DIR=../web/eval/audio ACOUSTIC_SECRET=... \\
        uv run --with uvicorn uvicorn local:app --host 127.0.0.1 --port 8001
"""

import os
from pathlib import Path

import httpx

from main import app, blob_transport


def folder(directory: Path):
    """Stands in for blob storage: the path of an address names a file."""
    root = Path(directory).resolve()

    def serve(request: httpx.Request) -> httpx.Response:
        path = (root / request.url.path.lstrip("/")).resolve()
        if not path.is_relative_to(root) or not path.is_file():
            return httpx.Response(404)
        return httpx.Response(200, content=path.read_bytes())

    return lambda: httpx.MockTransport(serve)


if os.environ.get("EVAL_AUDIO_DIR"):
    app.dependency_overrides[blob_transport] = folder(
        Path(os.environ["EVAL_AUDIO_DIR"])
    )
