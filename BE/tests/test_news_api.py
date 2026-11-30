from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

from sqlalchemy import delete, update

from app.models.news import NewsArticle, NewsFeedStatus
from app.services import news


HOME = "/api/v1/news"
SOURCE = SimpleNamespace(key="fixture", name="Fixture Press", topic="Space", region="Global")


def identity() -> dict[str, str]:
    return {"X-Dev-User-Id": str(uuid4())}


def article(index: int = 0, age: int = 0, title: str | None = None) -> SimpleNamespace:
    return SimpleNamespace(
        title=title or f"Mission update {index}", url=f"https://example.com/news/{index}",
        published_at=datetime.now(timezone.utc) - timedelta(days=age, seconds=index),
    )


def test_refresh_dedupe_cooldown_and_preserved_saves(client, db_session, monkeypatch):
    monkeypatch.setattr(news, "SOURCES", (SOURCE,))
    headers = identity()
    calls = []

    def fetch(source):
        calls.append(source.key)
        return [article(), article(1), article()]

    monkeypatch.setattr(news, "fetch_feed", fetch)
    initial = client.get(f"{HOME}/articles", headers=headers)
    assert initial.headers["cache-control"] == "private, no-store"
    assert initial.json()["sources"] == [{
        "source": SOURCE.name, "topic": SOURCE.topic, "region": SOURCE.region,
        "state": "not_fetched", "checked_at": None,
    }]
    response = client.post(f"{HOME}/refresh", headers=headers)
    assert response.status_code == 200
    assert response.json()["sources"][0]["state"] == "fresh"
    assert client.post(f"{HOME}/refresh", headers=headers).status_code == 429
    initial = client.get(f"{HOME}/articles", headers=headers).json()
    assert calls == [SOURCE.key] and initial["total"] == 2
    row = initial["items"][0]
    assert row["source"] == SOURCE.name and row["published_at"].endswith("Z")
    path = f"{HOME}/articles/{row['id']}/saved"
    assert client.put(path, headers=headers, json={"saved": "true"}).status_code == 422
    for _ in range(2):
        assert client.put(path, headers=headers, json={"saved": True}).json()["saved"]
    db_session.execute(update(NewsFeedStatus).where(NewsFeedStatus.user_id == headers["X-Dev-User-Id"]).values(
        attempted_at=datetime.now(timezone.utc) - timedelta(hours=1),
    ))
    assert client.post(f"{HOME}/refresh", headers=headers).status_code == 200
    saved = client.get(f"{HOME}/articles?saved_only=true", headers=headers).json()
    assert saved["total"] == 1 and saved["items"][0]["id"] == row["id"]
    assert not client.put(path, headers=headers, json={"saved": False}).json()["saved"]


def test_empty_stale_and_failed_feeds_are_distinct_and_keep_cache(client, db_session, monkeypatch):
    other_source = SimpleNamespace(key="other", name="Second Press", topic="Science", region="United States")
    empty_source = SimpleNamespace(key="empty", name="Empty Press", topic="Space", region="Global")
    monkeypatch.setattr(news, "SOURCES", (SOURCE, other_source, empty_source))
    headers = identity()

    def fetch(source):
        if source == SOURCE:
            return [article(age=40)]
        if source == other_source:
            raise news.FeedError("do not expose provider data")
        return []

    monkeypatch.setattr(news, "fetch_feed", fetch)
    refresh = client.post(f"{HOME}/refresh", headers=headers)
    assert refresh.status_code == 200
    assert [row["state"] for row in refresh.json()["sources"]] == ["stale", "failed", "stale"]
    assert "provider data" not in refresh.text
    assert client.get(f"{HOME}/articles", headers=headers).json()["total"] == 1
    db_session.execute(update(NewsFeedStatus).where(NewsFeedStatus.user_id == headers["X-Dev-User-Id"]).values(
        attempted_at=datetime.now(timezone.utc) - timedelta(hours=1),
    ))

    def outage(_):
        raise news.FeedError("outage")

    monkeypatch.setattr(news, "fetch_feed", outage)
    assert client.post(f"{HOME}/refresh", headers=headers).json()["sources"][0]["state"] == "failed"
    assert client.get(f"{HOME}/articles", headers=headers).json()["total"] == 1


