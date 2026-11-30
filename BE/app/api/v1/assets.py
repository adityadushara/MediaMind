import hashlib
import io
import logging
import os
import re
from pathlib import Path
import urllib.parse
import uuid
from typing import List, Optional
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Header, Query, status
from fastapi.responses import JSONResponse, Response
from PIL import Image
from sqlalchemy.orm import Session
from sqlalchemy import desc, asc

from app.core.config import settings
from app.core.ratelimit import rate_limit
from app.core.security import get_current_user, AuthenticatedUser
from app.db.session import get_db
from app.models.entities import SourceAsset, ProcessingJob, ItemSource, LibraryItem, ImageDerivative
from app.schemas.common import (
    AssetUploadResponse,
    BatchUploadResponse,
    UploadFileError,
    SourceAssetResponse,
    SourceAssetListResponse,
    SourceAssetDetailResponse,
    ProcessingJobResponse,
    LinkedLibraryItem,
)
from app.adapters.storage import PREVIEW_IMAGE_TYPES, get_storage_adapter, is_owned_media_path, sign_owned_media
from app.adapters.storage.local import LocalStorageAdapter

try:
    import pillow_heif
    pillow_heif.register_heif_opener()
except Exception:
    pass

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/assets", tags=["Source Assets"])

ALLOWED_MIME_TYPES = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/webp": ".webp",
    "image/avif": ".avif",
}
MAX_FILE_SIZE = 15 * 1024 * 1024  # 15 MB
MAX_BATCH_FILES = 20


def process_image_file(file_bytes: bytes) -> tuple[int, int, str]:
    """Validate image magic bytes with Pillow and return width, height, and verified format."""
    try:
        img = Image.open(io.BytesIO(file_bytes))
        img.verify()
        # Re-open after verify() closes/resets the file
        img = Image.open(io.BytesIO(file_bytes))
        width, height = img.size
        format_lower = img.format.lower() if img.format else "png"
        return width, height, format_lower
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File is not a valid or readable image",
        ) from None


