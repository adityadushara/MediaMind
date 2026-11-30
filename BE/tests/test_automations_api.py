from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest

from app.models.automations import AutomationRule, AutomationRun
from app.models.news import NewsArticle
from app.services import scheduler
from app.services.scheduler import next_occurrence

HOME = "/api/v1/automations"


def identity() -> dict[str, str]:
    return {"X-Dev-User-Id": str(uuid4())}


def plan(**overrides):
    now = datetime.now(timezone.utc)
    slot = (now + timedelta(minutes=5)).replace(second=0, microsecond=0)
    payload = {
        "kind": "news_briefing",
        "schedule": {"freq": "daily", "time": slot.strftime("%H:%M")},
        "timezone": "UTC",
        "params": {},
    }
    payload.update(overrides)
    return payload, slot


def seed_article(db, user_id: str, title: str, *, seen_at=None, saved=False):
    article = NewsArticle(
        user_id=user_id, source_key="nasa-news-releases", source="NASA News Releases", title=title,
        url=f"https://www.nasa.gov/news-release/{uuid4().hex}/", topic="Space", region="Global",
        published_at=datetime.now(timezone.utc), seen_at=seen_at or datetime.now(timezone.utc) + timedelta(seconds=5),
        saved=saved,
    )
    db.add(article)
    db.commit()
    return article


def test_next_occurrence_respects_zone_and_weekdays():
    daily = {"freq": "daily", "time": "09:00", "weekdays": None}
    after = datetime(2026, 11, 29, 1, 0, tzinfo=timezone.utc)
    assert next_occurrence(daily, "Asia/Calcutta", after) == datetime(2026, 11, 29, 3, 30, tzinfo=timezone.utc)
    assert next_occurrence(daily, "UTC", after) == datetime(2026, 11, 29, 9, 0, tzinfo=timezone.utc)
    weekly = {"freq": "weekly", "time": "18:30", "weekdays": [0, 3]}
    assert next_occurrence(weekly, "UTC", after) == datetime(2026, 11, 30, 18, 30, tzinfo=timezone.utc)
    assert next_occurrence(weekly, "UTC", datetime(2026, 12, 1, 0, 0, tzinfo=timezone.utc)) == datetime(
        2026, 12, 3, 18, 30, tzinfo=timezone.utc
    )
    with pytest.raises(ValueError):
        next_occurrence({"freq": "weekly", "time": "18:30", "weekdays": []}, "UTC", after)


def test_rules_validate_schedule_zone_and_ownership(client):
    headers = identity()
    payload, _ = plan()
    created = client.post(f"{HOME}/rules", headers=headers, json=payload)
    assert created.status_code == 201
    rule = created.json()
    assert rule["enabled"] is True and rule["next_run_at"] and rule["last_run"] is None
    for invalid in (
        {**payload, "timezone": "Mars/Olympus"},
        {**payload, "schedule": {"freq": "weekly", "time": "09:00"}},
        {**payload, "schedule": {"freq": "daily", "time": "09:00", "weekdays": [1]}},
        {**payload, "schedule": {"freq": "daily", "time": "9:00"}},
        {**payload, "kind": "email_digest"},
        {**payload, "unknown": True},
    ):
        assert client.post(f"{HOME}/rules", headers=headers, json=invalid).status_code == 422
    paused = client.patch(f"{HOME}/rules/{rule['id']}", headers=headers, json={"enabled": False}).json()
    assert paused["enabled"] is False and paused["next_run_at"] is None
    assert client.patch(f"{HOME}/rules/{rule['id']}", headers=headers, json={}).status_code == 422
    foreign = identity()
    assert client.patch(f"{HOME}/rules/{rule['id']}", headers=foreign, json={"enabled": True}).status_code == 404
    assert client.get(f"{HOME}/rules/{rule['id']}/runs", headers=foreign).status_code == 404
    assert client.get(f"{HOME}/rules", headers=foreign).json()["total"] == 0
    assert client.delete(f"{HOME}/rules/{rule['id']}", headers=foreign).status_code == 404
    assert client.delete(f"{HOME}/rules/{rule['id']}", headers=headers).status_code == 204
    assert client.get(f"{HOME}/rules", headers=headers).json()["total"] == 0
    assert client.get(f"{HOME}/rules/{rule['id']}/runs", headers=headers).status_code == 404


