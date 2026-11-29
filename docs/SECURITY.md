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
