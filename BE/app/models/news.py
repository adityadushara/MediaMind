from sqlalchemy import Boolean, Column, DateTime, Index, JSON, String, Text, UniqueConstraint, false

from app.db.session import Base
from app.models.entities import generate_uuid, uuid_string


class NewsArticle(Base):
    __tablename__ = "news_articles"
    __table_args__ = (
        UniqueConstraint("user_id", "url", name="uq_news_articles_owner_url"),
        Index("idx_news_articles_owner_dates", "user_id", "published_at", "id"),
    )

    id = Column(uuid_string, primary_key=True, default=generate_uuid)
    user_id = Column(uuid_string, nullable=False)
    source_key = Column(String(64), nullable=False)
    source = Column(String(100), nullable=False)
    title = Column(String(300), nullable=False)
    url = Column(Text, nullable=False)
    topic = Column(String(64), nullable=False)
    region = Column(String(64), nullable=False)
    published_at = Column(DateTime(timezone=True))
    seen_at = Column(DateTime(timezone=True), nullable=False)
    saved = Column(Boolean, nullable=False, server_default=false())


class NewsFeedStatus(Base):
    __tablename__ = "news_feed_status"

    user_id = Column(uuid_string, primary_key=True)
    source_key = Column(String(64), primary_key=True)
    attempted_at = Column(DateTime(timezone=True), nullable=False)
    checked_at = Column(DateTime(timezone=True))
    latest_published_at = Column(DateTime(timezone=True))
    failed = Column(Boolean, nullable=False, server_default=false())


class NewsBriefing(Base):
    __tablename__ = "news_briefings"
    __table_args__ = (Index("idx_news_briefings_owner_created", "user_id", "created_at", "id"),)

    id = Column(uuid_string, primary_key=True, default=generate_uuid)
    user_id = Column(uuid_string, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False)
    q = Column(String(160))
    topic = Column(String(64))
    region = Column(String(64))
    articles = Column(JSON, nullable=False)
