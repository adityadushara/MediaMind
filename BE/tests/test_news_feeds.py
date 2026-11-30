from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path
from xml.sax.saxutils import escape

import pytest

from app.services import news_feeds as feeds


NASA = feeds.SOURCES[0]
NSF = feeds.SOURCES[1]


def _serve(monkeypatch, content: bytes, source: feeds.FeedSource = NASA) -> None:
    def fetch(url: str, *, allowed_https_hosts: frozenset[str]) -> bytes:
        assert url == source.feed_url
        assert allowed_https_hosts == source.feed_hosts
        return content

    monkeypatch.setattr(feeds, "fetch_public_xml_feed", fetch)


def test_extracts_only_canonical_attributed_release_metadata(monkeypatch):
    assert (NASA.key, NASA.name, NASA.topic, NASA.region) == (
        "nasa-news-releases", "NASA News Releases", "Space", "Global"
    )
    _serve(monkeypatch, Path(__file__).with_name("fixtures").joinpath("nasa_news_releases.rss").read_bytes())
    assert feeds.fetch_feed(NASA) == [
        feeds.FeedEntry(
            "NASA tests & validates a spacecraft",
            "https://www.nasa.gov/news-release/example-flight/",
            datetime(2026, 11, 18, 15, 30, tzinfo=UTC),
        ),
        feeds.FeedEntry("NASA’s example briefing", "https://www.nasa.gov/news-release/example-briefing/", None),
    ]


def test_nsf_extracts_canonical_news_links_and_excludes_podcasts(monkeypatch):
    assert (NSF.key, NSF.name, NSF.topic, NSF.region) == (
        "nsf-news", "U.S. National Science Foundation", "Science", "United States"
    )
    assert NSF.feed_url == "https://www.nsf.gov/rss/rss_www_news.xml"
    assert NSF.feed_hosts == NSF.article_hosts == {"www.nsf.gov"}
    _serve(monkeypatch, Path(__file__).with_name("fixtures").joinpath("nsf_news.rss").read_bytes(), NSF)
    assert feeds.fetch_feed(NSF) == [
        feeds.FeedEntry(
            "NSF announces an example research program",
            "https://www.nsf.gov/news/example-program",
            datetime(2026, 10, 8, 13, 45, 3, tzinfo=UTC),
        )
    ]


@pytest.mark.parametrize("url", [
    "http://www.nasa.gov/news-release/example/",
    "https://nasa.gov/news-release/example/",
    "https://science.nasa.gov/news-release/example/",
    "https://www.nasa.gov.external.example/news-release/example/",
    "https://www.nasa.gov@external.example/news-release/example/",
    "https://user@www.nasa.gov/news-release/example/",
    "https://www.nasa.gov:443/news-release/example/",
    "https://www.nasa.gov/news-release/%2fexample/",
    "https://www.nasa.gov/news-release/feed/",
    "https://www.nasa.gov/../news-release/example/",
    "https://www.nasa.gov/news-release/exa\nmple/",
    "//www.nasa.gov/news-release/example/",
])
def test_skips_invalid_article_urls(monkeypatch, url):
    _serve(monkeypatch, (
        '<rss version="2.0"><channel><item><title>Example release</title>'
        f"<link>{escape(url)}</link></item></channel></rss>"
    ).encode())
    assert feeds.fetch_feed(NASA) == []


@pytest.mark.parametrize("content", [
    b'<!DOCTYPE rss><rss version="2.0"><channel/></rss>',
    b'<!DOCTYPE rss SYSTEM "file:///etc/passwd"><rss version="2.0"><channel/></rss>',
    b'<!DOCTYPE rss [<!ENTITY injected "text">]><rss version="2.0"><channel/></rss>',
    '<!DOCTYPE rss [<!ENTITY injected "text">]><rss version="2.0"><channel/></rss>'.encode("utf-16"),
])
def test_rejects_all_dtds_even_without_entity_references(monkeypatch, content):
    _serve(monkeypatch, content)
    with pytest.raises(feeds.FeedError, match="must not contain DTDs"):
        feeds.fetch_feed(NASA)


@pytest.mark.parametrize("content", [
    b"<rss>",
    b'<?xml version="1.0" encoding="unknown"?><rss/>',
    b'<rss version="2.0"><channel>&undeclared;</channel></rss>',
    b'<rss version="2.0"/>',
    b'<feed xmlns="http://www.w3.org/2005/Atom"/>',
])
def test_rejects_malformed_or_unsupported_feeds(monkeypatch, content):
    _serve(monkeypatch, content)
    with pytest.raises(feeds.FeedError):
        feeds.fetch_feed(NASA)


def test_limits_entries_and_titles(monkeypatch):
    items = "".join(
        f"<item><title>{'A' * 400}</title><link>https://www.nasa.gov/news-release/example-{i}/</link></item>"
        for i in range(feeds.MAX_ENTRIES + 1)
    )
    _serve(monkeypatch, f'<rss version="2.0"><channel>{items}</channel></rss>'.encode())
    entries = feeds.fetch_feed(NASA)
    assert len(entries) == feeds.MAX_ENTRIES
    assert all(len(entry.title) == feeds.MAX_TITLE_LENGTH for entry in entries)
    assert entries[-1].url.endswith(f"example-{feeds.MAX_ENTRIES - 1}/")


def test_returns_safe_error_on_network_failure(monkeypatch):
    def unavailable(*args, **kwargs):
        raise feeds.PublicCaptureError(504, "internal detail")

    monkeypatch.setattr(feeds, "fetch_public_xml_feed", unavailable)
    with pytest.raises(feeds.FeedError, match="^The news feed could not be retrieved\\.$"):
        feeds.fetch_feed(NASA)


def test_unknown_config_is_rejected_before_network(monkeypatch):
    def unexpected(*args, **kwargs):
        pytest.fail("Unvetted feeds must not access the network.")

    monkeypatch.setattr(feeds, "fetch_public_xml_feed", unexpected)
    with pytest.raises(feeds.FeedError, match="Unknown news feed"):
        feeds.fetch_feed(replace(NASA, feed_url="https://external.example/feed"))
