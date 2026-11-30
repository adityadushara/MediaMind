from datetime import datetime, timezone
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.core.security import AuthenticatedUser, get_current_user
from app.db.session import get_db
from app.models.news import NewsArticle, NewsBriefing, NewsFeedStatus
from app.schemas.automations import NotificationDeleteResult
from app.schemas.news import (
    FilterText, NewsArticleResult, NewsArticlesResult, NewsBriefingDetail, NewsBriefingInfo,
    NewsBriefingsResult, NewsFilters, NewsRefreshResult, NewsSaved, SearchText,
)
from app.services.news import PAGE_SIZE, article_order, article_query, refresh_news, source_status


def prevent_news_caching(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


router = APIRouter(prefix="/news", tags=["News"], dependencies=[Depends(prevent_news_caching)])
User = Annotated[AuthenticatedUser, Depends(get_current_user)]
Database = Annotated[Session, Depends(get_db)]
Page = Annotated[int, Query(ge=1, le=10000)]


@router.get("/articles", response_model=NewsArticlesResult)
def list_articles(
    user: User, db: Database, q: SearchText | None = None, topic: FilterText | None = None,
    region: FilterText | None = None, saved_only: bool = False, page: Page = 1,
):
    query = article_query(user.id, NewsFilters(q=q, topic=topic, region=region), saved_only=saved_only)
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    articles = db.scalars(query.order_by(*article_order()).offset((page - 1) * PAGE_SIZE).limit(PAGE_SIZE))
    return {"items": list(articles), "total": total, "page": page, "sources": source_status(db, user.id)}


@router.post("/refresh", response_model=NewsRefreshResult)
def refresh(user: User, db: Database):
    return {"sources": refresh_news(db, user.id)}


@router.put("/articles/{article_id}/saved", response_model=NewsArticleResult)
def set_saved(article_id: UUID, request: NewsSaved, user: User, db: Database):
    article = db.scalars(
        update(NewsArticle)
        .where(NewsArticle.user_id == user.id, NewsArticle.id == str(article_id))
        .values(saved=request.saved)
        .returning(NewsArticle)
    ).one_or_none()
    if article is None:
        raise HTTPException(404, "Article not found.")
    result = NewsArticleResult.model_validate(article)
    db.commit()
    return result


@router.get("/briefings", response_model=NewsBriefingsResult)
def list_briefings(user: User, db: Database, page: Page = 1):
    owner = NewsBriefing.user_id == user.id
    total = db.scalar(select(func.count()).select_from(NewsBriefing).where(owner))
    briefings = db.execute(
        select(NewsBriefing.id, NewsBriefing.created_at, NewsBriefing.q, NewsBriefing.topic, NewsBriefing.region)
        .where(owner)
        .order_by(NewsBriefing.created_at.desc(), NewsBriefing.id.desc())
        .offset((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
    ).mappings()
    return {"items": [NewsBriefingInfo.model_validate(row) for row in briefings], "total": total, "page": page}


@router.post("/briefings", response_model=NewsBriefingDetail, status_code=201)
def create_briefing(request: NewsFilters, user: User, db: Database):
    articles = db.scalars(article_query(user.id, request).order_by(*article_order()).limit(5)).all()
    if not articles:
        raise HTTPException(422, "No articles match these filters. Refresh feeds or change the filters.")
    briefing = NewsBriefing(
        user_id=user.id, created_at=datetime.now(timezone.utc), **request.model_dump(),
        articles=[NewsArticleResult.model_validate(row).model_dump(mode="json") for row in articles],
    )
    db.add(briefing)
    db.flush()
    result = NewsBriefingDetail.model_validate(briefing)
    db.commit()
    return result


@router.get("/briefings/{briefing_id}", response_model=NewsBriefingDetail)
def get_briefing(briefing_id: UUID, user: User, db: Database):
    briefing = db.scalar(select(NewsBriefing).where(
        NewsBriefing.user_id == user.id, NewsBriefing.id == str(briefing_id),
    ))
    if briefing is None:
        raise HTTPException(404, "Briefing not found.")
    return briefing


@router.delete("/briefings", response_model=NotificationDeleteResult)
def delete_briefings(user: User, db: Database):
    deleted = db.query(NewsBriefing).filter(NewsBriefing.user_id == user.id).delete()
    db.commit()
    return {"deleted": deleted}


@router.delete("/articles", response_model=NotificationDeleteResult)
def delete_articles(user: User, db: Database, include_saved: bool = False):
    filters = [NewsArticle.user_id == user.id]
    if not include_saved:
        filters.append(NewsArticle.saved.is_(False))
    deleted = db.query(NewsArticle).filter(*filters).delete()
    if include_saved:
        db.query(NewsFeedStatus).filter(NewsFeedStatus.user_id == user.id).delete()
    db.commit()
    return {"deleted": deleted}