@router.post("/upload", response_model=BatchUploadResponse, status_code=status.HTTP_202_ACCEPTED)
async def upload_assets(
    files: List[UploadFile] = File(...),
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    force_reupload: bool = Query(False, description="Force new upload even if identical hash exists"),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    _: None = rate_limit("upload"),
) -> BatchUploadResponse | JSONResponse:
    if not files:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No files uploaded")
    if len(files) > MAX_BATCH_FILES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Upload at most {MAX_BATCH_FILES} screenshots per batch",
        )

    storage = get_storage_adapter()
    results: list[AssetUploadResponse] = []
    failures: list[tuple[int, UploadFileError]] = []
    idempotency_key = (idempotency_key or "").strip() or None

    for index, upload_file in enumerate(files):
        file_name = upload_file.filename or "screenshot"
        stored_path = None
        try:
            file_key = idempotency_key
            if idempotency_key and len(files) > 1:
                file_key = hashlib.sha256(f"{index}:{idempotency_key}".encode()).hexdigest()

            own_assets = db.query(SourceAsset).filter(SourceAsset.user_id == current_user.id)
            existing_asset = own_assets.filter(SourceAsset.idempotency_key == file_key).first() if file_key else None
            if not existing_asset:
                content = await upload_file.read(MAX_FILE_SIZE + 1)
                if len(content) > MAX_FILE_SIZE:
                    raise HTTPException(status_code=413, detail="File exceeds maximum allowed size of 15MB")
                width, height, img_format = process_image_file(content)
                mime_type = Image.MIME.get(img_format.upper(), f"image/{img_format}")
                sha256_hash = hashlib.sha256(content).hexdigest()
                if not force_reupload:
                    existing_asset = own_assets.filter(SourceAsset.sha256_hash == sha256_hash).first()

            if existing_asset:
                latest_job = db.query(ProcessingJob).filter(
                    ProcessingJob.source_asset_id == existing_asset.id,
                    ProcessingJob.user_id == current_user.id,
                ).order_by(ProcessingJob.created_at.desc()).first()
                results.append(AssetUploadResponse(
                    asset_id=existing_asset.id,
                    file_name=file_name,
                    sha256_hash=existing_asset.sha256_hash,
                    file_size_bytes=existing_asset.file_size_bytes,
                    mime_type=existing_asset.mime_type,
                    job_id=latest_job.id if latest_job else "",
                    status=latest_job.status if latest_job else "awaiting_identification",
                    is_duplicate=True,
                ))
                continue

            # Asset ID & Storage path
            asset_id = str(uuid.uuid4())
            ext = ALLOWED_MIME_TYPES.get(mime_type, f".{img_format}")
            storage_path = f"screenshots/{current_user.id}/{asset_id}{ext}"

            # Upload original file to private storage
            stored_path = await storage.upload_file(storage_path, content, mime_type)

            # Create source asset record
            asset = SourceAsset(
                id=asset_id,
                user_id=current_user.id,
                file_path=stored_path,
                file_name=upload_file.filename or f"screenshot{ext}",
                file_size_bytes=len(content),
                mime_type=mime_type,
                sha256_hash=sha256_hash,
                image_width=width,
                image_height=height,
                idempotency_key=file_key
            )
            db.add(asset)

            # Create processing job record in 'awaiting_identification' state for M2
            job_id = str(uuid.uuid4())
            job = ProcessingJob(
                id=job_id,
                user_id=current_user.id,
                source_asset_id=asset_id,
                status="awaiting_identification"
            )
            db.add(job)

            # Directly add to user's library so user never has to wait in review queue
            clean_name = Path(upload_file.filename or "screenshot").stem
            clean_title = clean_name.replace("_", " ").replace("-", " ").strip()
            display_title = clean_title.title() if clean_title and not clean_title.lower().startswith("screenshot") else "Uploaded Screenshot"

            library_item_id = str(uuid.uuid4())
            initial_item = LibraryItem(
                id=library_item_id,
                user_id=current_user.id,
                title=display_title,
                creator=None,
                content_type="other",
                subcategory=None,
                direct_url=None,
                consumption_status="want_to_consume",
                release_year=None,
                overview=None,
                cover_image_url=f"/api/v1/assets/media/{stored_path.lstrip('/')}",
                # A fresh upload has not been identified or reviewed yet; only the
                # processing worker (auto_accepted/needs_review) or the user
                # (verified/manual_entry) may promote it.
                verification_status="unverified",
            )
            db.add(initial_item)

            item_source = ItemSource(
                id=str(uuid.uuid4()),
                library_item_id=library_item_id,
                source_asset_id=asset_id,
                detection_confidence=1.0,
            )
            db.add(item_source)

            result = AssetUploadResponse(
                asset_id=asset_id,
                file_name=asset.file_name,
                sha256_hash=sha256_hash,
                file_size_bytes=len(content),
                mime_type=mime_type,
                job_id=job_id,
                status="awaiting_identification",
                library_item_id=library_item_id,
            )
            db.commit()
            results.append(result)
        except HTTPException as exc:
            failures.append((exc.status_code, UploadFileError(file_name=file_name, error=exc.detail)))
        except Exception:
            db.rollback()
            logger.exception("Screenshot upload failed")
            if stored_path:
                try:
                    if not await storage.delete_file(stored_path):
                        logger.critical("ORPHANED_STORAGE_OBJECT: Storage cleanup failed for asset %s", asset_id)
                except Exception:
                    logger.critical("ORPHANED_STORAGE_OBJECT: Storage cleanup failed for asset %s", asset_id)
            failures.append((
                500,
                UploadFileError(file_name=file_name, error="Could not save the screenshot or queue its processing job"),
            ))

    response = BatchUploadResponse(
        assets=results,
        total_count=len(results),
        errors=[failure for _, failure in failures],
    )
    if results:
        return response

    status_code = 500 if any(code == 500 for code, _ in failures) else min(code for code, _ in failures)
    detail = next(failure.error for code, failure in failures if code == status_code)
    return JSONResponse(status_code=status_code, content={**response.model_dump(), "detail": detail})


