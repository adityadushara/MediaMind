import logging
import re

logger = logging.getLogger(__name__)

from app.adapters.storage.base import BaseStorageAdapter
from app.adapters.storage.local import LocalStorageAdapter
from app.adapters.storage.supabase import SupabaseStorageAdapter
from app.core.config import settings

PREVIEW_IMAGE_TYPES = {
    "image/png", "image/jpeg", "image/jpg", "image/webp", "image/avif",
    "image/gif", "image/bmp", "image/heic", "image/heif", "image/tiff",
}


def is_owned_media_path(path: str, owner: str, *, derivative: bool = False) -> bool:
    parts = path.split("/")
    if parts[0] in {"screenshots", settings.SUPABASE_STORAGE_BUCKET}:
        parts = parts[1:]
    prefix = [owner, "derivatives"] if derivative else [owner]
    return (
        parts[:-1] == prefix
        and all(re.fullmatch(r"[A-Za-z0-9_.-]+", part) and part not in {".", ".."} for part in parts)
    )


async def sign_owned_media(
    storage: BaseStorageAdapter, path: str, owner: str, *, derivative: bool = False
) -> str | None:
    if not is_owned_media_path(path, owner, derivative=derivative):
        return None
    try:
        return await storage.get_signed_url(path)
    except Exception as exc:
        logger.warning("Could not sign owned media (%s)", type(exc).__name__)
        return None


def get_storage_adapter() -> BaseStorageAdapter:
    # Use LocalStorageAdapter if Supabase is placeholder or in local dev fallback
    if (
        "placeholder" in settings.SUPABASE_URL
        or "your-project" in settings.SUPABASE_URL
        or not settings.SUPABASE_SERVICE_ROLE_KEY
        or "placeholder" in settings.SUPABASE_SERVICE_ROLE_KEY
        or settings.SUPABASE_SERVICE_ROLE_KEY == "placeholder-service-key"
    ):
        return LocalStorageAdapter()
    return SupabaseStorageAdapter()
