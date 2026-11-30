from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.adapters.storage.local import LocalStorageAdapter
from app.adapters.storage.supabase import SupabaseStorageAdapter
from app.core.security import AuthenticatedUser, get_current_user
from app.db.session import Base, get_db
from app.models.entities import ImageDerivative, ItemSource, LibraryItem, ProcessingJob, SourceAsset


@pytest.fixture()
def deletion_case(client, monkeypatch, tmp_path):
    owner_id = str(uuid4())
    asset_id = str(uuid4())
    job_id = str(uuid4())
    item_id = str(uuid4())
    derivative_id = str(uuid4())
    path = f"screenshots/{owner_id}/{asset_id}.png"
    derivative_path = f"screenshots/{owner_id}/derivatives/{derivative_id}.jpg"
    storage = LocalStorageAdapter(str(tmp_path / "storage"))
    for key in (path, derivative_path):
        file = storage.base_path / key
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(b"fixture")

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        db.add_all([
            SourceAsset(id=asset_id, user_id=owner_id, file_path=path, file_name="sample.png",
                        file_size_bytes=7, sha256_hash="a" * 64, mime_type="image/png"),
            ProcessingJob(id=job_id, user_id=owner_id, source_asset_id=asset_id),
            LibraryItem(id=item_id, user_id=owner_id, title="Library entry", content_type="other"),
            ItemSource(library_item_id=item_id, source_asset_id=asset_id),
            ImageDerivative(id=derivative_id, user_id=owner_id, source_asset_id=asset_id,
                            storage_path=derivative_path, derivative_type="region_crop",
                            file_name="crop.jpg", file_size_bytes=7, mime_type="image/jpeg",
                            image_width=10, image_height=10),
        ])
        db.commit()

    def provide_db():
        with Session(engine) as db:
            yield db

    monkeypatch.setitem(client.app.dependency_overrides, get_db, provide_db)
    monkeypatch.setitem(client.app.dependency_overrides, get_current_user, lambda: AuthenticatedUser(owner_id))
    monkeypatch.setattr("app.api.v1.assets.get_storage_adapter", lambda: storage)
    yield client, engine, storage, asset_id, job_id, item_id, path, derivative_path
    engine.dispose()


@pytest.mark.parametrize("failure", [False, RuntimeError("private provider diagnostic")])
def test_storage_failure_rolls_back_and_retry_tolerates_missing_crop(deletion_case, monkeypatch, failure):
    client, engine, storage, asset_id, job_id, item_id, path, derivative_path = deletion_case
    real_delete = storage.delete_file

    async def fail_original(key, *, missing_ok=False):
        if key == path:
            if isinstance(failure, Exception):
                raise failure
            return failure
        return await real_delete(key, missing_ok=missing_ok)

    monkeypatch.setattr(storage, "delete_file", fail_original)
    endpoint = f"/api/v1/assets/{asset_id}"
    response = client.delete(endpoint)
    assert response.status_code == 502
    assert "private provider diagnostic" not in response.text
    assert (storage.base_path / path).exists()
    assert not (storage.base_path / derivative_path).exists()
    with Session(engine) as db:
        assert db.get(SourceAsset, asset_id) is not None
        assert db.get(ProcessingJob, job_id) is not None
        assert db.query(ImageDerivative).count() == db.query(ItemSource).count() == 1

    monkeypatch.setattr(storage, "delete_file", real_delete)
    assert client.delete(endpoint).status_code == 200
    assert not (storage.base_path / path).exists()
    with Session(engine) as db:
        assert db.get(SourceAsset, asset_id) is None
        assert db.get(ProcessingJob, job_id) is None
        assert db.query(ImageDerivative).count() == db.query(ItemSource).count() == 0
        assert db.get(LibraryItem, item_id) is not None


