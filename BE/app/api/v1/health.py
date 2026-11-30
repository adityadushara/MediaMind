import logging
from fastapi import APIRouter, Depends, Response
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.db.session import get_db
from app.schemas.common import HealthResponse
from app.core.config import settings
from app.adapters.storage import get_storage_adapter

router = APIRouter(tags=["Health"])
logger = logging.getLogger(__name__)


@router.get("/health", response_model=HealthResponse)
def get_health(db: Session = Depends(get_db), response: Response = None):
    db_status = "connected"
    try:
        db.execute(text("SELECT 1"))
    except Exception as exc:
        logger.error("Database health check failed (%s)", type(exc).__name__)
        db_status = "unavailable"

    storage_status = "connected"
    try:
        adapter = get_storage_adapter()
        storage_status = f"ready ({adapter.__class__.__name__})"
    except Exception as exc:
        logger.error("Storage health check failed (%s)", type(exc).__name__)
        storage_status = "unavailable"

    overall_status = "healthy" if db_status == "connected" else "degraded"
    # Container probes (compose, railway) rely on the status code: a database
    # outage must stop this pod from receiving traffic.
    if overall_status != "healthy" and response is not None:
        response.status_code = 503

    return HealthResponse(
        status=overall_status,
        version=settings.APP_VERSION,
        environment=settings.ENVIRONMENT,
        database=db_status,
        storage=storage_status
    )
