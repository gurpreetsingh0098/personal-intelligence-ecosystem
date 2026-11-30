from __future__ import annotations

import json
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit, urlunsplit

MAX_JSON_LD_SCRIPTS = 24
MAX_JSON_LD_SCRIPT_BYTES = 128 * 1024
MAX_JSON_LD_TOTAL_BYTES = 512 * 1024
MAX_JSON_LD_NODES = 512
MAX_JSON_LD_DEPTH = 24
MAX_AUTHOR_PROFILES = 10
MAX_PROFILE_URL_LENGTH = 2048

_ARTICLE_TYPES = {
    "article",
    "newsarticle",
    "blogposting",
    "techarticle",
    "scholarlyarticle",
    "socialmediaposting",
    "discussionforumposting",
    "report",
}


class _JsonLdScriptCollector(HTMLParser):
    """Collect only bounded application/ld+json script bodies; never fetch referenced data."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self.scripts: list[str] = []
        self._capturing = False
        self._overflow = False
        self._parts: list[str] = []
        self._script_bytes = 0
        self._total_bytes = 0
        self._script_count = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() != "script":
            return

        attributes = {key.lower(): value for key, value in attrs}
        content_type = (attributes.get("type") or "").split(";", 1)[0].strip().lower()
        self._capturing = (
            content_type == "application/ld+json"
            and self._script_count < MAX_JSON_LD_SCRIPTS
            and self._total_bytes < MAX_JSON_LD_TOTAL_BYTES
        )
        self._script_count += 1
        self._overflow = False
        self._parts = []
        self._script_bytes = 0

    def handle_data(self, data: str) -> None:
        if not self._capturing or self._overflow:
            return

        byte_count = len(data.encode("utf-8"))
        if (
            self._script_bytes + byte_count > MAX_JSON_LD_SCRIPT_BYTES
            or self._total_bytes + byte_count > MAX_JSON_LD_TOTAL_BYTES
        ):
            self._overflow = True
            self._parts = []
            return

        self._parts.append(data)
        self._script_bytes += byte_count
        self._total_bytes += byte_count

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() != "script" or not self._capturing:
            return

        if not self._overflow and self._parts:
            self.scripts.append("".join(self._parts))
        self._capturing = False
        self._parts = []


def _type_names(value: object) -> set[str]:
    values = value if isinstance(value, list) else [value]
    names: set[str] = set()
    for item in values:
        if not isinstance(item, str):
            continue
        token = item.rstrip("/").rsplit("/", 1)[-1].rsplit("#", 1)[-1].lower()
        if token:
            names.add(token)
    return names


def _collect_objects(document: object) -> list[dict[str, object]]:
    stack: list[tuple[object, int]] = [(document, 0)]
    seen: set[int] = set()
    objects: list[dict[str, object]] = []

    while stack and len(objects) < MAX_JSON_LD_NODES:
        value, depth = stack.pop()
        if depth > MAX_JSON_LD_DEPTH:
            continue

        if isinstance(value, dict):
            identity = id(value)
            if identity in seen:
                continue
            seen.add(identity)
            objects.append(value)
            if depth < MAX_JSON_LD_DEPTH:
                stack.extend((child, depth + 1) for child in reversed(list(value.values())))
        elif isinstance(value, list) and depth < MAX_JSON_LD_DEPTH:
            stack.extend((child, depth + 1) for child in reversed(value[:MAX_JSON_LD_NODES]))

    return objects


def _safe_profile_url(value: object, page_url: str) -> str | None:
    if not isinstance(value, str):
        if isinstance(value, dict):
            value = value.get("@id")
        if not isinstance(value, str):
            return None

    candidate = value.strip()
    if not candidate or len(candidate) > MAX_PROFILE_URL_LENGTH:
        return None
    if "\\" in candidate or any(ord(character) < 0x20 for character in candidate):
        return None

    resolved = urljoin(page_url, candidate)
    if len(resolved) > MAX_PROFILE_URL_LENGTH:
        return None

    try:
        parsed = urlsplit(resolved)
        if (
            parsed.scheme.lower() not in {"http", "https"}
            or not parsed.hostname
            or parsed.username is not None
            or parsed.password is not None
        ):
            return None
    except ValueError:
        return None

    # This URL is stored as source metadata only. It is never fetched or rendered as remote markup.
    return urlunsplit((parsed.scheme.lower(), parsed.netloc, parsed.path, parsed.query, ""))


def _url_key(value: object, page_url: str) -> tuple[str, str, str] | None:
    url = _safe_profile_url(value, page_url)
    if not url:
        return None
    parsed = urlsplit(url)
    return (parsed.scheme.lower(), parsed.netloc.lower(), parsed.path.rstrip("/") or "/")


def _author_values(value: object) -> list[object]:
    if isinstance(value, list):
        return value[:MAX_AUTHOR_PROFILES]
    return [value] if value is not None else []


def _resolve_author_object(
    value: object,
    page_url: str,
    id_index: dict[str, dict[str, object]],
) -> dict[str, object] | None:
    if not isinstance(value, dict):
        return None

    author = dict(value)
    reference = author.get("@id")
    if not author.get("name") and isinstance(reference, str):
        resolved_reference = urljoin(page_url, reference)
        target = id_index.get(resolved_reference) or id_index.get(reference)
        if target:
            author = {**target, **author}

    return author


def _article_nodes(objects: list[dict[str, object]], page_url: str) -> list[dict[str, object]]:
    articles = [
        item
        for item in objects
        if _type_names(item.get("@type")) & _ARTICLE_TYPES
        or any(name.endswith("article") for name in _type_names(item.get("@type")))
    ]
    if len(articles) <= 1:
        return articles

    page_key = _url_key(page_url, page_url)
    matching: list[dict[str, object]] = []
    for article in articles:
        candidates = [article.get("url"), article.get("mainEntityOfPage")]
        if any(_url_key(candidate, page_url) == page_key for candidate in candidates):
            matching.append(article)
    return matching


def extract_article_author_profiles(html: str, page_url: str) -> list[dict[str, object]]:
    """Extract bounded Schema.org Article.author Person/Organization claims from JSON-LD.

    Only author objects attached to a page-matching Article-like object are considered. A
    profile URL is retained only for HTTP(S) URLs without embedded credentials. No profile URL,
    avatar, sameAs link, or other external resource is requested.
    """
    collector = _JsonLdScriptCollector()
    collector.feed(html)
    collector.close()

    profiles: list[dict[str, object]] = []
    seen_profiles: set[tuple[str, str]] = set()

    for script in collector.scripts:
        try:
            document: object = json.loads(script)
        except (json.JSONDecodeError, RecursionError, TypeError):
            continue

        objects = _collect_objects(document)
        id_index: dict[str, dict[str, object]] = {}
        for item in objects:
            identifier = item.get("@id")
            if isinstance(identifier, str):
                id_index[urljoin(page_url, identifier)] = item
                id_index[identifier] = item

        for article in _article_nodes(objects, page_url):
            for author_value in _author_values(article.get("author")):
                author = _resolve_author_object(author_value, page_url, id_index)
                if author is None:
                    continue

                name_value = author.get("name")
                if not isinstance(name_value, str):
                    continue
                name = " ".join(name_value.split())
                if not name or len(name) > 255:
                    continue

                author_types = _type_names(author.get("@type"))
                if "person" in author_types:
                    account_type = "person"
                elif "organization" in author_types:
                    account_type = "organization"
                else:
                    account_type = None

                profile_url = _safe_profile_url(author.get("url"), page_url)
                description_value = author.get("description")
                description = None
                if isinstance(description_value, str):
                    normalized_description = " ".join(description_value.split())
                    description = normalized_description[:5000] or None

                dedupe_key = (name.casefold(), profile_url or "")
                if dedupe_key in seen_profiles:
                    continue
                seen_profiles.add(dedupe_key)
                profiles.append(
                    {
                        "name": name,
                        "profileUrl": profile_url,
                        "accountType": account_type,
                        "description": description,
                    }
                )
                if len(profiles) >= MAX_AUTHOR_PROFILES:
                    return profiles

    return profiles
