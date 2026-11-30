from typing import Annotated

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.core.security import AuthenticatedUser, get_current_user
from app.db.session import get_db
from app.models.entities import Profile
from app.schemas.automations import Preferences, SettingsResult, SettingsUpdate
from app.services.scheduler import preferences


router = APIRouter(prefix="/settings", tags=["Settings"])
User = Annotated[AuthenticatedUser, Depends(get_current_user)]
Database = Annotated[Session, Depends(get_db)]


def prevent_caching(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


router.dependencies.append(Depends(prevent_caching))


@router.get("", response_model=SettingsResult)
def read_settings(user: User, db: Database):
    return {"preferences": preferences(db, user.id)}


@router.put("", response_model=SettingsResult)
def save_settings(request: SettingsUpdate, user: User, db: Database):
    profile = db.get(Profile, user.id)
    if profile is None:
        profile = Profile(id=user.id, preferences={})
        db.add(profile)
    stored = dict(profile.preferences or {})
    stored["notifications"] = request.preferences.notifications.model_dump()
    profile.preferences = stored
    db.flush()
    db.commit()
    return {"preferences": Preferences.model_validate({"notifications": stored["notifications"]})}
