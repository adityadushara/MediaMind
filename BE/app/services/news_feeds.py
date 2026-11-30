import re
from dataclasses import dataclass
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from html import unescape
from urllib.parse import urlsplit, urlunsplit
from xml.etree import ElementTree

from app.services.public_url_capture import PublicCaptureError, fetch_public_xml_feed


MAX_ENTRIES = 50
MAX_TITLE_LENGTH = 240
MAX_ARTICLE_URL_LENGTH = 2048


class FeedError(Exception):
    pass


@dataclass(frozen=True)
class FeedSource:
    key: str
    name: str
    topic: str
    region: str
    feed_url: str
    feed_hosts: frozenset[str]
    article_hosts: frozenset[str]
    article_path: re.Pattern[str]
    article_trailing_slash: bool


@dataclass(frozen=True)
class FeedEntry:
    title: str
    url: str
    published_at: datetime | None


SOURCES = (
    FeedSource(
        key="nasa-news-releases",
        name="NASA News Releases",
        topic="Space",
        region="Global",
        feed_url="https://www.nasa.gov/news-release/feed/",
        feed_hosts=frozenset({"www.nasa.gov"}),
        article_hosts=frozenset({"www.nasa.gov"}),
        article_path=re.compile(r"/news-release/(?!feed/?$)[a-z0-9-]+/?"),
        article_trailing_slash=True,
    ),
    FeedSource(
        key="nsf-news",
        name="U.S. National Science Foundation",
        topic="Science",
        region="United States",
        feed_url="https://www.nsf.gov/rss/rss_www_news.xml",
        feed_hosts=frozenset({"www.nsf.gov"}),
        article_hosts=frozenset({"www.nsf.gov"}),
        article_path=re.compile(r"/news/(?!podcast-)[a-z0-9-]+/?"),
        article_trailing_slash=False,
    ),
)


class _FeedTreeBuilder(ElementTree.TreeBuilder):
    def doctype(self, name: str, pubid: str | None, system: str | None) -> None:
        raise FeedError("Feed XML must not contain DTDs or entity declarations.")


def _field(item: ElementTree.Element, name: str) -> str:
    element = item.find(name)
    return (element.text or "").strip() if element is not None and not len(element) else ""


def _article_url(source: FeedSource, value: str) -> str | None:
    if len(value) > MAX_ARTICLE_URL_LENGTH or any(
        char.isspace() or not char.isprintable() or char == "\\" for char in value
    ):
        return None
    try:
        parts = urlsplit(value)
    except ValueError:
        return None
    hostname = parts.netloc.lower()
    if (
        parts.scheme != "https"
        or hostname not in source.article_hosts
        or not source.article_path.fullmatch(parts.path)
    ):
        return None
    path = parts.path.rstrip("/") + ("/" if source.article_trailing_slash else "")
    return urlunsplit(("https", hostname, path, "", ""))


def _published_at(value: str) -> datetime | None:
    if not value or len(value) > 100:
        return None
    try:
        parsed = parsedate_to_datetime(value)
        return parsed.astimezone(UTC) if parsed.tzinfo is not None else None
    except (ValueError, OverflowError):
        return None


def _parse_feed(source: FeedSource, content: bytes) -> list[FeedEntry]:
    try:
        root = ElementTree.fromstring(content, parser=ElementTree.XMLParser(target=_FeedTreeBuilder()))
    except (ElementTree.ParseError, LookupError, ValueError):
        raise FeedError("The feed contains invalid XML.") from None
    channel = root.find("channel") if root.tag == "rss" and root.get("version") == "2.0" else None
    if channel is None:
        raise FeedError("The feed is not RSS 2.0.")

    entries: list[FeedEntry] = []
    seen: set[str] = set()
    for item in channel.iterfind("item"):
        text = unescape(_field(item, "title"))
        if "<" in text or ">" in text:
            continue
        title = " ".join("".join(char if char.isprintable() else " " for char in text).split())
        url = _article_url(source, _field(item, "link"))
        if not title or url is None or url in seen:
            continue
        entries.append(FeedEntry(title[:MAX_TITLE_LENGTH].rstrip(), url, _published_at(_field(item, "pubDate"))))
        seen.add(url)
        if len(entries) == MAX_ENTRIES:
            break
    return entries


def fetch_feed(source: FeedSource) -> list[FeedEntry]:
    if source not in SOURCES:
        raise FeedError("Unknown news feed.")
    try:
        content = fetch_public_xml_feed(source.feed_url, allowed_https_hosts=source.feed_hosts)
    except PublicCaptureError:
        raise FeedError("The news feed could not be retrieved.") from None
    return _parse_feed(source, content)
