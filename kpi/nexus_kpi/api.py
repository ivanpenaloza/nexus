from __future__ import annotations

import io
import os
from urllib.parse import urlparse

import pandas as pd
from fastapi import APIRouter, FastAPI, File, Form, HTTPException, UploadFile

from nexus_kpi.engine import catalog, evaluate
from nexus_kpi.types import InvalidDataset

PREFIX = os.environ.get("KPI_PREFIX", "/kpi")
MAX_BYTES = int(os.environ.get("KPI_MAX_UPLOAD_MB", "50")) * 1024 * 1024
# Only this bucket may be read through s3_uri. Empty disables S3 input.
S3_BUCKET = os.environ.get("KPI_S3_BUCKET", "")

router = APIRouter(prefix=PREFIX)


@router.get("/healthz")
def healthz() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/model-types")
def model_types() -> list[dict]:
    return catalog()


def _read_s3(uri: str) -> bytes:
    parsed = urlparse(uri)
    if parsed.scheme != "s3" or not parsed.path.strip("/"):
        raise HTTPException(400, "s3_uri must look like s3://bucket/key.csv")
    if not S3_BUCKET or parsed.netloc != S3_BUCKET:
        raise HTTPException(403, "this bucket is not allowed")
    import boto3

    s3 = boto3.client("s3")
    key = parsed.path.lstrip("/")
    if s3.head_object(Bucket=S3_BUCKET, Key=key)["ContentLength"] > MAX_BYTES:
        raise HTTPException(413, "file is too large")
    return s3.get_object(Bucket=S3_BUCKET, Key=key)["Body"].read()


@router.post("/evaluate")
async def evaluate_endpoint(
    model_type: str = Form(...),
    file: UploadFile | None = File(None),
    s3_uri: str | None = Form(None),
    threshold: float = Form(0.5, ge=0, le=1),
) -> dict:
    if (file is None) == (s3_uri is None):
        raise HTTPException(400, "send exactly one of: file, s3_uri")
    if file is not None:
        content = await file.read(MAX_BYTES + 1)
        if len(content) > MAX_BYTES:
            raise HTTPException(413, "file is too large")
    else:
        content = _read_s3(s3_uri)

    try:
        table = pd.read_csv(io.BytesIO(content))
    except (ValueError, UnicodeDecodeError):
        raise HTTPException(400, "the file is not a readable CSV") from None
    try:
        return evaluate(model_type, table, {"threshold": threshold})
    except KeyError as error:
        raise HTTPException(404, str(error.args[0])) from None
    except InvalidDataset as error:
        raise HTTPException(422, str(error)) from None


app = FastAPI(
    title="Nexus KPI API", docs_url=f"{PREFIX}/docs", openapi_url=f"{PREFIX}/openapi.json"
)
app.include_router(router)
