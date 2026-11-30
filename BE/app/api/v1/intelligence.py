from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.ratelimit import rate_limit
from app.core.security import AuthenticatedUser, get_current_user
from app.db.session import get_db
from app.schemas.intelligence import IntelligenceRequest, IntelligenceResponse
from app.services.intelligence import analyze_library


router = APIRouter(prefix="/intelligence", tags=["Intelligence"])


@router.post("/analyze", response_model=IntelligenceResponse)
async def analyze(
    request: IntelligenceRequest,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
    _: None = rate_limit("ai"),
) -> IntelligenceResponse:
    return await analyze_library(db, current_user.id, request)
