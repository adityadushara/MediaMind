from datetime import datetime
from uuid import UUID

import pytest

from app.models.entities import LibraryItem


def test_filtered_search_total_and_stable_pages_are_owner_scoped(client, db_session):
    owner = str(UUID(int=1))
    other = str(UUID(int=2))
    stamp = datetime(2026, 1, 1)
    term = '50%_* ("plan"), \\notes'
    matching_ids = [str(UUID(int=n)) for n in (101, 102, 103)]

    for item_id, user_id, overview, status in [
        (matching_ids[1], owner, f"Personal notes: {term}", "completed"),
        (matching_ids[2], owner, term, "completed"),
        (matching_ids[0], owner, term, "completed"),
        (str(UUID(int=104)), other, term, "completed"),
        (str(UUID(int=105)), owner, term, "on_hold"),
        (str(UUID(int=106)), owner, term.replace("50%_", "500x"), "completed"),
    ]:
        db_session.add(LibraryItem(
            id=item_id, user_id=user_id, title="Tied title", content_type="book",
            overview=overview, consumption_status=status, created_at=stamp,
        ))
    db_session.flush()

    params = {"search": term.upper(), "consumption_status": "completed",
              "sort_by": "title", "order": "asc", "limit": 2}
    res = client.get("/api/v1/library", params=params)
    assert res.status_code == 200
    assert res.json()["total"] == 3
    assert [item["id"] for item in res.json()["items"]] == matching_ids[:0:-1]

    res = client.get("/api/v1/library", params={**params, "offset": 2})
    assert res.status_code == 200
    assert res.json()["total"] == 3
    assert [item["id"] for item in res.json()["items"]] == matching_ids[:1]

    res = client.get("/api/v1/library", params={**params, "offset": 8})
    assert res.status_code == 200
    assert res.json() == {"total": 3, "items": []}

    res = client.get("/api/v1/library", params=params, headers={"X-Dev-User-Id": other})
    assert res.status_code == 200
    assert res.json()["total"] == 1
    assert res.json()["items"][0]["user_id"] == other


@pytest.mark.parametrize("params", [{"limit": 0}, {"limit": 101}, {"offset": -1}, {"offset": "7rows"}])
def test_library_list_rejects_invalid_pagination(client, params):
    assert client.get("/api/v1/library", params=params).status_code == 422
