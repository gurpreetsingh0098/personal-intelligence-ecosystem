# ADR 0018 — Bounded WhatsApp export archive reader

- **Status:** Accepted
- **Date:** 2026-12-07
- **Related:** #52, #53, ADR 0007, ADR 0008, ADR 0017

## Context

WhatsApp exports can be supplied as plain-text chat files or ZIP archives containing the chat text and exported attachments. The importer must inspect an untrusted archive without extracting paths to the filesystem, running imported content, following message URLs, or buffering unbounded expanded data. The existing content-addressed AssetStore remains the only binary store.

A hand-written ZIP parser would duplicate format and corruption handling, while shelling out to host utilities would make behavior depend on the runtime image and platform.

## Decision

- Use exact runtime dependency `yauzl@3.4.0` and type package `@types/yauzl@3.4.0`.
- `yauzl` is MIT-licensed, supports Node.js 12+, exposes Promise/async-iterator APIs and reads ZIP central-directory metadata rather than scanning arbitrary local headers. Its single runtime dependency is `pend@~1.2.0`.
- Use `fromBufferPromise`, `eachEntry()` and `openReadStreamPromise()` with lazy entry iteration. Do not extract archive paths to disk. Feed each attachment stream through bounded staging and the existing AssetStore.
- The browser-side `fflate@0.8.3` writer is an input-packaging adapter only. It does not inspect untrusted archives and does not replace server-side `yauzl`; the server always revalidates generated and user-supplied ZIPs.
- Keep an explicit import policy in PIE even though the reader validates ZIP structure and filenames. Reject absolute/traversal/drive/ADS paths, backslashes, NULs, path collisions, symlinks, encryption, unsupported compression, excessive entry counts, overlarge individual or total expanded sizes, excessive compression ratios, and malformed text encodings.
- Enforce limits against both declared central-directory sizes and actual bytes streamed. Abort and close the archive on any limit or format failure.
- Reject archive paths deeper than 16 segments and apply a 15-second monotonic processing-time budget, checked after archive opening, between entries and during streamed entry chunks. Return a stable timeout error rather than continuing to stage an over-budget archive. A preview is read-only and does not publish staged objects or write database rows.
- Keep archive and message content local. Never fetch extracted URLs, execute files, render raw HTML/SVG, invoke AI, or use cloud parsing in preview/import.
- If sender labels or timestamps are ambiguous, preserve the original text and raw timestamp and expose the ambiguity; do not infer identity or silently choose a locale.
- Retain attachments as inert originals. Do not generate thumbnails or inline media until #41's validation/preview pipeline is accepted.

## Consequences

- The archive reader is a narrowly scoped dependency rather than a new archive-processing service or parallel asset store.
- The runtime lockfile must be generated and verified by Node 24/npm in GitHub Actions; never hand-edit lockfile data.
- Parser-level limits and hostile archive fixtures remain mandatory. Dependency health is not a substitute for application-specific ZIP bomb, path, media and lifecycle defenses.

## Dependency evidence captured 2026-12-07

- [yauzl 3.4.0 on npm](https://www.npmjs.com/package/yauzl): MIT; latest stable version; Promise and async iterator APIs; one runtime dependency.
- [yauzl 3.4.0 source package manifest](https://github.com/thejoshwolfe/yauzl/blob/3.4.0/package.json): pins the sole runtime dependency to `pend@~1.2.0`.
- [@types/yauzl on npm](https://www.npmjs.com/package/@types/yauzl): latest stable declarations are 3.4.0; MIT.
- [Snyk package health for yauzl](https://security.snyk.io/package/npm/yauzl): reported no known vulnerabilities affecting 3.4.0 at the time checked. Re-run repository dependency checks for the exact lockfile before merge.
