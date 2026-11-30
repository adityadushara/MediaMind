import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware

try:
    import pillow_heif
    pillow_heif.register_heif_opener()
except Exception:
    pass

from sqlalchemy import text
from app.core.config import settings
from app.db.session import engine, Base
from app.db.sqlite_schema import upgrade_sqlite_library
import app.models.entities  # Ensure all SQLAlchemy models are registered
from app.api.v1.health import router as health_router
from app.api.v1.auth import router as auth_router
from app.api.v1.assets import router as assets_router
from app.api.v1.capture import router as capture_router
from app.api.v1.jobs import router as jobs_router
from app.api.v1.library import router as library_router
from app.api.v1.reviews import router as reviews_router
from app.api.v1.rag import router as rag_router
from app.api.v1.intelligence import router as intelligence_router
from app.api.v1.news import router as news_router
from app.api.v1.notifications import router as notifications_router
from app.api.v1.automations import router as automations_router
from app.api.v1.settings import router as settings_router

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s"
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info(f"Starting {settings.APP_NAME} v{settings.APP_VERSION} [{settings.ENVIRONMENT}]")
    # For local development or testing with SQLite, create tables if they do not exist
    if settings.DATABASE_URL.startswith("sqlite"):
        logger.info("Initializing local SQLite database tables...")
        Base.metadata.create_all(bind=engine)
        upgrade_sqlite_library(engine)
        try:
            with engine.connect() as conn:
                for table_name, table in Base.metadata.tables.items():
                    try:
                        res = conn.execute(text(f"PRAGMA table_info('{table_name}');")).fetchall()
                        existing_cols = {row[1] for row in res}
                    except Exception:
                        continue
                    for col in table.columns:
                        if col.name not in existing_cols:
                            try:
                                col_type = col.type.compile(engine.dialect)
                                logger.info(f"Aligning SQLite schema: ADD COLUMN {table_name}.{col.name} {col_type}")
                                conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col.name} {col_type}"))
                                conn.commit()
                            except Exception as alter_err:
                                logger.debug(f"Column alignment skip for {table_name}.{col.name}: {alter_err}")
        except Exception as e:
            logger.debug(f"SQLite schema alignment: {e}")
    yield
    logger.info("Shutting down MediaMind backend.")


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="Backend API for MediaMind personal media library",
    lifespan=lifespan,
    docs_url="/docs" if settings.ENVIRONMENT == "development" else None,
    redoc_url="/redoc" if settings.ENVIRONMENT == "development" else None,
    openapi_url="/openapi.json" if settings.ENVIRONMENT == "development" else None,
)

# CORS Middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.BACKEND_CORS_ORIGINS,
    allow_origin_regex=(
        r"^https?://(localhost|127\.0\.0\.1)(:[0-9]+)?$"
        if settings.ENVIRONMENT == "development" else None
    ),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(HTTPException)
async def custom_http_exception_handler(request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error": {
                "code": f"HTTP_{exc.status_code}",
                "message": exc.detail,
                "details": {}
            },
            "detail": exc.detail
        }
    )


@app.exception_handler(Exception)
async def global_exception_handler(request, exc: Exception):
    route = getattr(request.scope.get("route"), "path", "<unknown>")
    logger.error("Unhandled %s on %s %s", type(exc).__name__, request.method, route)
    return JSONResponse(
        status_code=500,
        content={
            "error": {
                "code": "INTERNAL_SERVER_ERROR",
                "message": "An unexpected server error occurred",
                "details": {}
            },
            "detail": "An unexpected server error occurred"
        }
    )

if settings.ENVIRONMENT != "development" and all(
    origin.startswith(("http://localhost", "http://127.0.0.1")) for origin in settings.BACKEND_CORS_ORIGINS
):
    logger.error(
        "BACKEND_CORS_ORIGINS only lists loopback origins; browser requests from the deployed frontend "
        "will be rejected. Configure the frontend origin."
    )

# Mount Routers
app.include_router(health_router)
app.include_router(auth_router, prefix="/api/v1")
app.include_router(assets_router, prefix="/api/v1")
app.include_router(capture_router, prefix="/api/v1")
app.include_router(jobs_router, prefix="/api/v1")
app.include_router(library_router, prefix="/api/v1")
app.include_router(reviews_router, prefix="/api/v1")
app.include_router(rag_router, prefix="/api/v1")
app.include_router(intelligence_router, prefix="/api/v1")
app.include_router(news_router, prefix="/api/v1")
app.include_router(automations_router, prefix="/api/v1")
app.include_router(notifications_router, prefix="/api/v1")
app.include_router(settings_router, prefix="/api/v1")


@app.get("/")
def root():
    return {
        "name": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "docs_url": "/docs" if settings.ENVIRONMENT == "development" else None
    }
