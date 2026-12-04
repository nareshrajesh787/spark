"""The shared secret between the web app and this service."""

import hmac
import os

from fastapi import Request


class Refusal(Exception):
    """A request answered with `{"error": code}`."""

    def __init__(self, status: int, code: str):
        super().__init__(code)
        self.status = status
        self.code = code


def require_secret(request: Request) -> None:
    secret = os.environ.get("ACOUSTIC_SECRET", "")
    sent = request.headers.get("authorization", "")
    # With no secret set, nothing gets in.
    if not secret or not hmac.compare_digest(
        sent.encode("latin-1"), f"Bearer {secret}".encode()
    ):
        raise Refusal(401, "unauthorised")
