from __future__ import annotations

import asyncio
import hashlib
import ipaddress
import json
import socket
from dataclasses import dataclass
from importlib.metadata import version
from urllib.parse import urljoin, urlsplit, urlunsplit

import aiohttp
import trafilatura
from aiohttp.abc import AbstractResolver

from processor.schema_org import extract_article_author_profiles

MAX_URL_LENGTH = 4096
MAX_HTML_BYTES = 5 * 1024 * 1024
MAX_EXTRACTED_TEXT_BYTES = 1024 * 1024
MAX_REDIRECTS = 4
FETCH_TIMEOUT_SECONDS = 15

_BLOCKED_SUFFIXES = (
    ".localhost",
    ".local",
    ".internal",
    ".home.arpa",
    ".test",
    ".invalid",
    ".onion",
)


class UnsafeWebUrlError(ValueError):
    """The requested destination is not an allowed public HTTP(S) URL."""


class UnsafeDestinationError(OSError):
    """DNS resolved to an address outside the public Internet."""


class WebPageFetchError(RuntimeError):
    """The public webpage could not be fetched safely."""


class WebPageTooLargeError(WebPageFetchError):
    """The response exceeded the configured HTML or extracted-text budget."""


class WebPageNoContentError(WebPageFetchError):
    """The page did not contain enough extractable article text."""


@dataclass(frozen=True)
class FetchedPage:
    final_url: str
    content_type: str
    html: str


def _is_public_ip(value: str) -> bool:
    try:
        address = ipaddress.ip_address(value)
    except ValueError:
        return False

    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped is not None:
        address = address.ipv4_mapped

    return (
        address.is_global
        and not address.is_private
        and not address.is_loopback
        and not address.is_link_local
        and not address.is_multicast
        and not address.is_reserved
        and not address.is_unspecified
    )


def validate_public_web_url(value: str) -> str:
    if not isinstance(value, str) or not value or len(value) > MAX_URL_LENGTH:
        raise UnsafeWebUrlError("Only public HTTP(S) webpage URLs are supported.")

    candidate = value.strip()
    if candidate != value or "\\" in candidate or any(ord(char) < 0x20 for char in candidate):
        raise UnsafeWebUrlError("The webpage URL contains unsupported characters.")

    try:
        parsed = urlsplit(candidate)
        port = parsed.port
    except ValueError as error:
        raise UnsafeWebUrlError("The webpage URL is malformed.") from error

    scheme = parsed.scheme.lower()
    if scheme not in {"http", "https"}:
        raise UnsafeWebUrlError("Only HTTP and HTTPS webpages can be extracted.")
    if parsed.username is not None or parsed.password is not None:
        raise UnsafeWebUrlError("Webpage URLs must not contain embedded credentials.")

    expected_port = 443 if scheme == "https" else 80
    if port is not None and port != expected_port:
        raise UnsafeWebUrlError("Only the standard HTTP and HTTPS ports are allowed.")

    hostname = parsed.hostname
    if not hostname or "%" in hostname:
        raise UnsafeWebUrlError("The webpage URL must contain a public hostname.")

    normalized_host = hostname.rstrip(".").lower()
    if normalized_host == "localhost" or any(
        normalized_host.endswith(suffix) for suffix in _BLOCKED_SUFFIXES
    ):
        raise UnsafeWebUrlError("Local and non-public hostnames cannot be fetched.")

    try:
        ipaddress.ip_address(normalized_host)
    except ValueError:
        try:
            ascii_host = normalized_host.encode("idna").decode("ascii")
        except UnicodeError as error:
            raise UnsafeWebUrlError("The webpage hostname is invalid.") from error
        if "." not in ascii_host or len(ascii_host) > 253:
            raise UnsafeWebUrlError("A fully qualified public hostname is required.") from None
    else:
        if not _is_public_ip(normalized_host):
            raise UnsafeWebUrlError("Private, local and reserved IP addresses cannot be fetched.")

    return urlunsplit((scheme, parsed.netloc, parsed.path or "/", parsed.query, ""))


class PublicAddressResolver(AbstractResolver):
    """Resolve at connection time and reject every non-public DNS answer."""

    async def resolve(
        self,
        host: str,
        port: int = 0,
        family: int = socket.AF_UNSPEC,
    ) -> list[dict[str, object]]:
        loop = asyncio.get_running_loop()
        try:
            records = await loop.getaddrinfo(
                host,
                port,
                family=family,
                type=socket.SOCK_STREAM,
            )
        except socket.gaierror as error:
            raise OSError("The webpage hostname could not be resolved.") from error

        results: list[dict[str, object]] = []
        seen: set[tuple[int, str]] = set()
        for record_family, _socket_type, protocol, _canonical_name, socket_address in records:
            address = str(socket_address[0])
            if not _is_public_ip(address):
                raise UnsafeDestinationError("The hostname resolved to a non-public IP address.")

            key = (record_family, address)
            if key in seen:
                continue
            seen.add(key)
            results.append(
                {
                    "hostname": host,
                    "host": address,
                    "port": port,
                    "family": record_family,
                    "proto": protocol,
                    "flags": 0,
                }
            )

        if not results:
            raise OSError("The webpage hostname did not resolve to a usable public address.")
        return results

    async def close(self) -> None:
        return None