def test_due_briefing_runs_once_and_dedupes_across_sweeps(client, db_session):
    headers = identity()
    user_id = headers["X-Dev-User-Id"]
    seed_article(db_session, user_id, "Lunar operations briefing")
    payload, slot = plan()
    rule = client.post(f"{HOME}/rules", headers=headers, json=payload).json()
    because = slot + timedelta(seconds=1)
    assert scheduler.sweep(db_session, now=because) == 1
    assert scheduler.sweep(db_session, now=because) == 0
    runs = client.get(f"{HOME}/rules/{rule['id']}/runs", headers=headers).json()
    assert runs["total"] == 1 and runs["items"][0]["status"] == "succeeded"
    assert runs["items"][0]["detail"] is None
    briefings = client.get("/api/v1/news/briefings", headers=headers).json()
    assert briefings["total"] == 1 and briefings["items"][0]["id"]
    notifications = client.get("/api/v1/notifications", headers=headers).json()
    assert notifications["unread_count"] == 1
    assert notifications["items"][0]["kind"] == "briefing"
    briefing = client.get(f"/api/v1/news/briefings/{briefings['items'][0]['id']}", headers=headers).json()
    assert [row["title"] for row in briefing["articles"]] == ["Lunar operations briefing"]
    assert client.get("/api/v1/notifications", headers=identity()).json()["total"] == 0


def test_rule_without_matching_headlines_records_skipped(client, db_session):
    headers = identity()
    payload, slot = plan(params={"q": "no such headline"})
    rule = client.post(f"{HOME}/rules", headers=headers, json=payload).json()
    scheduler.sweep(db_session, now=slot + timedelta(seconds=1))
    run = client.get(f"{HOME}/rules/{rule['id']}/runs", headers=headers).json()["items"][0]
    assert run["status"] == "skipped" and "no briefing was created" in run["detail"]
    assert client.get("/api/v1/news/briefings", headers=headers).json()["total"] == 0
    assert client.get("/api/v1/notifications", headers=headers).json()["total"] == 0


def test_missed_slots_are_skipped_and_only_latest_runs(client, db_session):
    headers = identity()
    user_id = headers["X-Dev-User-Id"]
    seed_article(db_session, user_id, "Catch up headline")
    payload, slot = plan()
    rule = client.post(f"{HOME}/rules", headers=headers, json=payload).json()
    client.patch(f"{HOME}/rules/{rule['id']}", headers=headers, json={"enabled": True})
    scheduler.sweep(db_session, now=slot + timedelta(days=2, seconds=1))
    runs = client.get(f"{HOME}/rules/{rule['id']}/runs", headers=headers).json()
    assert runs["total"] == 3
    assert [item["status"] for item in runs["items"]] == ["succeeded", "skipped", "skipped"]
    assert all("Missed" in item["detail"] for item in runs["items"] if item["status"] == "skipped")


def test_paused_rule_does_not_run_and_resume_skips_backlog(client, db_session):
    headers = identity()
    user_id = headers["X-Dev-User-Id"]
    seed_article(db_session, user_id, "Paused headline")
    payload, slot = plan()
    rule = client.post(f"{HOME}/rules", headers=headers, json=payload).json()
    client.patch(f"{HOME}/rules/{rule['id']}", headers=headers, json={"enabled": False})
    assert scheduler.sweep(db_session, now=slot + timedelta(seconds=1)) == 0
    client.patch(f"{HOME}/rules/{rule['id']}", headers=headers, json={"enabled": True})
    resume_time = slot + timedelta(days=3)
    stored = db_session.query(AutomationRule).filter(AutomationRule.id == rule["id"]).one()
    stored.updated_at = resume_time
    db_session.commit()
    assert scheduler.sweep(db_session, now=resume_time + timedelta(seconds=1)) == 0
    assert client.get(f"{HOME}/rules/{rule['id']}/runs", headers=headers).json()["total"] == 0
    assert scheduler.sweep(db_session, now=slot + timedelta(days=4, seconds=1)) == 1
    runs = client.get(f"{HOME}/rules/{rule['id']}/runs", headers=headers).json()["items"]
    assert len(runs) == 1 and runs[0]["status"] == "succeeded"
    assert runs[0]["scheduled_for"] == (slot + timedelta(days=4)).isoformat().replace("+00:00", "Z")
    assert client.get("/api/v1/news/briefings", headers=headers).json()["total"] == 1


