# ADR 0006: First-party inbox and content detail UI

- Status: Accepted
- Date: 2026-11-30

## Context

The first capture vertical slice exposes three API operations: create a URL/text capture, list the 50 most recent items, and fetch one content item with its source records. The web application is a React 19, TypeScript, Vite and Tailwind CSS 4 workspace. The UI must make these operations usable without creating a second source of truth or implying that extraction, asset downloads, full-library search or background processing already exist.

## Open-source landscape review

Search date: 2026-11-30.

| Candidate | Evidence and licence | Decision for this slice |
|---|---|---|
| [shadcn/ui](https://github.com/shadcn-ui/ui) | Active, composable React component source; repository licence is MIT. Components can be copied into the app and modified. | REJECT for now. This view needs a small set of native form controls, buttons, a dialog and layout components. Adopting a component set now would introduce primitive/configuration decisions before a reusable application design system exists. Re-evaluate when multiple complex menus, dialogs, command surfaces and shared form patterns are implemented. |
| [TanStack Query](https://github.com/TanStack/query) | Active asynchronous server-state library; MIT licensed. Version 5.108.4 was available in the current landscape review. It supports caching, invalidation, cancellation, pagination and background refetching. | DEFER. The first inbox is a single bounded 50-item request, a lazily fetched detail request and one create mutation. A small typed API boundary plus React effects is sufficient. Re-evaluate when paginated library data, optimistic updates, background processing progress or cross-view cache synchronization becomes part of the product. |
| Existing React 19 + Tailwind CSS 4 | Already installed in the workspace and used by the starter UI. | ADOPT. Use native semantic controls and first-party application-specific layout/styles for this focused vertical slice. Do not add a new runtime dependency. |

This is first-party product presentation, not a reimplementation of a general-purpose component framework. The existing shared Zod package is extended with response schemas so the browser validates the same API contract as the server.

## Decision

- Turn the existing starter screen into an API-backed Inbox.
- Add a compact capture dialog for URL and/or text. Submit through the existing capture API with an Idempotency-Key; do not perform extraction in the browser.
- Load up to 50 latest records from the inbox API.
- Fetch source provenance lazily from the content-detail API when an item is selected.
- Keep search and Link/Note filters explicitly client-side over the returned recent items; do not describe them as full-library search.
- Present original text, canonical URL, capture timestamps, source platform, sender and integration metadata where present.
- Show explicit loading, empty, no-match, error and retry states. Check the readiness endpoint for the sidebar service indicator.
- Use the Vite development proxy for API and health requests; production deployments may set VITE_API_BASE_URL to the API origin.
- Keep the detail pane within the Inbox route. Defer a router until separate, shareable application routes are needed.

## Consequences and limitations

- No additional runtime or UI dependencies are introduced; the npm lockfile does not change.
- The API currently caps the inbox at 100 and the UI requests 50. Search and filters cover only those loaded results.
- The detail view is not yet a deep link and does not provide item editing or deletion.
- Captured URLs and text are persisted with provenance, but the UI does not claim to download original assets, extract page content, classify records or run background jobs.
- Add pagination and virtualization when the API exposes a larger library query contract; evaluate TanStack Query and TanStack Virtual at that point.
- Replace native presentation controls with selected shadcn/ui components only when shared component patterns and accessibility behavior justify the additional primitives.
