# ADR 0011: Restricted public webpage extraction

- **Status:** Accepted for explicit single-page public HTML extraction
- **Date:** 2026-11-30
- **Scope:** Acquire and extract the main text of one user-selected public webpage, retaining the original source and extraction provenance.

## Context

The first capture slice records URL/text submissions and original provenance, but a saved link does not yet contain the article text. Web extraction must not become an unrestricted crawler or a path to internal network access. It must also preserve the submitted URL even when extraction fails, distinguish the original address from a redirect destination, and store derived text separately from the original source record.

The API and database intentionally run on an internal-only Compose network. The processor is the existing runtime boundary for content parsing and media work; granting only that service limited public egress is preferable to giving the API process network access.

## Open-source and tool evaluation

Search date: 2026-11-30.

| Candidate | Evidence / fit | Decision |
|---|---|---|
| [Trafilatura](https://github.com/adbar/trafilatura) 2.4.0, Apache-2.0 | Maintained Python library; the 2.4.0 release was published November 23, 2026. Extracts primary text and structured title/author/date/language metadata from already-fetched HTML and supports JSON output. It provides the text extraction capability without imposing a database or crawler. | **ADOPT** in the processor, pinned to 2.4.0. Use it only on a bounded HTML string; do not delegate network fetching to its built-in URL downloader. |
| [aiohttp](https://github.com/aio-libs/aiohttp) 3.14.3, Apache-2.0 AND MIT | Actively maintained async HTTP client. Its connector supports a pluggable DNS resolver, allowing the processor to validate A/AAAA responses at connection time while aiohttp retains normal hostname-based TLS verification. Release 3.14.3 was published July 23, 2026. | **ADOPT** in the processor, pinned to 3.14.3, with a first-party public-address resolver and manual redirect handling. |
| [Mozilla Readability](https://github.com/mozilla/readability) 0.6.0, Apache-2.0 | Strong standalone reader-mode extractor, but it accepts a DOM rather than fetching a page. A Node integration would also require a DOM implementation and separate sanitization decisions; it would duplicate the new Python processor path. | **REJECT for this adapter**; retain as an alternative if a browser-side reader mode is needed later. |
| Trafilatura's built-in fetch helper | Convenient URL-to-text shortcut, but hides connection and redirect behavior behind its downloader and does not provide the explicit connection-time DNS policy required here. | **REJECT for network acquisition**; Trafilatura is used only after the controlled fetcher has returned bounded HTML. |

Trafilatura's license and extraction API are documented in its [2.4.0 documentation](https://trafilatura.readthedocs.io/en/stable/index.html) and [Python usage reference](https://trafilatura.readthedocs.io/en/latest/usage-python.html). aiohttp's resolver and client behavior are documented in the [aiohttp documentation](https://docs.aiohttp.org/). OWASP's SSRF guidance warns that checking DNS separately from the eventual connection leaves a DNS-rebinding/time-of-check gap; the fetcher therefore enforces the policy inside the resolver used by the live connection and applies it again on every redirect ([OWASP SSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)).

## Decision

1. Add an explicit **Extract article text** action for saved HTTP(S) links. Do not fetch every URL automatically when it is captured.
2. Keep acquisition in the existing Python processor service. The API and MariaDB stay on the internal backend network. Add a separate internal-only `processor_internal` network shared by only the API and processor; attach the processor additionally to an outbound bridge. This lets the API call the processor while the processor has no network path to MariaDB.
3. Fetch with aiohttp using a custom resolver. At connection time, resolve all returned A/AAAA records and reject the entire result if any address is not globally routable. Reject local and non-public hostnames, private/reserved IP literals, URL credentials, non-HTTP schemes and non-standard ports.
4. Disable automatic redirects and DNS caching. Validate every redirect target before making the next request. Keep normal TLS certificate validation and hostname SNI enabled; ignore environment proxy variables.
5. Accept HTML/XHTML only. Bound the request to 15 seconds, four redirects, 5 MiB of decompressed HTML and 1 MiB of extracted UTF-8 text. Stream the response and enforce the byte limit independently of Content-Length.
6. Pass the fetched HTML to Trafilatura 2.4.0 for main-text and metadata extraction. Do not execute page scripts, render JavaScript, fetch embedded images/media, follow page links, access authenticated content or bypass platform controls.
7. Store extraction text in a new `web_extractions` table. Preserve the original `content_items.raw_text`, original canonical URL and source record. Each extraction records the requested URL, final redirect URL, extractor/version, title, author/date/language, timestamp, word count and SHA-256 digest. Retain the latest ten extraction records in the detail response.
8. Validate the processor payload in the API and recompute the text SHA-256 before persistence. Keep raw HTML transient; never return it to the browser.
9. Treat extracted text as untrusted source material, not instructions for agents or executable code.

## Consequences

- A captured link can now be turned into locally stored article text with explicit provenance and repeatable extraction history.
- The API and database remain without outbound network access. The processor does not share a Docker network with MariaDB; it can reach the API only through the dedicated internal processor network and public sites through its separate outbound bridge.
- Public-only fetching intentionally excludes private URLs, local services, non-standard ports, login/session-based pages, browser-side JavaScript pages, PDF/document downloads, media acquisition and bulk crawling.
- DNS rebinding and redirect SSRF controls are enforced at the connection resolver rather than by URL string checks alone. Hosted CI tests the validation logic and processor behavior; a target-machine security review is still required before exposing the app to an untrusted LAN.
- No browser DOM, headless browser, general crawler, queue or new database service is introduced.

## References

- [Trafilatura 2.4.0 documentation](https://trafilatura.readthedocs.io/en/stable/index.html)
- [Trafilatura 2.4.0 Python output fields](https://trafilatura.readthedocs.io/en/latest/usage-python.html)
- [Trafilatura 2.4.0 PyPI release](https://pypi.org/project/trafilatura/2.4.0/)
- [aiohttp 3.14.3 PyPI release](https://pypi.org/project/aiohttp/3.14.3/)
- [OWASP SSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)
