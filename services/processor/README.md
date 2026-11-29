# Processor service

Python service boundary for media acquisition helpers, OCR, transcription, frame analysis, document parsing, embedding generation and multimodal extraction.

Keep this service focused on computational/media work. It should receive stable asset IDs and job contracts rather than large files embedded in HTTP/queue payloads. Application ownership, permissions and durable job state remain in the TypeScript API and database.

The initial service only exposes liveness/readiness endpoints. Processing capabilities are intentionally not mocked as complete.
