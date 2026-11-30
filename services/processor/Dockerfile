ARG PYTHON_IMAGE=python:3.13-slim-bookworm

FROM ${PYTHON_IMAGE} AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY services/processor/pyproject.toml ./pyproject.toml
COPY services/processor/src ./src

RUN python -m pip install --no-cache-dir --disable-pip-version-check . \
    && useradd --system --uid 10001 --create-home --shell /usr/sbin/nologin processor

USER 10001:10001
EXPOSE 8100
CMD ["python", "-m", "uvicorn", "processor.main:app", "--host", "0.0.0.0", "--port", "8100"]
