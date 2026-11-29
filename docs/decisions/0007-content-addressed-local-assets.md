# ADR 0007: Content-addressed local asset storage

- Status: Accepted for the first local asset vertical slice
- Date: 2026-11-30

## Context

The capture API stores URLs, text and source provenance in MariaDB. A knowledge item must also preserve exact user-supplied file bytes and, later, permitted acquired originals. MariaDB remains the source of metadata and relationships; original bytes remain in a user-controlled local asset directory.

This slice establishes bounded local upload, content-addressed storage, stable metadata, safe download and checksum verification. It does not fetch remote media, parse documents, transcode originals or introduce a distributed object store.

## Open-source and platform evaluation

Search date: 2026-11-30.

| Candidate | Fit and evidence | Decision |
|---|---|---|
| Node.js built-in streams and filesystem/crypto APIs | \`stream.pipeline\` provides promise-based stream composition and back-pressure; \`node:crypto\` hashes bytes without loading whole files into memory. | ADOPT. Use the existing Node.js runtime for a single raw binary request, streaming digest and local filesystem writes; no new runtime dependency. |
| [Multer](https://github.com/expressjs/multer) | MIT-licensed Express middleware focused on \`multipart/form-data\`; release 2.5.0 was published on 22 October 2026. It wraps Busboy and exposes bounded multipart fields/files. | REJECT for this endpoint. The browser sends one raw file body plus metadata headers, not multipart parts. Adding multipart parsing would create work without solving a present requirement. Re-evaluate for multi-file forms or connector multipart payloads. |
| [tus-node-server](https://github.com/tus/tus-node-server) and the [tus protocol](https://tus.io/) | Official tus Node server, MIT licensed, supporting local disk and object storage. The tus project reports ongoing maintenance and resumable upload support. | DEFER. First-party local uploads are one bounded request. Use tus rather than inventing chunk offsets/recovery if interrupted large-file uploads become a real need. |
| S3-compatible object storage | Useful for shared storage, remote access or multiple API instances. | DEFER. Local-first single-machine deployment is the target; the \`AssetStorage\` interface leaves a replaceable adapter boundary. |

No third-party upload/storage dependency is introduced. The implementation uses platform APIs already available in the Node.js application.

## Decision

### Object identity and layout

- Persist original and derived files under \`ASSET_STORAGE_ROOT/objects/sha256/<prefix>/<digest>\`.
- Compute SHA-256 over exact bytes while the request streams to a temporary file.
- Derive internal keys only from the digest. Never use client filenames, URLs, MIME types or titles in paths.
- Stage incomplete writes in \`ASSET_STORAGE_ROOT/.staging\` and remove the temporary file after success or failure.
- Sync the completed temporary file before publication.
- Publish through a same-filesystem hard link so a complete object is never replaced by a partial write. If the key already exists, re-hash and verify the existing object before reuse.
- Apply restrictive file/directory modes where supported. Windows ACL and Docker host-volume behavior remain to be validated locally.

### Metadata

MariaDB \`assets\` rows contain a UUID, parent content ID, role, storage key, original filename, reported media type, measured byte size, SHA-256 digest and creation timestamp. The unique \`(content_id, sha256, role)\` index makes duplicate attachment of identical bytes idempotent. The parent foreign key cascades metadata deletion; it does not delete a shared physical object.

### API and safety boundary

- \`POST /api/inbox/:contentId/assets\` accepts one raw binary stream with \`X-File-Name\`, optional \`X-Asset-Role\`, and an optional validated \`Content-Length\`.
- \`ASSET_MAX_BYTES\` defaults to 512 MiB and is enforced before and during streaming.
- \`POST /api/assets/:assetId/verify\` recomputes digest and byte size.
- \`GET /api/assets/:assetId/download\` always sends an octet-stream attachment, \`nosniff\` and private/no-store headers. Uploaded media type is metadata only.
- The raw upload route is mounted before Express's JSON parser.
- The Inbox detail pane can attach files, download them, and explicitly verify integrity.
- The API defaults to localhost. Authentication/authorization, public network exposure and per-user quotas remain outside this local-only slice.

## Consequences and limitations

- Original file bytes are preserved without extraction or transformation.
- Equal bytes share one physical content-addressed object even when multiple content rows reference them.
- A database failure after file publication can leave an unreferenced object. Deleting it in the request error path would race with concurrent content rows; a separate reference-aware orphan collector is required.
- There is no malware scanning, file magic validation, media parsing, transcoding, resumable upload protocol or public exposure.
- CI can test stream behavior, checksums, metadata and HTTP semantics, but it does not validate Windows/Docker Desktop host-volume durability.
- The \`AssetStorage\` interface permits a future object-store adapter without changing content metadata contracts.
