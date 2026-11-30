from datetime import datetime, timedelta, timezone
from threading import BoundedSemaphore

from fastapi import HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.models.news import NewsArticle, NewsFeedStatus
from app.schemas.news import NewsFilters, NewsSourceStatus
from app.services.news_feeds import SOURCES, FeedError, fetch_feed


PAGE_SIZE = 20
REFRESH_INTERVAL = timedelta(minutes=15)
STALE_AGE = timedelta(days=14)
ARTICLE_RETENTION = timedelta(days=90)
REFRESH_SLOTS = BoundedSemaphore(2)


def utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def source_status(db: Session, user_id: str) -> list[NewsSourceStatus]:
    states = {row.source_key: row for row in db.scalars(
        select(NewsFeedStatus).where(NewsFeedStatus.user_id == user_id)
    )}
    cutoff = datetime.now(timezone.utc) - STALE_AGE
    status = []
    for source in SOURCES:
        row = states.get(source.key)
        if row is None or row.checked_at is None:
            state = "not_fetched"
        elif row.failed:
            state = "failed"
        elif (
            row.latest_published_at is None
            or utc(row.latest_published_at) < cutoff
            or utc(row.checked_at) < cutoff
        ):
            state = "stale"
        else:
            state = "fresh"
        status.append(NewsSourceStatus(
            source=source.name, topic=source.topic, region=source.region,
            state=state, checked_at=row.checked_at if row else None,
        ))
    return status


def article_query(user_id: str, filters: NewsFilters, *, saved_only: bool = False):
    statement = select(NewsArticle).where(NewsArticle.user_id == user_id)
    if filters.q:
        statement = statement.where(func.lower(NewsArticle.title).contains(filters.q.lower(), autoescape=True))
    if filters.topic:
        statement = statement.where(NewsArticle.topic == filters.topic)
    if filters.region:
        statement = statement.where(NewsArticle.region == filters.region)
    if saved_only:
        statement = statement.where(NewsArticle.saved.is_(True))
    return statement


def article_order():
    return (NewsArticle.published_at.desc().nulls_last(), NewsArticle.id.desc())


def refresh_news(db: Session, user_id: str) -> list[NewsSourceStatus]:
    if not REFRESH_SLOTS.acquire(blocking=False):
        raise HTTPException(429, "News refresh is busy. Try again shortly.")
    try:
        return _refresh_sources(db, user_id)
    finally:
        REFRESH_SLOTS.release()


def _refresh_sources(db: Session, user_id: str) -> list[NewsSourceStatus]:
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else postgres_insert
    attempted = False
    for source in SOURCES:
        now = datetime.now(timezone.utc)
        reservation = db.execute(
            insert(NewsFeedStatus).values(user_id=user_id, source_key=source.key, attempted_at=now)
            .on_conflict_do_update(
                index_elements=[NewsFeedStatus.user_id, NewsFeedStatus.source_key],
                set_={"attempted_at": now},
                where=NewsFeedStatus.attempted_at <= now - REFRESH_INTERVAL,
            ).returning(NewsFeedStatus.source_key)
        ).scalar_one_or_none()
        db.commit()
        if reservation is None:
            continue
        attempted = True
        try:
            entries = fetch_feed(source)
        except FeedError:
            state = db.get(NewsFeedStatus, (user_id, source.key))
            state.failed = True
        else:
            state = db.get(NewsFeedStatus, (user_id, source.key))
            state.failed = False
            checked_at = datetime.now(timezone.utc)
            state.latest_published_at = max(
                (entry.published_at for entry in entries if entry.published_at and entry.published_at <= checked_at),
                default=None,
            )
            for entry in entries:
                article = insert(NewsArticle).values(
                    user_id=user_id, source_key=source.key, source=source.name, title=entry.title,
                    url=entry.url, topic=source.topic, region=source.region,
                    published_at=entry.published_at, seen_at=checked_at,
                )
                db.execute(article.on_conflict_do_update(
                    index_elements=[NewsArticle.user_id, NewsArticle.url],
                    set_={
                        "seen_at": checked_at,
                        "title": article.excluded.title,
                        "published_at": func.coalesce(article.excluded.published_at, NewsArticle.published_at),
                    },
                    where=NewsArticle.source_key == source.key,
                ))
            db.execute(delete(NewsArticle).where(
                NewsArticle.user_id == user_id,
                NewsArticle.source_key == source.key,
                NewsArticle.saved.is_(False),
                NewsArticle.seen_at < checked_at - ARTICLE_RETENTION,
            ))
        state.checked_at = datetime.now(timezone.utc)
        db.commit()
    if not attempted:
        raise HTTPException(429, "Feeds can be refreshed once every 15 minutes.")
    return source_status(db, user_id)
