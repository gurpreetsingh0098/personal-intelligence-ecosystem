from typing import Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from pie_media.pipeline import (
    InvalidMediaError,
    MediaLimitError,
    MediaProcessingError,
    UnsupportedMediaError,
    process_media,
)


class MediaProcessRequest(BaseModel):
    storage_key: str = Field(alias="storageKey", min_length=72, max_length=80)
    byte_size: int = Field(alias="byteSize", ge=1, le=512 * 1024 * 1024)


def to_camel(value: str) -> str:
    first, *rest = value.split("_")
    return first + "".join(part.capitalize() for part in rest)


class MediaProcessResponse(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    supported: bool
    media_kind: Literal["image", "video"]
    detected_media_type: str
    width: int = Field(ge=1, le=12_000)
    height: int = Field(ge=1, le=12_000)
    duration_ms: int | None
    codec: str | None
    derivative_role: Literal["thumbnail", "preview"]
    derivative_media_type: Literal["image/jpeg"]
    derivative_base64: str = Field(min_length=1, max_length=1_100_000)


app = FastAPI(
    title="PIE Local Media Worker",
    version="0.1.0",
    description=(
        "Processes local content-addressed media objects in an isolated no-egress container."
    ),
)


@app.get("/health/live", tags=["health"])
async def live() -> dict[str, str]:
    return {"status": "ok", "service": "media"}


@app.get("/health/ready", tags=["health"])
async def ready() -> dict[str, object]:
    return {"status": "ready", "checks": {"worker": "ok"}}


@app.post(
    "/media/process",
    response_model=MediaProcessResponse,
    response_model_by_alias=True,
    tags=["media"],
)
async def create_media_preview(payload: MediaProcessRequest) -> dict[str, object]:
    try:
        return process_media(payload.storage_key, payload.byte_size)
    except UnsupportedMediaError as error:
        raise HTTPException(status_code=415, detail=str(error)) from error
    except MediaLimitError as error:
        raise HTTPException(status_code=413, detail=str(error)) from error
    except InvalidMediaError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except MediaProcessingError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
