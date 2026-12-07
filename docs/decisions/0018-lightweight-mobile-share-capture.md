# ADR 0018: Lightweight mobile share capture

- **Status:** Accepted
- **Date:** 2026-12-07
- **Decision owners:** PIE maintainers
- **Related:** #52, #55

## Context

PIE needs a low-friction way to receive content a user deliberately shares from WhatsApp and other phone apps. Always-on notification access, reverse-engineered WhatsApp sessions, a native mobile client and a WhatsApp Business connector add more runtime, permission and maintenance surface than this initial capture need requires.

The existing API already supports idempotent URL/text capture and records integration metadata in `source_records`. The React/Vite application is served by Nginx and already proxies same-origin `/api/` requests.

## Decision

Use one small phone-share workflow with two clients:

- Android: an installable PWA declared with the Web App Manifest `share_target` member. A narrowly scoped service worker accepts the browser's POST share request, extracts title/text/URL, and forwards JSON to the existing capture API.
- iPhone: a user-created Apple Shortcut shown in the native Share Sheet. It posts JSON to the same capture endpoint. Do not add a native iOS app or Shortcuts-specific server integration.

Both clients call `POST /api/captures/share`. That endpoint extracts HTTP(S) URLs in deterministic field order, creates one existing content capture per unique link, and saves a single note when the share has no links. Shared context is retained as `raw_text`; the source record marks `integration=mobile-share`, a stable share fingerprint and a display-only sender label.

Use existing MariaDB/Kysely, source/content records, canonical URL rules and idempotency. No database migration or runtime package is required. The first slice accepts links and text only; no multipart file persistence is introduced.

## Security and limitations

- Only HTTP(S) URLs without embedded credentials are accepted as direct URL input. URL-like text is parsed but never fetched during share capture.
- Captured links go through the existing content/source path. Any later extraction still uses ADR 0011's restricted adapter and SSRF protections.
- The web app must be reached from the phone through a private HTTPS route. Do not expose the default unauthenticated local service directly to the public internet.
- The service worker intercepts only same-origin POST requests to `/share-target`; it does not cache pages or intercept normal API/navigation traffic.
- The first slice does not read WhatsApp group history, inspect notifications, automate WhatsApp UI, delete any WhatsApp message or download third-party audiovisual media.
- The native share sheet is user-initiated. A share that fails because the private PIE host is offline can be retried; server-side idempotency makes partial/repeated submissions safe.

## Alternatives considered

| Option | Decision | Reason |
|---|---|---|
| Android PWA Share Target | **Adopt** | Native Android share-menu entry with no native app or extra runtime |
| iPhone Shortcuts Share Sheet | **Adopt** | Uses built-in iOS automation to POST to PIE without a dedicated app |
| Notification listener/background WhatsApp monitor | **Reject** | Requires broad notification access and does not reliably reveal all message content |
| WhatsApp Business webhook | **Defer** | Adds credentials, public webhook configuration and a separate business-number workflow |
| Unofficial WhatsApp Web client/session automation | **Reject** | Unapproved protocol/session handling and account-security/terms risk |
| Native Android/iOS application | **Defer** | Not required for URL/text sharing and would increase maintenance surface |

## Consequences

- Android installation requires a supported browser, service-worker control and a secure context (HTTPS, apart from localhost development).
- iPhone users must create/import the Shortcut manually; this repository does not bundle a signed Shortcut file.
- File attachments and canonical WhatsApp source-message grouping remain future work under #53 and the safe media pipeline.
- The local app must be made privately reachable from the phone before sharing can work; the default Compose loopback binding remains unchanged.
