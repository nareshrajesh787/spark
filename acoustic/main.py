from fastapi import APIRouter, FastAPI

# Vercel forwards the original request path, so routes live under the rewrite prefix.
router = APIRouter(prefix="/acoustic")


@router.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


app = FastAPI()
app.include_router(router)
