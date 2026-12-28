import threading
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.gzip import GZipMiddleware
from nexus_kpi import catalog

from nexus_api import installation
from nexus_api.config import get_settings
from nexus_api.db import new_session
from nexus_api.deps import Caller
from nexus_api.making import loop as making_loop
from nexus_api.pipelines import sync
from nexus_api.routers import (
    accounts,
    assistant,
    comparisons,
    datasets,
    editor,
    evaluations,
    gate,
    making,
    maps,
    pipelines,
    projects,
    registry,
    runs,
    shared,
    shares,
    tools,
)

api = APIRouter(prefix="/api")
api.include_router(accounts.router)
api.include_router(projects.router)
api.include_router(registry.router)
api.include_router(evaluations.router)
api.include_router(runs.router)
api.include_router(comparisons.router)
api.include_router(tools.router)
api.include_router(maps.router)
api.include_router(maps.borders)
api.include_router(datasets.router)
api.include_router(making.everything)
api.include_router(making.router)
api.include_router(editor.router)
api.include_router(gate.router)
api.include_router(pipelines.everywhere)
api.include_router(pipelines.router)
api.include_router(assistant.router)
api.include_router(shares.router)
api.include_router(shares.received)
api.include_router(shared.router)


@api.get("/health", tags=["service"])
def health():
    return {"status": "ok", "environment": get_settings().environment}


@api.get("/catalog", tags=["service"])
def model_type_catalog(caller: Caller):
    """Every model type with the columns it needs and the KPIs and graphics it gets."""
    return catalog()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    with new_session() as db:
        installation.confirm(db)
    stop = threading.Event()
    turning = [
        threading.Thread(target=sync.loop, args=(stop,), name="pipelines", daemon=True),
        threading.Thread(target=making_loop.loop, args=(stop,), name="making", daemon=True),
    ]
    for one in turning:
        one.start()
    yield
    stop.set()
    sync.wake.set()
    making_loop.wake.set()
    for one in turning:
        one.join(timeout=15)


app = FastAPI(
    title="Nexus API",
    version="1.0.0",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)
app.add_middleware(GZipMiddleware, minimum_size=2000)
app.include_router(api)
