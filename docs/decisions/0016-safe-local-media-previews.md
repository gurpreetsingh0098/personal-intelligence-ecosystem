# ADR 0016: Safe local image and video previews

- **Status:** Accepted for implementation in #41
- **Date:** 2026-12-03
- **Decision owners:** PIE maintainers

## Context

PIE stores user-provided attachments in a SHA-256 content-addressed local asset store. The existing upload boundary records a client-supplied media type and retains original bytes, but does not inspect file signatures, decode media, generate derivatives, or support inline playback. The existing webpage processor has outbound network access for bounded public-page acquisition, so it is not an appropriate execution boundary for arbitrary uploaded media parsers.

The visual Timeline (#42) needs safe local image previews, video posters and playback, and a deterministic order for multiple media attachments on one capture. Original files and their hashes must remain unchanged.

## Decision

### 1. Preserve the existing asset store

- Keep `assets` as the canonical content-addressed object registry; do not add a second storage backend.
- Original uploaded bytes remain immutable and downloadable as attachments.
- Add one `asset_media` metadata row per supported original image/video. It records the detected media kind/MIME, dimensions, duration/codec where relevant, processing status, derivative asset references and a persisted per-content display order.
- Store generated image thumbnails and video posters as normal derived asset objects with the existing `thumbnail` / `preview` roles. Record the relationship to the original in `asset_media`.
- Derivatives are reproducible and may be replaced; originals are never modified by processing.

### 2. Isolate media parsing from webpage acquisition

- Add a dedicated internal media-worker service using the existing Python processor package, but a separate FastAPI entrypoint and Compose service.
- The media worker is attached only to the internal processor network; it has no outbound network route and no published host port.
- Mount the asset volume read-only. The API sends a validated opaque storage key and bounded metadata, never a user-controlled filesystem path or URL.
- The worker writes temporary output only to a size-limited tmpfs. It returns small derivatives and validated metadata; the API alone writes derivative bytes through the existing content-addressed asset service.
- Run without Linux capabilities, as an unprivileged user, with read-only root filesystem, no-new-privileges, and explicit CPU/memory/process limits.

### 3. Image processing

- Reuse Pillow 13.0.0 (MIT-CMU; Python >=3.11) rather than writing a custom image decoder.
- Allow only explicitly tested raster formats supported by the pinned build.
- Inspect/decode the full image, enforce file-byte and decoded-pixel/dimension limits, and treat Pillow decompression-bomb warnings as errors.
- Never disable `Image.MAX_IMAGE_PIXELS`. Apply EXIF orientation before deriving a bounded thumbnail. Do not execute embedded content or trust filename/MIME headers.
- Emit a generated JPEG/WebP thumbnail with metadata stripped and bounded dimensions/quality.

### 4. Video processing

- Reuse FFmpeg from an exact official source release; pin the version and verify its source archive/signature during image build.
- Keep FFmpeg's GPL and nonfree features at their configure defaults (both disabled; do not pass `--enable-gpl` or `--enable-nonfree`). Disable autodetected optional libraries and compile-time network support, and include only the required file protocol and tested demuxers/decoders. FFmpeg 9.1's configure script does not accept `--disable-postproc`; the postprocessing library is GPL-only and not enabled by default.
- The official FFmpeg license states that the default build is LGPL-2.1+; enabling GPL changes the resulting build's license to GPL, while enabling nonfree makes it unredistributable. Keep both disabled and publish the relevant notices/build provenance.
- Restrict inputs to explicitly allowed local container formats and video codecs; use a protocol allowlist, never follow playlists or nested/external references, and enforce probe/decode wall-clock, frame, byte and output bounds.
- Generate one bounded JPEG poster. Preserve original video bytes.
- Local playback is streamed by the API only after media validation. Support one bounded HTTP byte range; reject multi-range and unsatisfiable ranges with the correct 416 response.

### 5. Safe browser delivery and ordering

- Serve inline only a generated derivative whose role, MIME type and relationship to a validated `asset_media` record match. Set `X-Content-Type-Options: nosniff`, a fixed MIME allowlist and private cache headers.
- Never inline an unverified original file or trust its client-supplied `Content-Type`.
- Render validated image derivatives in an accessible slideshow and video originals in a native controlled player using the generated poster.
- Persist image/video order by allocating the next `sort_order` while locking the parent content row. Upload order is the initial stable order; any later manual reorder capability is separate work.
- Unsupported/corrupt files remain available as attachment downloads with an explicit unavailable-preview status; preview failure must not roll back or delete the original.

## Resource limits

The implementation must set bounded defaults for upload bytes, decoded image pixels/dimensions, video duration, allowed streams/codecs, thumbnail/poster size, processing timeout, concurrent workers, temporary output and HTTP Range size. Values belong in validated configuration and tests; do not use unlimited parser defaults.

The media worker validates these environment overrides at startup and rejects invalid values:
- `MEDIA_MAX_IMAGE_BYTES` (default/hard ceiling: 50 MiB)
- `MEDIA_MAX_VIDEO_BYTES` (default/hard ceiling: 512 MiB)
- `MEDIA_MAX_IMAGE_PIXELS` (default/hard ceiling: 40 million)
- `MEDIA_MAX_IMAGE_SIDE` (default/hard ceiling: 12,000 pixels)
- `MEDIA_MAX_VIDEO_PIXELS` (default/hard ceiling: 8,294,400)
- `MEDIA_MAX_VIDEO_SIDE` (default/hard ceiling: 3,840 pixels)
- `MEDIA_MAX_VIDEO_DURATION_SECONDS` (default/hard ceiling: 3,600 seconds)
- `MEDIA_VIDEO_CODECS` (default: h264, vp8, vp9 and av1; an operator may only select a non-empty subset of this built-in allowlist)

Operators may lower these values in `infra/.env`, but cannot raise a compiled safety ceiling or enable an unreviewed codec. The global API attachment limit remains `ASSET_MAX_BYTES`; format-specific limits determine whether a local preview can be generated. A rejected preview never removes or modifies the original upload.

## Consequences

**Positive**
- Reuses existing local asset ownership and integrity model.
- Prevents the existing outbound webpage processor from becoming the parser for untrusted media.
- Provides stable media metadata and ordering for the Timeline without N+1 reads.
- Separates trusted generated derivatives from arbitrary user uploads.

**Trade-offs**
- Adds a dedicated internal worker and a metadata migration.
- FFmpeg source build and license notices increase Docker image build time/maintenance.
- Only explicitly supported media formats are previewed; other uploads remain downloadable.

## Verification

- Fixture tests for MIME/signature mismatch, corrupted and malformed inputs, decompression bombs, oversized dimensions/duration, unsupported codecs/containers, and derivative output caps.
- Prove source asset bytes and SHA-256 are unchanged.
- Integration tests for derivative references, deterministic media ordering, safe inline headers, and bounded single-range video requests (including invalid and multi-range cases).
- Security tests prove no network/URL input is accepted by the media worker and unknown protocols/formats are rejected.
- `scripts/ci/media-worker-smoke.sh` runs inside the disposable Docker Compose CI stack and verifies the worker is attached only to an internal network, has no published port, cannot write to its read-only asset volume, creates a real JPEG derivative through the API, and leaves the original SHA-256 unchanged.
- Browser tests for image slideshow keyboard/touch/reduced-motion behavior and controlled video playback are added when the Playwright infrastructure in #37 is merged; component/API work must not wait for #37.

## References

- Pillow 13.0.0 package metadata and MIT-CMU license: https://pypi.org/project/pillow/13.0.0/
- Pillow decompression-bomb guidance: https://pillow.readthedocs.io/en/stable/handbook/security.html
- FFmpeg official releases: https://ffmpeg.org/download.html
- FFmpeg official licensing and configure options: https://www.ffmpeg.org/legal.html
- FFmpeg protocol allowlist: https://www.ffmpeg.org/ffmpeg-protocols.html
- PIE asset durability and locks: [ADR 0008](0008-asset-lifecycle-and-durability.md)
- PIE local content-addressed assets: [ADR 0007](0007-content-addressed-local-assets.md)
