# Processor service

Python service boundary for media acquisition helpers, OCR, transcription, frame analysis, document parsing, embedding generation and multimodal extraction.

Keep this service focused on computational/media work. It receives bounded requests and stable asset references rather than large files embedded in HTTP/queue payloads. Application ownership, permissions and durable job state remain in the TypeScript API and database.

## Webpage acquisition

`POST /extract/webpage` accepts one HTTP(S) URL and returns article text plus publisher metadata. It uses Trafilatura 2.4.0 to extract the main article from already-fetched HTML. The fetcher is separate from the extraction library so URL and network controls remain under application ownership.

The fetcher:

- Allows only HTTP/HTTPS on ports 80 and 443; rejects embedded credentials, local hostnames and private/reserved IP literals.
- Resolves hostnames with a custom aiohttp resolver at connection time, rejects a DNS answer if any returned address is not globally routable, and disables DNS caching.
- Disables automatic redirects and validates every redirect destination before following it.
- Accepts HTML/XHTML only; enforces a 5 MiB decompressed response limit, a 15-second total timeout and four redirects.
- Stores only extracted text and metadata, not the original HTML response. Extracted text is capped at 1 MiB.

Docker attaches the processor to a dedicated internal network shared with the API and to a separate outbound bridge. MariaDB is not attached to the processor network. The API calls the processor through its internal service address. Do not add public ports to the processor.