async def fetch_public_html(url: str) -> FetchedPage:
    current_url = validate_public_web_url(url)
    timeout = aiohttp.ClientTimeout(
        total=FETCH_TIMEOUT_SECONDS,
        connect=5,
        sock_read=10,
    )
    connector = aiohttp.TCPConnector(
        resolver=PublicAddressResolver(),
        use_dns_cache=False,
        force_close=True,
        limit=1,
    )
    headers = {
        "Accept": "text/html,application/xhtml+xml;q=0.9",
        "User-Agent": "PersonalIntelligenceEcosystem/0.1",
    }

    try:
        async with aiohttp.ClientSession(
            connector=connector,
            timeout=timeout,
            trust_env=False,
            headers=headers,
            cookie_jar=aiohttp.DummyCookieJar(),
            auto_decompress=True,
        ) as session:
            async with asyncio.timeout(FETCH_TIMEOUT_SECONDS):
                for redirect_count in range(MAX_REDIRECTS + 1):
                    async with session.get(current_url, allow_redirects=False) as response:
                        if response.status in {301, 302, 303, 307, 308}:
                            location = response.headers.get("Location")
                            if not location:
                                raise WebPageFetchError("The webpage returned an invalid redirect.")
                            if redirect_count >= MAX_REDIRECTS:
                                raise WebPageFetchError("The webpage exceeded the redirect limit.")
                            current_url = validate_public_web_url(urljoin(current_url, location))
                            continue

                        if response.status != 200:
                            raise WebPageFetchError(f"The webpage returned HTTP {response.status}.")

                        content_type = (
                            response.headers.get("Content-Type", "")
                            .split(";", 1)[0]
                            .strip()
                            .lower()
                        )
                        if content_type not in {"text/html", "application/xhtml+xml"}:
                            raise WebPageFetchError(
                                "The destination did not return an HTML webpage."
                            )

                        declared_length = response.headers.get("Content-Length")
                        if declared_length:
                            try:
                                if int(declared_length) > MAX_HTML_BYTES:
                                    raise WebPageTooLargeError(
                                        "The webpage exceeds the 5 MiB download limit."
                                    )
                            except ValueError as error:
                                raise WebPageFetchError(
                                    "The webpage returned an invalid content length."
                                ) from error

                        body = bytearray()
                        async for chunk in response.content.iter_chunked(64 * 1024):
                            if len(body) + len(chunk) > MAX_HTML_BYTES:
                                raise WebPageTooLargeError(
                                    "The webpage exceeds the 5 MiB download limit."
                                )
                            body.extend(chunk)

                        charset = response.charset or "utf-8"
                        try:
                            html = bytes(body).decode(charset, errors="replace")
                        except LookupError:
                            html = bytes(body).decode("utf-8", errors="replace")
                        if not html.strip():
                            raise WebPageNoContentError(
                                "The webpage returned an empty HTML document."
                            )
                        return FetchedPage(
                            final_url=current_url,
                            content_type=content_type,
                            html=html,
                        )
    except (WebPageFetchError, UnsafeWebUrlError):
        raise
    except (aiohttp.ClientError, TimeoutError, OSError) as error:
        raise WebPageFetchError(
            "The webpage could not be fetched from a safe public destination."
        ) from error

    raise WebPageFetchError("The webpage could not be fetched.")


def _metadata_text(value: object, limit: int) -> str | None:
    if isinstance(value, str):
        normalized = value.strip()
    elif isinstance(value, list):
        normalized = ", ".join(str(part).strip() for part in value if str(part).strip())
    else:
        return None
    if not normalized:
        return None
    return normalized[:limit]


def extract_html_document(html: str, final_url: str) -> dict[str, object]:
    serialized = trafilatura.extract(
        html,
        url=final_url,
        output_format="json",
        with_metadata=True,
        include_comments=False,
        include_tables=True,
        favor_precision=True,
    )
    if not serialized:
        raise WebPageNoContentError("No readable article text was found on this webpage.")

    try:
        document = json.loads(serialized)
    except (TypeError, json.JSONDecodeError) as error:
        raise WebPageNoContentError(
            "The webpage content could not be converted to article text."
        ) from error

    if not isinstance(document, dict):
        raise WebPageNoContentError("The webpage content could not be converted to article text.")

    text = document.get("text")
    if not isinstance(text, str) or not text.strip():
        raise WebPageNoContentError("No readable article text was found on this webpage.")

    normalized_text = text.strip()
    if len(normalized_text.encode("utf-8")) > MAX_EXTRACTED_TEXT_BYTES:
        raise WebPageTooLargeError("The extracted article exceeds the 1 MiB text limit.")

    title = _metadata_text(document.get("title"), 512)
    if not title:
        title = urlsplit(final_url).hostname or "Saved webpage"

    return {
        "title": title,
        "author": _metadata_text(document.get("author"), 512),
        "authorProfiles": extract_article_author_profiles(html, final_url),
        "publishedDate": _metadata_text(document.get("date"), 40),
        "language": _metadata_text(document.get("language"), 32),
        "text": normalized_text,
        "wordCount": len(normalized_text.split()),
        "contentSha256": hashlib.sha256(normalized_text.encode("utf-8")).hexdigest(),
    }


async def extract_webpage(url: str) -> dict[str, object]:
    source_url = validate_public_web_url(url)
    page = await fetch_public_html(source_url)
    document = await asyncio.to_thread(extract_html_document, page.html, page.final_url)
    return {
        "sourceUrl": source_url,
        "finalUrl": page.final_url,
        "extractor": "trafilatura",
        "extractorVersion": version("trafilatura"),
        **document,
    }
