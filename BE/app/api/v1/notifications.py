from datetime import datetime, timezone
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.security import AuthenticatedUser, get_current_user
from app.db.session import get_db
from app.models.automations import Notification
from app.schemas.automations import (
    NotificationDeleteResult, NotificationReadResult, NotificationResult, NotificationsResult,
)


router = APIRouter(prefix="/notifications", tags=["Notifications"])
User = Annotated[AuthenticatedUser, Depends(get_current_user)]
Database = Annotated[Session, Depends(get_db)]
Page = Annotated[int, Query(ge=1, le=10000)]
PAGE_SIZE = 20


def prevent_caching(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


router.dependencies.append(Depends(prevent_caching))


@router.get("", response_model=NotificationsResult)
def list_notifications(user: User, db: Database, page: Page = 1, unread_only: bool = False):
    owner = Notification.user_id == user.id
    unread = db.scalar(select(func.count()).select_from(Notification).where(
        owner, Notification.read_at.is_(None),
    ))
    query = select(Notification).where(owner)
    if unread_only:
        query = query.where(Notification.read_at.is_(None))
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    notifications = db.scalars(
        query.order_by(Notification.created_at.desc(), Notification.id.desc())
        .offset((page - 1) * PAGE_SIZE).limit(PAGE_SIZE)
    ).all()
    return {"items": list(notifications), "total": total, "unread_count": unread, "page": page}


@router.post("/read-all", response_model=NotificationReadResult)
def read_all(user: User, db: Database):
    result = db.execute(
        update(Notification)
        .where(Notification.user_id == user.id, Notification.read_at.is_(None))
        .values(read_at=datetime.now(timezone.utc))
    )
    db.commit()
    return {"updated": result.rowcount}


@router.post("/{notification_id}/read", response_model=NotificationResult)
def mark_read(notification_id: UUID, user: User, db: Database):
    notification = db.scalar(select(Notification).where(
        Notification.user_id == user.id, Notification.id == str(notification_id),
    ))
    if notification is None:
        raise HTTPException(404, "Notification not found.")
    if notification.read_at is None:
        notification.read_at = datetime.now(timezone.utc)
        db.commit()
    return notification


@router.delete("", response_model=NotificationDeleteResult)
def clear_notifications(user: User, db: Database):
    deleted = db.query(Notification).filter(Notification.user_id == user.id).delete()
    db.commit()
    return {"deleted": deleted}
