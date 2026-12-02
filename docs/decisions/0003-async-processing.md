# ADR 0003: Asynchronous processing for media and AI jobs

- Status: Accepted
- Date: 2026-11-29

## Context

Video transcription, OCR, frame analysis and model inference can take seconds or minutes. Keeping these operations inside request/response handlers would create timeouts and poor user feedback.

## Decision

The API persists a job record and enqueues a small, versioned job message. Workers receive stable content/asset IDs, write results to durable storage and report state transitions. Redis is coordination infrastructure, not the authoritative job history.

## Consequences

- Jobs need idempotency keys, bounded retries, cancellation and error classification.
- Progress must be stored and surfaced in the UI.
- Large media files must not be placed in queue payloads.


## Implementation status (2026-12-03)

The API now persists webpage-extraction attempts in MariaDB through `processing_jobs` and an append-only `processing_job_events` sequence. The extraction route records queued, running, succeeded and failed states; idempotency-key hashes prevent duplicate execution for the same request; the read-only `/api/jobs` list and detail endpoints expose the stored history; and the state service defines bounded retry, queued cancellation and progress-transition contracts for the eventual worker.

This first slice deliberately does **not** claim asynchronous execution: webpage extraction still runs within the existing HTTP request, so progress is not fabricated and no queue messages are currently published. BullMQ/Valkey application integration and the worker/reconciliation lifecycle remain gated on the local Docker Desktop validation recorded in ADR 0004. The Activity workspace reads date-range summary totals and searchable job/event history from MariaDB, never from transient queue state. Its Retry and queued Cancel actions use the persisted job service. Background queue execution, crash recovery and measured in-flight progress remain gated on the local Docker Desktop validation.
