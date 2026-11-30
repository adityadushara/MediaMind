from datetime import datetime, timedelta, timezone
import io

from app.adapters.ai import GeminiAdapter
from app.models.entities import ProcessingJob
from app.worker.runner import claim_next_job, process_job, record_job_failure
from tests.test_library_api import generate_test_image


def upload(client):
    return client.post(
        "/api/v1/assets/upload",
        files={"files": ("retry-qa.png", io.BytesIO(generate_test_image()), "image/png")},
    ).json()["assets"][0]


def test_configuration_failure_is_terminal_and_visible(client, db_session):
    uploaded = upload(client)
    claimed = claim_next_job(db_session, "qa-worker")
    assert claimed.id == uploaded["job_id"]
    assert process_job(
        claimed.id, db_session, ai_adapter=GeminiAdapter(api_key=""),
        lease_token=claimed.lease_token,
    ) is False
    db_session.refresh(claimed)
    assert (claimed.status, claimed.retry_count, claimed.next_attempt_at) == ("failed", 1, None)
    assert claim_next_job(db_session, "qa-worker") is None

    item = client.get("/api/v1/library").json()["items"][0]
    assert item["processing_status"] == "failed"
    assert item["verification_status"] == "unverified"
    assert client.get(f"/api/v1/assets/{uploaded['asset_id']}").status_code == 200

    other = {"X-Dev-User-Id": "00000000-0000-0000-0000-000000000002"}
    assert client.get("/api/v1/library", headers=other).json()["items"] == []
    assert client.post(f"/api/v1/jobs/{claimed.id}/retry", headers=other).status_code == 404


def test_transient_failure_respects_backoff_in_both_claim_paths(client, db_session):
    job_id = upload(client)["job_id"]
    claimed = claim_next_job(db_session, "qa-worker")
    assert claimed.id == job_id
    record_job_failure(claimed, "Temporary outage", retryable=True)
    db_session.commit()

    assert claim_next_job(db_session, "qa-worker") is None
    assert client.post("/api/v1/jobs/claim?worker_id=qa-api-worker").json()["claimed"] is False

    job = db_session.get(ProcessingJob, job_id)
    job.next_attempt_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    db_session.commit()
    claimed = claim_next_job(db_session, "qa-worker")
    assert claimed.id == job_id
    assert claimed.next_attempt_at is None
