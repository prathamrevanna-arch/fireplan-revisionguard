from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI

from backend.app.db import init_db
from backend.app.routers.analysis import router as analysis_router
from backend.app.routers.projects import router as projects_router
from backend.app.routers.verification import router as verification_router

# Load environment variables from repo root .env if present
repo_root = Path(__file__).resolve().parents[2]
dotenv_path = repo_root / ".env"
if dotenv_path.exists():
    load_dotenv(dotenv_path)
else:
    load_dotenv()


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title="FirePlan RevisionGuard API", version="0.1.0", lifespan=lifespan)

app.include_router(projects_router, prefix="/api/v1")
app.include_router(analysis_router, prefix="/api/v1")
app.include_router(verification_router, prefix="/api/v1")


@app.get("/health")
def health():
    return {"status": "ok"}
