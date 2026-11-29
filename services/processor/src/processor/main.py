from fastapi import FastAPI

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