@router.get("", response_model=SourceAssetListResponse)
async def list_source_assets(
    search: Optional[str] = Query(None, description="Search by file name"),
    status: Optional[str] = Query(None, description="Filter by job status"),
    sort: str = Query("newest", pattern="^(newest|oldest)$"),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """List private source screenshots for the authenticated user."""
    query = db.query(SourceAsset).filter(SourceAsset.user_id == current_user.id)

    if search:
        query = query.filter(SourceAsset.file_name.ilike(f"%{search}%"))

    if status:
        query = query.join(ProcessingJob, SourceAsset.id == ProcessingJob.source_asset_id).filter(
            ProcessingJob.status == status
        )

    total = query.count()

    if sort == "oldest":
        query = query.order_by(asc(SourceAsset.created_at))
    else:
        query = query.order_by(desc(SourceAsset.created_at))

    assets = query.offset(offset).limit(limit).all()
    storage = get_storage_adapter()
    items: List[SourceAssetResponse] = []

    for a in assets:
        signed_url = (
            await sign_owned_media(storage, a.file_path, current_user.id)
            if a.mime_type in PREVIEW_IMAGE_TYPES else None
        )
        latest_job = db.query(ProcessingJob).filter(
            ProcessingJob.source_asset_id == a.id,
            ProcessingJob.user_id == current_user.id
        ).order_by(ProcessingJob.created_at.desc()).first()

        items.append(
            SourceAssetResponse(
                id=a.id,
                file_name=a.file_name,
                file_path=a.file_path,
                file_size_bytes=a.file_size_bytes,
                mime_type=a.mime_type,
                sha256_hash=a.sha256_hash,
                image_width=a.image_width,
                image_height=a.image_height,
                idempotency_key=a.idempotency_key,
                signed_url=signed_url,
                latest_status=latest_job.status if latest_job else None,
                created_at=a.created_at
            )
        )

    return SourceAssetListResponse(total=total, items=items)


@router.get("/{asset_id}", response_model=SourceAssetDetailResponse)
async def get_asset(
    asset_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    asset = db.query(SourceAsset).filter(
        SourceAsset.id == asset_id,
        SourceAsset.user_id == current_user.id
    ).first()
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source asset not found")

    storage = get_storage_adapter()
    signed_url = (
        await sign_owned_media(storage, asset.file_path, current_user.id)
        if asset.mime_type in PREVIEW_IMAGE_TYPES else None
    )

    latest_job = db.query(ProcessingJob).filter(
        ProcessingJob.source_asset_id == asset.id,
        ProcessingJob.user_id == current_user.id
    ).order_by(ProcessingJob.created_at.desc()).first()

    # Associated library items via ItemSource junction
    linked_items = (
        db.query(LibraryItem)
        .join(ItemSource, LibraryItem.id == ItemSource.library_item_id)
        .filter(ItemSource.source_asset_id == asset.id, LibraryItem.user_id == current_user.id)
        .all()
    )

    return SourceAssetDetailResponse(
        id=asset.id,
        file_name=asset.file_name,
        file_path=asset.file_path,
        file_size_bytes=asset.file_size_bytes,
        mime_type=asset.mime_type,
        sha256_hash=asset.sha256_hash,
        image_width=asset.image_width,
        image_height=asset.image_height,
        idempotency_key=asset.idempotency_key,
        signed_url=signed_url,
        latest_status=latest_job.status if latest_job else None,
        created_at=asset.created_at,
        latest_job=ProcessingJobResponse.model_validate(latest_job) if latest_job else None,
        library_items=[
            LinkedLibraryItem(
                id=item.id,
                title=item.title,
                creator=item.creator,
                content_type=item.content_type,
                consumption_status=item.consumption_status,
                created_at=item.created_at
            )
            for item in linked_items
        ]
    )


@router.get("/{asset_id}/url")
async def get_asset_signed_url(
    asset_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    asset = db.query(SourceAsset).filter(
        SourceAsset.id == asset_id,
        SourceAsset.user_id == current_user.id
    ).first()
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source asset not found")

    storage = get_storage_adapter()
    signed_url = (
        await sign_owned_media(storage, asset.file_path, current_user.id)
        if asset.mime_type in PREVIEW_IMAGE_TYPES else None
    )
    if signed_url is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found on storage")
    return {
        "asset_id": asset.id,
        "signed_url": signed_url,
        "expires_in_seconds": 900
    }


@router.delete("/{asset_id}", status_code=status.HTTP_200_OK)
async def delete_asset(
    asset_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Delete an owned source and its registered, owner-scoped storage objects."""
    asset = db.query(SourceAsset).filter(
        SourceAsset.id == asset_id,
        SourceAsset.user_id == current_user.id
    ).with_for_update().first()
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source asset not found")

    inline = asset.file_path.startswith("data:")
    paths: list[str] = []
    uuid_pattern = r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
    safe_owner = re.fullmatch(r"[a-zA-Z0-9_-]+", current_user.id)
    if not inline:
        original = rf"{re.escape(current_user.id)}/{uuid_pattern}\.[a-z0-9]+"
        root = rf"(?:screenshots/|{re.escape(settings.SUPABASE_STORAGE_BUCKET)}/)?"
        if not safe_owner or not re.fullmatch(root + original, asset.file_path):
            raise HTTPException(status_code=409, detail="Cannot verify the screenshot storage path")

    for derivative in asset.derivatives:
        if not safe_owner or derivative.user_id != current_user.id or not re.fullmatch(uuid_pattern, derivative.id):
            continue
        derivative_path = f"screenshots/{current_user.id}/derivatives/{derivative.id}.jpg"
        if derivative.storage_path == derivative_path:
            paths.append(derivative_path)
    if not inline:
        paths.append(asset.file_path)

    file_name = asset.file_name
    try:
        db.delete(asset)
        db.flush()
    except Exception as exc:
        db.rollback()
        logger.error("Could not prepare source deletion for asset %s (%s)", asset_id, type(exc).__name__)
        raise HTTPException(status_code=500, detail="Could not delete the source record; retry deletion") from None

    if paths:
        try:
            storage = get_storage_adapter()
            if isinstance(storage, LocalStorageAdapter) and any(not path.startswith("screenshots/") for path in paths):
                raise RuntimeError("Cannot verify that the object is stored locally")
            for path in paths:
                if not await storage.delete_file(path, missing_ok=True):
                    raise RuntimeError("Storage deletion was not confirmed")
        except Exception as exc:
            db.rollback()
            logger.warning("Could not remove storage for asset %s (%s)", asset_id, type(exc).__name__)
            raise HTTPException(status_code=502, detail="Could not remove screenshot storage; retry deletion") from None

    try:
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error("Could not commit source deletion for asset %s (%s)", asset_id, type(exc).__name__)
        raise HTTPException(status_code=500, detail="Could not delete the source record; retry deletion") from None

    return {"success": True, "message": f"Asset '{file_name}' deleted successfully", "asset_id": asset_id}


@router.get("/media/{file_path:path}")
async def serve_local_media(
    file_path: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Local development only endpoint to serve stored media files with strict user isolation."""
    if settings.ENVIRONMENT != "development":
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Endpoint not available in production")

    # 1. Decode URL encoding recursively (handles encoded %2e%2e%2f, %252e%252e, etc.)
    decoded_path = file_path
    for _ in range(5):
        unquoted = urllib.parse.unquote(decoded_path)
        if unquoted == decoded_path:
            break
        decoded_path = unquoted

    # 2. Canonical resolution against storage root
    storage_root = Path(settings.LOCAL_STORAGE_PATH).resolve()
    clean_subpath = decoded_path.lstrip("/\\").replace("\\", "/")

    effective_user_id = current_user.id
    user_storage_root = (storage_root / "screenshots" / effective_user_id).resolve()
    target_path = (storage_root / clean_subpath).resolve()

    # Alternate storage path fallback if primary directory doesn't have the file
    if not target_path.exists():
        for candidate_root in [
            (storage_root.parent / "storage_data").resolve(),
            (storage_root.parent / "BE" / "storage_data").resolve(),
            (storage_root / "BE" / "storage_data").resolve(),
        ]:
            cand_user_root = (candidate_root / "screenshots" / effective_user_id).resolve()
            cand_target = (candidate_root / clean_subpath).resolve()
            if cand_target.exists() and cand_target.is_relative_to(cand_user_root):
                storage_root = candidate_root
                user_storage_root = cand_user_root
                target_path = cand_target
                break

    # 3. Enforce that the canonical resolved path is strictly within the user's storage root
    if not target_path.is_relative_to(user_storage_root):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: cannot access assets belonging to another user",
        )

    # 4. Check for symlink escapes: resolved target must remain within user_storage_root
    try:
        real_target = target_path.resolve(strict=True)
        if not real_target.is_relative_to(user_storage_root):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access forbidden: symlink points outside user storage boundary",
            )
    except FileNotFoundError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found")

    # 5. Database ownership check: verify the file is a registered SourceAsset or ImageDerivative owned by user
    rel_storage_path = str(target_path.relative_to(storage_root)).replace("\\", "/")
    asset_match = db.query(SourceAsset).filter(
        SourceAsset.user_id == effective_user_id,
        SourceAsset.file_path == rel_storage_path,
    ).first()
    if asset_match and asset_match.mime_type not in PREVIEW_IMAGE_TYPES:
        raise HTTPException(status_code=404, detail="Image preview is unavailable")
    if not asset_match:
        derivative_match = db.query(ImageDerivative).filter(
            ImageDerivative.user_id == effective_user_id,
            ImageDerivative.storage_path == rel_storage_path,
        ).first()
        if not derivative_match:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access forbidden: requested file is not a registered asset owned by this user",
            )

    storage = get_storage_adapter()
    try:
        data = await storage.download_file(rel_storage_path)
    except (FileNotFoundError, PermissionError):
        if target_path.exists():
            data = target_path.read_bytes()
        else:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found")

    ext = os.path.splitext(rel_storage_path)[1].lower()
    content_type_map = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".avif": "image/avif",
    }
    mime = content_type_map.get(ext, "image/jpeg")
    return Response(
        content=data,
        media_type=mime,
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}
    )


