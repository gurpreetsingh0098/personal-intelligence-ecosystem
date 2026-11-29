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