def test_other_user_or_wrong_storage_namespace_cannot_remove_objects(deletion_case, monkeypatch):
    client, engine, storage, asset_id, _, _, _, _ = deletion_case
    endpoint = f"/api/v1/assets/{asset_id}"
    other_id = str(uuid4())
    with monkeypatch.context() as isolate:
        isolate.setitem(client.app.dependency_overrides, get_current_user, lambda: AuthenticatedUser(other_id))
        assert client.delete(endpoint).status_code == 404

    other_path = f"screenshots/{other_id}/{uuid4()}.png"
    with Session(engine) as db:
        db.get(SourceAsset, asset_id).file_path = other_path
        db.commit()
    delete = AsyncMock()
    monkeypatch.setattr(storage, "delete_file", delete)
    assert client.delete(endpoint).status_code == 409
    delete.assert_not_awaited()
    with Session(engine) as db:
        assert db.get(SourceAsset, asset_id) is not None


def test_database_commit_failure_keeps_record_and_missing_objects_can_be_retried(deletion_case, monkeypatch):
    client, engine, storage, asset_id, _, _, path, derivative_path = deletion_case
    endpoint = f"/api/v1/assets/{asset_id}"
    with monkeypatch.context() as isolate:
        isolate.setattr(Session, "commit", Mock(side_effect=RuntimeError("private database diagnostic")))
        response = client.delete(endpoint)
    assert response.status_code == 500
    assert "private database diagnostic" not in response.text
    assert not (storage.base_path / path).exists()
    assert not (storage.base_path / derivative_path).exists()
    with Session(engine) as db:
        assert db.get(SourceAsset, asset_id) is not None

    assert client.delete(endpoint).status_code == 200


def test_library_item_delete_preserves_original_and_source_record(deletion_case):
    client, engine, storage, asset_id, job_id, item_id, path, derivative_path = deletion_case
    assert client.delete(f"/api/v1/library/{item_id}").status_code == 204
    assert (storage.base_path / path).exists()
    assert (storage.base_path / derivative_path).exists()
    with Session(engine) as db:
        assert db.get(SourceAsset, asset_id) is not None
        assert db.get(ProcessingJob, job_id) is not None
        assert db.get(LibraryItem, item_id) is None


def test_inline_source_delete_does_not_target_a_crop_from_another_namespace(deletion_case, monkeypatch):
    client, engine, _, asset_id, _, _, _, _ = deletion_case
    with Session(engine) as db:
        asset = db.get(SourceAsset, asset_id)
        asset.file_path = "data:image/png;base64,AA=="
        asset.derivatives[0].storage_path = f"derivatives/{uuid4()}.jpg"
        db.commit()
    adapter = Mock()
    monkeypatch.setattr("app.api.v1.assets.get_storage_adapter", adapter)
    assert client.delete(f"/api/v1/assets/{asset_id}").status_code == 200
    adapter.assert_not_called()


@pytest.mark.asyncio
@pytest.mark.parametrize(("status", "payload", "bucket_status", "expected"), [
    (200, [], 200, True),
    (200, [], 404, False),
    (200, [{"name": "owner/screenshot.png"}], None, True),
    (404, {"code": "NoSuchBucket"}, None, False),
    (403, {"code": "AccessDenied"}, None, False),
    (500, {"code": "InternalError"}, None, False),
])
async def test_supabase_exact_key_delete_distinguishes_missing_objects_from_failures(
    monkeypatch, status, payload, bucket_status, expected
):
    request = AsyncMock(return_value=httpx.Response(status, json=payload))
    get = AsyncMock(return_value=httpx.Response(bucket_status or 500))
    monkeypatch.setattr(httpx.AsyncClient, "request", request)
    monkeypatch.setattr(httpx.AsyncClient, "get", get)
    adapter = SupabaseStorageAdapter(bucket_name="screenshots")
    assert await adapter.delete_file("screenshots/owner/screenshot.png", missing_ok=True) is expected
    assert request.await_args.args == ("DELETE", f"{adapter.base_url}/storage/v1/object/screenshots")
    assert request.await_args.kwargs["json"] == {"prefixes": ["owner/screenshot.png"]}
    if bucket_status:
        get.assert_awaited_once_with(f"{adapter.base_url}/storage/v1/bucket/screenshots", headers=adapter.headers)
    else:
        get.assert_not_awaited()
