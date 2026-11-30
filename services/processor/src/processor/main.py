from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from processor.web_acquisition import (
    UnsafeWebUrlError,
    WebPageFetchError,
    WebPageNoContentError,
    WebPageTooLargeError,
    extract_webpage,
)


def to_camel(value: str) -> str:
    first, *rest = value.split("_")
    return first + "".join(part.capitalize() for part in rest)


class WebExtractionRequest(BaseModel):
    url: str = Field(min_length=8, max_length=4096)


class WebExtractionResponse(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    source_url: str
    final_url: str
    extractor: str
    extractor_version: str
    title: str
    author: str | None
    published_date: str | None
    language: str | None
    text: str
    word_count: int
    content_sha256: str


app = FastAPI(
    title="Personal Intelligence Processor",
    version="0.1.0",
    description="Isolated media and AI processing service.",
)


@app.get("/health/live", tags=["health"])
async def live() -> dict[str, str]:
    return {"status": "ok", "service": "processor"}


@app.get("/health/ready", tags=["health"])
async def ready() -> dict[str, object]:
    # Model, queue and storage dependency checks will be added with their adapters.
    return {"status": "ready", "checks": {"application": "ok"}}


@app.post(
    "/extract/webpage",
    response_model=WebExtractionResponse,
    response_model_by_alias=True,
    tags=["acquisition"],
)
async def extract_public_webpage(payload: WebExtractionRequest) -> dict[str, Any]:
    try:
        return await extract_webpage(payload.url)
    except UnsafeWebUrlError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except WebPageTooLargeError as error:
        raise HTTPException(status_code=413, detail=str(error)) from error
    except WebPageNoContentError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except WebPageFetchError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
