import re
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.core import ratelimit
from app.adapters.storage import sign_owned_media
from app.schemas.common import GeminiCandidateOutput
from app.services import scheduler

REPO = Path(__file__).resolve().parents[2]
CANDIDATE_MODELS = ("reviews.py", "library.py")


def test_every_written_resolution_status_is_allowed_by_the_database():
    check = re.search(
        r"resolution_status IN \(([^)]*)\)",
        (REPO / "migrations" / "015_acceptance_hardening.sql").read_text(encoding="utf-8"),
    )
    allowed = {value.strip().strip("'") for value in check.group(1).split(",")}
    written = set()
    for name in CANDIDATE_MODELS:
        source = (REPO / "BE" / "app" / "api" / "v1" / name).read_text(encoding="utf-8")
        written |= set(re.findall(r'resolution_status\s*=\s*"([a-z_]+)"', source))
    assert written, "expected the review paths to write a resolution status"
    assert written <= allowed, f"unsupported statuses: {sorted(written - allowed)}"
    migration = (REPO / "migrations" / "001_initial_schema.sql").read_text(encoding="utf-8")
    permitted = {value.strip().strip("'") for value in re.search(
        r"resolution_status IN \(([^)]*)\)", migration
    ).group(1).split(",")}
    assert "resolved" in allowed and "resolved" not in permitted, "015 must widen the original constraint"


def test_accept_all_never_mutates_a_foreign_processing_job(client, db_session):
    from app.models.entities import ProcessingJob, SourceAsset

    owner, foreign = {"X-Dev-User-Id": str(uuid4())}, {"X-Dev-User-Id": str(uuid4())}
    asset = SourceAsset(
        user_id=foreign["X-Dev-User-Id"], file_path=f"screenshots/{foreign['X-Dev-User-Id']}/x.png",
        file_name="x.png", file_size_bytes=10, mime_type="image/png", sha256_hash="a" * 64,
    )
    db_session.add(asset)
    db_session.commit()
    job = ProcessingJob(
        user_id=foreign["X-Dev-User-Id"], source_asset_id=asset.id, status="needs_review",
    )
    db_session.add(job)
    db_session.commit()
    response = client.post(f"/api/v1/reviews/jobs/{job.id}/accept-all", headers=owner, json={})
    assert response.status_code == 200
    assert response.json() in ([], {})
    db_session.expire_all()
    assert db_session.get(ProcessingJob, job.id).status == "needs_review"


def test_rate_limiter_blocks_after_the_configured_window(client, monkeypatch):
    monkeypatch.setitem(ratelimit.LIMITS, "ai", (2, 60))
    ratelimit.reset()
    headers = {"X-Dev-User-Id": str(uuid4())}
    payload = {"mode": "ask", "question": "rate limit probe"}
    assert client.post("/api/v1/intelligence/analyze", headers=headers, json=payload).status_code == 200
    assert client.post("/api/v1/intelligence/analyze", headers=headers, json=payload).status_code == 200
    blocked = client.post("/api/v1/intelligence/analyze", headers=headers, json=payload)
    assert blocked.status_code == 429 and "Too many requests" in blocked.text
    other = {"X-Dev-User-Id": str(uuid4())}
    assert client.post("/api/v1/intelligence/analyze", headers=other, json=payload).status_code == 200
    ratelimit.reset()


def test_upload_batch_is_bounded(client):
    from app.api.v1 import assets

    files = [("files", (f"shot-{index}.png", b"not-an-image", "image/png")) for index in range(assets.MAX_BATCH_FILES + 1)]
    response = client.post("/api/v1/assets/upload", headers={"X-Dev-User-Id": str(uuid4())}, files=files)
    assert response.status_code == 413


def test_health_report_hides_backend_error_text(client, monkeypatch):
    from app.api.v1 import health

    class BrokenSession:
        def execute(self, *_args, **_kwargs):
            raise RuntimeError("connection to server at db.secret-host failed: password authentication failed")

    monkeypatch.setattr(health, "get_storage_adapter", lambda: (_ for _ in ()).throw(RuntimeError("bucket secret")))
    body = health.get_health(db=BrokenSession()).model_dump()
    assert body["database"] == "unavailable" and body["storage"] == "unavailable"
    assert "secret-host" not in str(body) and "password" not in str(body)
    assert health.get_health(db=SimpleNamespace(execute=lambda *_: None)).database in {"connected", "unavailable"}


@pytest.mark.asyncio
async def test_signing_failure_never_returns_a_public_url():
    owner = str(uuid4())

    class FailingStorage:
        async def get_signed_url(self, _path: str, expires_in_seconds: int = 900) -> str:
            raise RuntimeError("Storage signing failed with status 500")

    assert await sign_owned_media(FailingStorage(), f"screenshots/{owner}/a.png", owner) is None
    assert await sign_owned_media(FailingStorage(), f"screenshots/{uuid4()}/a.png", owner) is None


def test_model_links_must_be_http():
    assert GeminiCandidateOutput(title="ok", direct_url="https://example.com/a").direct_url
    for unsafe in ("javascript:alert(1)", "data:text/html;base64,PHNjcmlwdD4=", "ftp://example.com/a"):
        with pytest.raises(ValueError):
            GeminiCandidateOutput(title="bad", direct_url=unsafe)


def test_scheduler_rejects_a_foreign_rule_update(client):
    owner, foreign = {"X-Dev-User-Id": str(uuid4())}, {"X-Dev-User-Id": str(uuid4())}
    from datetime import datetime, timedelta, timezone

    slot = (datetime.now(timezone.utc) + timedelta(minutes=5)).replace(second=0, microsecond=0)
    rule = client.post("/api/v1/automations/rules", headers=owner, json={
        "kind": "news_briefing", "schedule": {"freq": "daily", "time": slot.strftime("%H:%M")},
        "timezone": "UTC", "params": {},
    }).json()
    assert client.patch(f"/api/v1/automations/rules/{rule['id']}", headers=foreign, json={"enabled": False}).status_code == 404
    assert scheduler.next_occurrence({"freq": "daily", "time": "09:00", "weekdays": None}, "UTC", datetime(2026, 1, 1, 10, tzinfo=timezone.utc)) == datetime(
        2026, 1, 2, 9, tzinfo=timezone.utc
    )


def test_worker_marks_low_confidence_matches_for_review():
    from app.worker.runner import verification_status_for_confidence

    assert verification_status_for_confidence(0.95) == "auto_accepted"
    assert verification_status_for_confidence(0.81) == "auto_accepted"
    assert verification_status_for_confidence(0.79) == "needs_review"
    assert verification_status_for_confidence(0.41) == "needs_review"
