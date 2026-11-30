import hashlib
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from app.models.entities import ProcessingJob, SourceAsset


def test_text_document_import_keeps_original_and_deduplicates_within_owner(client, db_session):
    content = b"First line.\r\n   Keep original spacing.\r\n"
    request = {"files": {"file": ("field-notes.txt", content, "text/plain")}}
    captured = client.post("/api/v1/capture/files", **request)
    assert captured.status_code == 201
    result = captured.json()
    duplicate = client.post("/api/v1/capture/files", **request)
    assert duplicate.status_code == 200
    assert duplicate.json() == {**result, "is_duplicate": True}
    asset_id = result["source_asset_id"]
    item_id = result["item_id"]
    digest = hashlib.sha256(content).hexdigest()
    detail = client.get(f"/api/v1/library/{item_id}").json()
    assert detail["subcategory"] == "Text document"
    assert detail["direct_url"] is None
    assert detail["sources"][0]["sha256_hash"] == digest
    assert detail["sources"][0]["signed_url"] is None
    assert db_session.query(ProcessingJob).count() == 0

    other = {"X-Dev-User-Id": str(uuid4())}
    assert client.get(f"/api/v1/assets/{asset_id}/file", headers=other).status_code == 404
    separate = client.post("/api/v1/capture/files", headers=other, **request)
    assert separate.status_code == 201
    assert separate.json()["source_asset_id"] != asset_id
    assert client.delete(f"/api/v1/library/{item_id}").status_code == 204
    download = client.get(f"/api/v1/assets/{asset_id}/file")
    assert download.status_code == 200
    assert download.content == content
    assert download.headers["content-type"] == "application/octet-stream"
    assert download.headers["content-disposition"] == "attachment"
    assert download.headers["cache-control"] == "private, no-store"


def test_untrusted_web_snapshot_is_download_only_and_does_not_enter_ai_queue(client, db_session):
    original = b"<html><title>Test</title><script>void 0</script><p>Public evidence</p></html>"
    with patch("app.api.v1.capture.fetch_public_page", return_value=SimpleNamespace(
        url="https://example.com/test", title="Fixture article", content=original,
        mime_type="text/html", preview="Public evidence",
    )):
        response = client.post("/api/v1/capture/url", json={"url": "https://example.com/test"})
    assert response.status_code == 201
    result = response.json()
    asset = db_session.get(SourceAsset, result["source_asset_id"])
    assert asset.file_path.endswith(".html")
    assert asset.sha256_hash == hashlib.sha256(original).hexdigest()
    item = client.get(f"/api/v1/library/{result['item_id']}").json()
    assert item["overview"] == "Public evidence"
    assert item["direct_url"] == "https://example.com/test"
    assert item["screenshot_url"] is None
    assert client.get(f"/api/v1/assets/{asset.id}/url").status_code == 404
    assert client.get(f"/api/v1/assets/media/{asset.file_path}").status_code == 404
    download = client.get(f"/api/v1/assets/{asset.id}/file")
    assert download.content == original
    assert download.headers["x-content-type-options"] == "nosniff"
    assert download.headers["content-disposition"] == "attachment"
    assert download.headers["content-type"] == "application/octet-stream"
    assert db_session.query(ProcessingJob).count() == 0


def test_document_validation_and_storage_failure_write_no_record(client, db_session):
    invalid = client.post("/api/v1/capture/files", files={"file": ("file.pdf", b"not a PDF", "application/pdf")})
    assert invalid.status_code == 422
    with patch("app.api.v1.capture.get_storage_adapter") as adapter:
        adapter.return_value.upload_file = AsyncMock(side_effect=RuntimeError("fixture storage error"))
        failure = client.post("/api/v1/capture/files", files={"file": ("file.txt", b"genuine text", "text/plain")})
    assert failure.status_code == 502
    assert db_session.query(SourceAsset).count() == 0
