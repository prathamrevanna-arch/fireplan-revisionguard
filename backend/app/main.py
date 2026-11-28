from contextlib import asynccontextmanager

from fastapi import FastAPI

from backend.app.db import init_db
from backend.app.routers.analysis import router as analysis_router
from backend.app.routers.projects import router as projects_router
from backend.app.routers.verification import router as verification_router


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