@router.get("/{asset_id}/file")
async def download_asset_file(
    asset_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Secure direct download of source screenshot by asset ID enforcing database ownership."""
    asset = db.query(SourceAsset).filter(
        SourceAsset.id == asset_id,
        SourceAsset.user_id == current_user.id,
    ).first()
    if not asset or not is_owned_media_path(asset.file_path, current_user.id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source asset not found")

    storage = get_storage_adapter()
    try:
        data = await storage.download_file(asset.file_path)
        headers = {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}
        if asset.mime_type in PREVIEW_IMAGE_TYPES:
            return Response(content=data, media_type=asset.mime_type, headers=headers)
        headers["Content-Disposition"] = "attachment"
        return Response(content=data, media_type="application/octet-stream", headers=headers)
    except (FileNotFoundError, PermissionError):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found on storage")


@router.get("/derivatives/{derivative_id}/file")
async def download_derivative_file(
    derivative_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Secure direct download of derivative crop by derivative ID enforcing database ownership."""
    deriv = db.query(ImageDerivative).filter(
        ImageDerivative.id == derivative_id,
        ImageDerivative.user_id == current_user.id,
    ).first()
    if not deriv or not is_owned_media_path(deriv.storage_path, current_user.id, derivative=True):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Derivative crop not found")

    storage = get_storage_adapter()
    try:
        data = await storage.download_file(deriv.storage_path)
        return Response(content=data, media_type=deriv.mime_type, headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})
    except (FileNotFoundError, PermissionError):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found on storage")