def test_topic_alert_notifies_only_new_headlines(client, db_session):
    headers = identity()
    user_id = headers["X-Dev-User-Id"]
    payload, slot = plan(kind="topic_alert", params={"topic": "Space"})
    rule = client.post(f"{HOME}/rules", headers=headers, json=payload).json()
    first = seed_article(db_session, user_id, "First space headline")
    scheduler.sweep(db_session, now=slot + timedelta(seconds=1))
    seed_article(db_session, user_id, "Second space headline", seen_at=first.seen_at + timedelta(days=1))
    later = slot + timedelta(days=1, seconds=2)
    cut = db_session.query(AutomationRun).filter(
        AutomationRun.rule_id == rule["id"], AutomationRun.status == "succeeded",
    ).one()
    cut.finished_at = first.seen_at + timedelta(seconds=1)
    db_session.commit()
    scheduler.sweep(db_session, now=later)
    runs = client.get(f"{HOME}/rules/{rule['id']}/runs", headers=headers).json()["items"]
    assert [item["status"] for item in runs] == ["succeeded", "succeeded"]
    notifications = client.get("/api/v1/notifications", headers=headers).json()["items"]
    assert "Second space headline" in notifications[0]["body"]
    assert "First space headline" not in notifications[0]["body"]
    assert notifications[0]["kind"] == "topic_alert" and len(notifications[0]["payload"]["article_ids"]) == 1


def test_notification_preferences_and_settings_round_trip(client, db_session):
    headers = identity()
    defaults = client.get("/api/v1/settings", headers=headers).json()["preferences"]
    assert defaults == {"notifications": {"briefings": True, "topic_alerts": True}}
    saved = client.put("/api/v1/settings", headers=headers, json={
        "preferences": {"notifications": {"briefings": False, "topic_alerts": False}},
    })
    assert saved.status_code == 200 and saved.json()["preferences"]["notifications"]["briefings"] is False
    assert client.put("/api/v1/settings", headers=headers, json={"preferences": {"secret": 1}}).status_code == 422
    payload, slot = plan()
    rule = client.post(f"{HOME}/rules", headers=headers, json=payload).json()
    seed_article(db_session, headers["X-Dev-User-Id"], "Muted headline")
    scheduler.sweep(db_session, now=slot + timedelta(seconds=1))
    assert client.get(f"{HOME}/rules/{rule['id']}/runs", headers=headers).json()["items"][0]["status"] == "succeeded"
    assert client.get("/api/v1/notifications", headers=headers).json()["total"] == 0


def test_action_failure_is_recorded_without_leaking_details(client, db_session, monkeypatch):
    headers = identity()
    payload, slot = plan()
    rule = client.post(f"{HOME}/rules", headers=headers, json=payload).json()

    def explode(*_):
        raise RuntimeError("fixture secret token abc123")

    monkeypatch.setattr(scheduler, "_run_action", explode)
    scheduler.sweep(db_session, now=slot + timedelta(seconds=1))
    run = client.get(f"{HOME}/rules/{rule['id']}/runs", headers=headers).json()["items"][0]
    assert run["status"] == "failed"
    assert "abc123" not in run["detail"]
    monkeypatch.undo()
    assert scheduler.sweep(db_session, now=slot + timedelta(days=1, seconds=2)) == 1


def test_interrupted_run_is_marked_skipped_on_restart(client, db_session):
    headers = identity()
    payload, slot = plan()
    rule = client.post(f"{HOME}/rules", headers=headers, json=payload).json()
    now = datetime.now(timezone.utc)
    db_session.add(AutomationRun(
        user_id=headers["X-Dev-User-Id"], rule_id=rule["id"], scheduled_for=now - timedelta(days=3),
        status="failed", started_at=now - timedelta(minutes=30), finished_at=None,
    ))
    db_session.commit()
    scheduler.sweep(db_session, now=now)
    runs = client.get(f"{HOME}/rules/{rule['id']}/runs", headers=headers).json()["items"]
    recovered = next(item for item in runs if item["status"] == "skipped" and "restart" in (item["detail"] or ""))
    assert recovered["finished_at"]


def test_deleting_a_rule_removes_its_history(client, db_session):
    headers = identity()
    payload, slot = plan()
    rule = client.post(f"{HOME}/rules", headers=headers, json=payload).json()
    scheduler.sweep(db_session, now=slot + timedelta(seconds=1))
    assert client.delete(f"{HOME}/rules/{rule['id']}", headers=headers).status_code == 204
    assert db_session.query(AutomationRule).filter(AutomationRule.id == rule["id"]).count() == 0
    assert db_session.query(AutomationRun).filter(AutomationRun.rule_id == rule["id"]).count() == 0
