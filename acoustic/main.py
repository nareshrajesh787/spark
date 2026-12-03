import parselmouth
from fastapi import APIRouter, FastAPI

# Vercel forwards the original request path, so routes live under the rewrite prefix.
router = APIRouter(prefix="/acoustic")


@router.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/health/parselmouth")
def parselmouth_health() -> dict[str, str]:
    """Shows that the native Praat library loads where this is deployed."""
    return {"praat_version": parselmouth.PRAAT_VERSION}


app = FastAPI()
app.include_router(router)
