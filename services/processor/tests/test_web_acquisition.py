import asyncio
import socket

import pytest
from fastapi.testclient import TestClient

from processor import web_acquisition
from processor.main import app

client = TestClient(app)


@pytest.mark.parametrize(
    "url",
    [
        "file:///etc/passwd",
        "ftp://example.com/article",
        "http://127.0.0.1/",
        "http://10.0.0.4/",
        "http://[::1]/",
        "http://localhost/",
        "http://router.local/",
        "http://example.com:8080/",
        "https://user:secret@example.com/",
    ],
)
def test_validate_rejects_unsafe_webpage_urls(url: str) -> None:
    with pytest.raises(web_acquisition.UnsafeWebUrlError):
        web_acquisition.validate_public_web_url(url)


def test_validate_strips_fragment_without_changing_query() -> None:
    result = web_acquisition.validate_public_web_url(
        "https://example.com/articles/one?ref=mail#section"
    )

    assert result == "https://example.com/articles/one?ref=mail"


def test_public_address_resolver_rejects_mixed_public_and_private_dns(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class FakeLoop:
        async def getaddrinfo(self, host: str, port: int, **kwargs: object):
            return [
                (
                    socket.AF_INET,
                    socket.SOCK_STREAM,
                    socket.IPPROTO_TCP,
                    "",
                    ("93.184.216.34", port),
                ),
                (
                    socket.AF_INET,
                    socket.SOCK_STREAM,
                    socket.IPPROTO_TCP,
                    "",
                    ("10.0.0.12", port),
                ),
            ]

    monkeypatch.setattr(asyncio, "get_running_loop", lambda: FakeLoop())
    resolver = web_acquisition.PublicAddressResolver()

    with pytest.raises(web_acquisition.UnsafeDestinationError):
        asyncio.run(resolver.resolve("example.com", 443))


def test_public_address_resolver_accepts_public_dns_results(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class FakeLoop:
        async def getaddrinfo(self, host: str, port: int, **kwargs: object):
            return [
                (
                    socket.AF_INET,
                    socket.SOCK_STREAM,
                    socket.IPPROTO_TCP,
                    "",
                    ("93.184.216.34", port),
                )
            ]

    monkeypatch.setattr(asyncio, "get_running_loop", lambda: FakeLoop())
    resolver = web_acquisition.PublicAddressResolver()

    result = asyncio.run(resolver.resolve("example.com", 443))

    assert result[0]["host"] == "93.184.216.34"
    assert result[0]["port"] == 443


def test_extract_html_document_preserves_article_text_and_metadata() -> None:
    html = """
    <!doctype html>
    <html lang="en">
      <head>
        <title>Example Research Article</title>
        <meta name="author" content="Ada Lovelace">
        <meta property="article:published_time" content="2026-11-30">
      </head>
      <body>
        <header><nav>Home About Contact</nav></header>
        <main>
          <article>
            <h1>Example Research Article</h1>
            <p>Reliable systems keep original evidence close to the derived interpretation.</p>
            <p>Every saved source should retain its original address and the time
              it was retrieved.</p>
            <p>Extracted text must be stored separately from the original page and
              remain replaceable.</p>
            <p>Bounded processing keeps large or hostile documents from
              exhausting local resources.</p>
          </article>
        </main>
        <footer>Privacy Terms Cookie settings</footer>
      </body>
    </html>
    """

    result = web_acquisition.extract_html_document(html, "https://example.com/article")

    assert result["title"] == "Example Research Article"
    assert "Reliable systems keep original evidence" in str(result["text"])
    assert result["wordCount"] > 20
    assert len(str(result["contentSha256"])) == 64


def test_processor_endpoint_rejects_private_destinations() -> None:
    response = client.post("/extract/webpage", json={"url": "http://127.0.0.1/private"})

    assert response.status_code == 400


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1/",
        "http://[::1]/",
        "http://169.254.169.254/latest/meta-data/",
        "http://example.com:8080/",
    ],
)
def test_fetch_public_html_rejects_unsafe_url_before_network(
    url: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def unexpected_fetch(*args: object, **kwargs: object):
        raise AssertionError("network fetch must not be attempted")

    monkeypatch.setattr(web_acquisition.aiohttp.ClientSession, "get", unexpected_fetch)

    with pytest.raises(web_acquisition.UnsafeWebUrlError):
        asyncio.run(web_acquisition.fetch_public_html(url))


def test_public_address_resolver_rejects_ipv4_mapped_private_ipv6(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class FakeLoop:
        async def getaddrinfo(self, host: str, port: int, **kwargs: object):
            return [
                (
                    socket.AF_INET6,
                    socket.SOCK_STREAM,
                    socket.IPPROTO_TCP,
                    "",
                    ("::ffff:10.0.0.12", port, 0, 0),
                )
            ]

    monkeypatch.setattr(asyncio, "get_running_loop", lambda: FakeLoop())

    with pytest.raises(web_acquisition.UnsafeDestinationError):
        asyncio.run(web_acquisition.PublicAddressResolver().resolve("example.com", 443))
