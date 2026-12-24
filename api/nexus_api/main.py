from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from nexus_kpi import catalog

from nexus_api import installation
from nexus_api.config import get_settings
from nexus_api.db import new_session
from nexus_api.deps import Caller
from nexus_api.routers import accounts, evaluations, projects, registry

api = APIRouter(prefix="/api")
api.include_router(accounts.router)
api.include_router(projects.router)
api.include_router(registry.router)
api.include_router(evaluations.router)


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
    yield


app = FastAPI(
    title="Nexus API",
    version="1.0.0",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)
app.include_router(api)
