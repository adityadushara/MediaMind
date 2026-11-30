from datetime import datetime, timedelta, timezone
from uuid import uuid4

from app.models.automations import Notification

HOME = "/api/v1/notifications"


def identity() -> dict[str, str]:
    return {"X-Dev-User-Id": str(uuid4())}


def seed(db, user_id: str, *, read: bool = False, age_hours: int = 0) -> Notification:
    notification = Notification(
        user_id=user_id, kind="briefing", title="Scheduled briefing ready", body="Space · Global",
        payload={"briefing_id": str(uuid4())},
        created_at=datetime.now(timezone.utc) - timedelta(hours=age_hours),
        read_at=datetime.now(timezone.utc) if read else None,
    )
    db.add(notification)
    db.commit()
    return notification


def test_notifications_are_owner_scoped_and_mark_read(client, db_session):
    headers, foreign = identity(), identity()
    first = seed(db_session, headers["X-Dev-User-Id"])
    seed(db_session, headers["X-Dev-User-Id"], read=True, age_hours=1)
    listed = client.get(HOME, headers=headers).json()
    assert listed["total"] == 2 and listed["unread_count"] == 1
    assert listed["items"][0]["id"] == first.id and listed["items"][0]["read_at"] is None
    assert listed["items"][0]["payload"]["briefing_id"]
    assert client.get(HOME, headers=headers, params={"unread_only": True}).json()["total"] == 1
    assert client.get(HOME, headers=foreign).json()["total"] == 0
    assert client.post(f"{HOME}/{first.id}/read", headers=foreign).status_code == 404
    assert client.post(f"{HOME}/{uuid4()}/read", headers=headers).status_code == 404
    read = client.post(f"{HOME}/{first.id}/read", headers=headers)
    assert read.status_code == 200 and read.json()["read_at"]
    again = client.post(f"{HOME}/{first.id}/read", headers=headers).json()
    assert again["read_at"] == read.json()["read_at"]
    assert client.get(HOME, headers=headers).json()["unread_count"] == 0


def test_read_all_and_clear_are_scoped(client, db_session):
    headers, foreign = identity(), identity()
    seed(db_session, headers["X-Dev-User-Id"])
    seed(db_session, headers["X-Dev-User-Id"], age_hours=2)
    seed(db_session, foreign["X-Dev-User-Id"])
    assert client.post(f"{HOME}/read-all", headers=headers).json() == {"updated": 2}
    assert client.get(HOME, headers=headers).json()["unread_count"] == 0
    assert client.get(HOME, headers=foreign).json()["unread_count"] == 1
    assert client.delete(HOME, headers=headers).json() == {"deleted": 2}
    assert client.get(HOME, headers=headers).json()["total"] == 0
    assert client.get(HOME, headers=foreign).json()["total"] == 1
    assert client.get(HOME, headers=headers).headers["cache-control"] == "private, no-store"
