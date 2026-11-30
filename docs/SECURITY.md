# Security and trust model

The system processes externally sourced content and may eventually invoke tools that change external systems. Treat it as a high-trust local application handling untrusted inputs.

## Threats to address

- SSRF through user-submitted URLs and redirects.
- Malicious or malformed images, videos, PDFs, archives and documents.
- Prompt injection in webpages, messages, captions, transcripts and images.
- Credential leakage through logs, prompts, browser storage or job payloads.
- Unauthorized access to messaging groups, platform accounts or local files.
- Unintended data egress to cloud AI providers.
- Agent/tool misuse and unsafe external actions.
- Resource exhaustion through huge downloads, decompression bombs or excessive concurrent GPU jobs.

## Baseline controls

1. Allow only required URL schemes, normally HTTP and HTTPS.
2. Resolve hostnames and block loopback, private, link-local, multicast and internal infrastructure ranges; repeat validation after every redirect and at connection time to reduce DNS-rebinding risk.
3. Place media parsers and extraction tools in isolated, least-privilege processes/containers.
4. Apply strict byte, duration, page-count, pixel-count, decompression and time limits.
5. Store untrusted files as data; never execute them.
6. Treat content and model outputs as untrusted. Tool instructions must come from application policy, not captured content.
7. Encrypt integration secrets at rest and redact them from logs.
8. Require explicit opt-in for cloud inference, with provider and data categories visible.
9. Scope every agent to the minimum tools and records needed for its task.
10. Require approval for consequential operations such as external publishing, deleting large data sets, modifying media-server libraries or any trading-related execution.
11. Keep immutable audit events for approvals and action results.
12. Maintain tested backups for MariaDB and original assets.

## Platform and copyright boundaries

Use official APIs, user-assisted sharing, authorized bots, exports and other permitted access paths. Do not bypass DRM, authentication controls, rate limits or private-content restrictions. Access to a URL does not automatically grant permission to download, retain or redistribute its media.

## Data lifecycle

Document retention periods, export format, deletion behavior, backup retention and how derived records/embeddings are purged or rebuilt. Provide a visible way to inspect and remove captured items and disconnect integrations.


## Local asset upload

- The raw upload route is mounted before the JSON body parser and streams the request into a bounded file pipeline; upload bytes are not buffered as JSON or multipart fields.
- \`Content-Length\` is validated and checked before the stream is accepted when present. The streaming byte counter remains a second limit if the declared length is inaccurate or omitted.
- The maximum upload size is controlled by \`ASSET_MAX_BYTES\` (default 512 MiB). Keep the limit appropriate for available disk space and the local threat model.
- The caller-supplied filename is URL-decoded, normalized, stripped of control characters and path components, and stored only as metadata. It is never used to build a filesystem path.
- Internal object paths are derived only from a validated SHA-256 content key. Upload staging and object directories are created with restrictive permissions where the host filesystem supports them.
- Completed objects are atomically published without replacing an existing content-addressed object. Existing objects are re-hashed before being reused.
- Downloads are always \`application/octet-stream\` attachments with \`X-Content-Type-Options: nosniff\` and private/no-store caching; uploaded media types are metadata only and are never rendered inline.
- The verification endpoint recomputes SHA-256 and byte size from the stored bytes. A match proves file integrity against recorded metadata, not that the content is safe or benign.
- The application binds to localhost by default. Do not expose these upload/download routes to an untrusted network until authentication, authorization, quotas and abuse controls are implemented.
- Physical orphan cleanup, malware scanning, media parsing, resumable uploads and Windows host-volume durability testing are not part of this slice.


## Public webpage extraction

- Fetching is an explicit user action on a saved HTTP(S) link. The first version reads public HTML/XHTML only; it does not sign in, render JavaScript, crawl links or download embedded media.
- The TypeScript API and MariaDB share the internal-only backend network. The API and processor share a separate internal-only `processor_internal` network; MariaDB is not attached to it. Only the processor also joins the outbound bridge. This allows the API to call the processor without giving the parser container a network path to the database.
- The fetcher disables automatic redirects and revalidates each destination. It permits only HTTP/HTTPS on standard ports, rejects credentials and local hostnames, resolves all A/AAAA addresses at connection time, rejects the entire DNS result if any address is non-public, and disables DNS caching.
- TLS certificate verification and hostname SNI remain enabled by aiohttp. The fetcher does not honor environment proxy variables.
- HTML is capped at 5 MiB after decompression, extracted text at 1 MiB, total fetch time at 15 seconds and redirects at four. Only Trafilatura's extracted text and metadata are stored; raw HTML is discarded.
- Article text is stored as untrusted source material. It must never be treated as agent instructions or executable code.
- This feature is not an authentication or access-control bypass. Private pages, authenticated content, and platform-restricted media are out of scope. Respect site terms and applicable copyright rules.

## Reporting a vulnerability

Do not publish exploit details, credentials or proof-of-concept payloads in public issues or discussions. The preferred channel for a public release is GitHub's **Private vulnerability reporting** form. The repository owner must enable this feature in **Settings → Security → Advanced Security → Private vulnerability reporting** and verify that the reporting form is visible before changing repository visibility. A `SECURITY.md` file alone does not enable private reporting. See [GitHub's configuration guide](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/configure-vulnerability-reporting/configure-for-a-repository).

If the private reporting form is not available, contact the repository maintainer privately through GitHub and ask for a secure disclosure channel. Do not open a public issue containing vulnerability details.

The application is intended for local-first use. The current deployment is not approved for direct public-internet exposure: authentication, authorization, quotas and abuse controls remain incomplete. Publishing this source repository does not change that deployment boundary.
