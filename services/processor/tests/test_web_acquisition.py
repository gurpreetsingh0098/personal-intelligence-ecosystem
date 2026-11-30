import asyncio
import socket

import pytest
from fastapi.testclient import TestClient

from processor import schema_org, web_acquisition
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



def test_extract_article_author_profiles_from_schema_org_json_ld() -> None:
    html = """
    <!doctype html>
    <html lang="en">
      <head>
        <script type="application/ld+json">
        {
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "NewsArticle",
              "url": "https://example.com/article",
              "author": [
                {
                  "@type": "Person",
                  "name": "Ada Lovelace",
                  "url": "/authors/ada-lovelace",
                  "description": "Mathematician and writer."
                },
                {
                  "@type": "Organization",
                  "name": "Analytical Engine Journal",
                  "url": "https://publisher.example/about"
                }
              ]
            },
            {
              "@type": "Person",
              "name": "Unrelated Sidebar Profile",
              "url": "https://example.com/sidebar"
            }
          ]
        }
        </script>
      </head>
      <body>
        <main>
          <article>
            <h1>Example Research Article</h1>
            <p>Reliable systems keep original evidence close to derived interpretation.</p>
            <p>Every saved source should retain its original address and observation time.</p>
            <p>Metadata should be treated as source claims and not as verified identity.</p>
            <p>Bounded parsing keeps hostile markup from exhausting local resources.</p>
          </article>
        </main>
      </body>
    </html>
    """

    result = web_acquisition.extract_html_document(html, "https://example.com/article")

    assert result["authorProfiles"] == [
        {
            "name": "Ada Lovelace",
            "profileUrl": "https://example.com/authors/ada-lovelace",
            "accountType": "person",
            "description": "Mathematician and writer.",
        },
        {
            "name": "Analytical Engine Journal",
            "profileUrl": "https://publisher.example/about",
            "accountType": "organization",
            "description": None,
        },
    ]


def test_json_ld_author_url_is_stored_only_when_safe_and_does_not_fetch() -> None:
    html = """
    <html>
      <head>
        <script type="application/ld+json">
        {
          "@type": "Article",
          "author": {
            "@type": "Person",
            "name": "Ada Lovelace",
            "url": "javascript:alert(1)"
          }
        }
        </script>
      </head>
      <body>
        <article>
          <h1>Example Research Article</h1>
          <p>Reliable systems keep original evidence close to derived interpretation.</p>
          <p>Every saved source should retain its original address and observation time.</p>
          <p>Metadata should be treated as source claims and not as verified identity.</p>
          <p>Bounded parsing keeps hostile markup from exhausting local resources.</p>
        </article>
      </body>
    </html>
    """

    profiles = web_acquisition.extract_html_document(
        html,
        "https://example.com/article",
    )["authorProfiles"]

    assert profiles == [
        {
            "name": "Ada Lovelace",
            "profileUrl": None,
            "accountType": "person",
            "description": None,
        }
    ]


def test_json_ld_parser_ignores_malformed_and_oversized_scripts() -> None:
    oversized = " " * (schema_org.MAX_JSON_LD_SCRIPT_BYTES + 1)
    html = f"""
    <html>
      <head>
        <script type="application/ld+json">{{not valid json}}</script>
        <script type="application/ld+json">{oversized}</script>
      </head>
      <body>
        <article>
          <h1>Example Research Article</h1>
          <p>Reliable systems keep original evidence close to derived interpretation.</p>
          <p>Every saved source should retain its original address and observation time.</p>
          <p>Metadata should be treated as source claims and not as verified identity.</p>
          <p>Bounded parsing keeps hostile markup from exhausting local resources.</p>
        </article>
      </body>
    </html>
    """

    result = web_acquisition.extract_html_document(html, "https://example.com/article")

    assert result["authorProfiles"] == []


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