def test_search_filters_pagination_and_owner_scoped_historical_briefing(client, db_session, monkeypatch):
    monkeypatch.setattr(news, "SOURCES", (SOURCE,))
    monkeypatch.setattr(news, "fetch_feed", lambda _: [
        article(i, title="100% mission ready" if i == 0 else None) for i in range(24)
    ])
    owner, foreign = identity(), identity()
    assert client.post(f"{HOME}/refresh", headers=owner).status_code == 200
    query = {"q": "100%", "topic": "Space", "region": "Global"}
    matched = client.get(f"{HOME}/articles", headers=owner, params=query).json()
    assert matched["total"] == 1
    record = matched["items"][0]
    assert record["title"] == "100% mission ready"
    assert client.get(f"{HOME}/articles", headers=owner, params={**query, "region": "United States"}).json()["total"] == 0
    first = client.get(f"{HOME}/articles", headers=owner).json()
    second = client.get(f"{HOME}/articles?page=2", headers=owner).json()
    assert first["total"] == second["total"] == 24
    assert len(first["items"]) == 20 and len(second["items"]) == 4
    assert len({row["id"] for row in first["items"] + second["items"]}) == 24
    assert client.post(f"{HOME}/briefings", headers=owner, json={"q": "unknown"}).status_code == 422
    assert len(client.post(f"{HOME}/briefings", headers=owner, json={}).json()["articles"]) == 5
    created = client.post(f"{HOME}/briefings", headers=owner, json=query)
    assert created.status_code == 201
    briefing = created.json()
    assert [item["id"] for item in briefing["articles"]] == [record["id"]]
    detail_path = f"{HOME}/briefings/{briefing['id']}"
    saved_path = f"{HOME}/articles/{record['id']}/saved"
    assert client.get(detail_path, headers=foreign).status_code == 404
    assert client.get(f"{HOME}/briefings", headers=foreign).json()["total"] == 0
    assert client.get(f"{HOME}/articles", headers=foreign).json()["total"] == 0
    assert client.put(saved_path, headers=foreign, json={"saved": True}).status_code == 404
    db_session.execute(delete(NewsArticle).where(NewsArticle.user_id == owner["X-Dev-User-Id"]))
    assert client.get(detail_path, headers=owner).json() == briefing
    assert client.get(f"{HOME}/briefings", headers=owner).json()["items"][0]["id"] == briefing["id"]


def test_invalid_filters_are_client_errors(client):
    for params in ({"q": "x" * 161}, {"topic": "x" * 65}, {"region": "x" * 65}, {"page": 0}):
        assert client.get(f"{HOME}/articles", headers=identity(), params=params).status_code == 422


def test_successful_refresh_prunes_only_expired_unsaved_metadata(client, db_session, monkeypatch):
    monkeypatch.setattr(news, "SOURCES", (SOURCE,))
    monkeypatch.setattr(news, "fetch_feed", lambda _: [article(), article(1)])
    headers = identity()
    assert client.post(f"{HOME}/refresh", headers=headers).status_code == 200
    rows = client.get(f"{HOME}/articles", headers=headers).json()["items"]
    assert client.put(f"{HOME}/articles/{rows[0]['id']}/saved", headers=headers, json={"saved": True}).status_code == 200
    snapshot = client.post(f"{HOME}/briefings", headers=headers, json={}).json()
    now = datetime.now(timezone.utc)
    db_session.execute(update(NewsFeedStatus).where(NewsFeedStatus.user_id == headers["X-Dev-User-Id"]).values(
        attempted_at=now - timedelta(hours=1),
    ))
    db_session.execute(update(NewsArticle).where(NewsArticle.user_id == headers["X-Dev-User-Id"]).values(
        seen_at=now - timedelta(days=91),
    ))
    monkeypatch.setattr(news, "fetch_feed", lambda _: [])
    assert client.post(f"{HOME}/refresh", headers=headers).status_code == 200
    remaining = client.get(f"{HOME}/articles", headers=headers).json()["items"]
    assert [row["id"] for row in remaining] == [rows[0]["id"]]
    assert client.get(f"{HOME}/briefings/{snapshot['id']}", headers=headers).json() == snapshot
