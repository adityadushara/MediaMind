from app.models.entities import LibraryItem


def test_library_stats_counts_past_one_page_and_filters_by_owner(client, db_session):
    user = "00000000-0000-0000-0000-000000000001"
    other = "00000000-0000-0000-0000-000000000002"
    db_session.add_all([
        LibraryItem(
            user_id=user,
            title=f"Fixture {i}",
            content_type="book",
            consumption_status="want_to_consume" if i < 22 else "completed",
            verification_status="needs_review" if i == 0 else "unverified" if i == 1 else "verified",
        )
        for i in range(25)
    ])
    db_session.add(LibraryItem(user_id=other, title="Private fixture", content_type="book"))
    db_session.commit()
    assert len(client.get("/api/v1/library").json()["items"]) == 20
    result = client.get("/api/v1/library/stats")
    assert result.status_code == 200
    assert result.json() == {
        "total": 25,
        "by_status": {"want_to_consume": 22, "consuming": 0, "completed": 3, "on_hold": 0, "dropped": 0},
        "needs_review": 1,
        "unverified": 1,
    }
    assert client.get("/api/v1/library/stats", headers={"X-Dev-User-Id": other}).json()["total"] == 1
