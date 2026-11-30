import hashlib
import logging
from asyncio import Semaphore
from typing import Literal
from urllib.parse import urlsplit
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.adapters.storage import get_storage_adapter
from app.core.ratelimit import rate_limit
from app.core.security import AuthenticatedUser, get_current_user
from app.db.session import get_db
from app.models.entities import ItemSource, LibraryItem, SourceAsset
from app.services.document_capture import DocumentCaptureError, MAX_DOCUMENT_BYTES, validate_document
from app.services.public_url_capture import PublicCaptureError, fetch_public_page

router = APIRouter(prefix="/capture", tags=["Capture"])
logger = logging.getLogger(__name__)
url_slots = Semaphore(4)


class CaptureResult(BaseModel):
    item_id: str
    source_asset_id: str
    is_duplicate: bool = False


class UrlCapture(BaseModel):
    url: str = Field(min_length=1, max_length=2048)


async def save_original(
    db: Session,
    owner: str,
    *,
    content: bytes,
    mime_type: str,
    extension: str,
    filename: str,
    title: str,
    subcategory: str,
    preview: str | None,
    content_type: Literal["other", "article"],
    direct_url: str | None = None,
) -> CaptureResult:
    digest = hashlib.sha256(content).hexdigest()
    asset = (
        db.query(SourceAsset)
        .filter(SourceAsset.user_id == owner, SourceAsset.sha256_hash == digest, SourceAsset.mime_type == mime_type)
        .order_by(SourceAsset.created_at, SourceAsset.id)
        .first()
    )
    if asset:
        linked = (
            db.query(LibraryItem)
            .join(ItemSource, LibraryItem.id == ItemSource.library_item_id)
            .filter(
                ItemSource.source_asset_id == asset.id, LibraryItem.user_id == owner,
                LibraryItem.subcategory == subcategory, LibraryItem.direct_url == direct_url,
            )
            .order_by(LibraryItem.created_at, LibraryItem.id)
            .first()
        )
        if linked:
            return CaptureResult(item_id=linked.id, source_asset_id=asset.id, is_duplicate=True)

    storage = get_storage_adapter()
    stored_path = None
    try:
        if asset is None:
            asset_id = str(uuid4())
            path = f"screenshots/{owner}/{asset_id}.{extension}"
            stored_path = await storage.upload_file(path, content, "application/octet-stream")
            asset = SourceAsset(
                id=asset_id, user_id=owner, file_path=stored_path, file_name=filename,
                file_size_bytes=len(content), mime_type=mime_type, sha256_hash=digest,
            )
            db.add(asset)
            db.flush()
        item = LibraryItem(
            id=str(uuid4()), user_id=owner, title=title, subcategory=subcategory,
            direct_url=direct_url, overview=preview, content_type=content_type, verification_status="manual_entry",
        )
        db.add(item)
        db.flush()
        db.add(ItemSource(library_item_id=item.id, source_asset_id=asset.id))
    except Exception as exc:
        db.rollback()
        if stored_path:
            try:
                await storage.delete_file(stored_path)
            except Exception:
                logger.warning("Could not remove unregistered capture object")
        logger.error("Could not prepare capture (%s)", type(exc).__name__)
        raise HTTPException(status_code=502, detail="Could not save this original. Try again.") from None

    result = CaptureResult(item_id=item.id, source_asset_id=asset.id)
    try:
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error("Could not confirm capture commit (%s)", type(exc).__name__)
        raise HTTPException(status_code=503, detail="Could not confirm that the capture was saved. Check your library before retrying.") from None
    return result


@router.post("/files", response_model=CaptureResult, status_code=201)
async def capture_document(
    response: Response,
    file: UploadFile = File(...),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    _: None = rate_limit("capture"),
) -> CaptureResult:
    data = await file.read(MAX_DOCUMENT_BYTES + 1)
    if len(data) > MAX_DOCUMENT_BYTES:
        raise HTTPException(status_code=413, detail="Document exceeds the 5 MiB upload limit")
    try:
        document = validate_document(file.filename or "", data)
    except DocumentCaptureError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    result = await save_original(
        db, current_user.id, content=data, mime_type=document.mime_type,
        extension=document.extension, filename=document.filename, title=document.title,
        subcategory="PDF document" if document.mime_type == "application/pdf" else "Text document",
        preview=document.preview, content_type="other",
    )
    if result.is_duplicate:
        response.status_code = 200
    return result


@router.post("/url", response_model=CaptureResult, status_code=201)
async def capture_url(
    payload: UrlCapture,
    response: Response,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
    _: None = rate_limit("capture"),
) -> CaptureResult:
    if url_slots.locked():
        raise HTTPException(status_code=429, detail="Too many URL captures are running. Try again shortly.")
    try:
        async with url_slots:
            page = await run_in_threadpool(fetch_public_page, payload.url.strip())
    except PublicCaptureError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from None
    extension = "html" if page.mime_type == "text/html" else "txt"
    domain = urlsplit(page.url).hostname or "website"
    result = await save_original(
        db, current_user.id, content=page.content, mime_type=page.mime_type, extension=extension,
        filename=f"{domain}.{extension}", title=page.title, subcategory="Web capture",
        preview=page.preview, content_type="article", direct_url=page.url,
    )
    if result.is_duplicate:
        response.status_code = 200
    return result
