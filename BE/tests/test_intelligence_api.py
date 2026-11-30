from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from uuid import uuid4


def create_item(client, title: str, overview: str, *, headers=None, **fields):
    response = client.post(
        "/api/v1/library", headers=headers,
        json={"title": title, "content_type": "book", "overview": overview, **fields},
    )
    assert response.status_code == 201
    return response.json()["id"]


def test_summary_and_comparison_use_saved_records_without_provider_opt_in(client):
    first = create_item(client, "Lunar Field Guide", "A practical overview of lunar geography.")
    second = create_item(client, "Planetary Atlas", "Illustrations of planetary features.")
    with patch("app.services.intelligence.IntelligenceAdapter") as adapter:
        summary = client.post("/api/v1/intelligence/analyze", json={"mode": "summary", "item_ids": [first]})
        comparison = client.post("/api/v1/intelligence/analyze", json={"mode": "compare", "item_ids": [first, second]})
    assert summary.status_code == comparison.status_code == 200
    assert summary.json()["method"] == "library"
    assert "lunar geography" in summary.json()["points"][0]["text"]
    assert comparison.json()["points"][0]["item_ids"] == [first, second]
    assert {source["item_id"] for source in comparison.json()["citations"]} == {first, second}
    adapter.assert_not_called()


def test_foreign_missing_or_unverified_selection_never_calls_provider(client):
    own = create_item(client, "Eligible source", "Owned evidence")
    foreign = create_item(
        client, "Private foreign source", "Do not disclose this",
        headers={"X-Dev-User-Id": str(uuid4())},
    )
    unavailable = create_item(client, "Unchecked match", "Not verified")
    changed = client.patch(f"/api/v1/library/{unavailable}", json={"verification_status": "needs_review"})
    assert changed.status_code == 200
    with patch("app.services.intelligence.IntelligenceAdapter") as provider:
        for id_ in (foreign, str(uuid4()), unavailable):
            response = client.post("/api/v1/intelligence/analyze", json={
                "mode": "compare", "item_ids": [own, id_], "use_gemini": True,
            })
            assert response.status_code == 200
            assert response.json()["status"] == "insufficient_evidence"
            assert response.json()["citations"] == []
        provider.assert_not_called()


def test_opted_in_provider_must_cite_only_allowed_ids(client):
    id_ = create_item(client, "Moon Atlas", "How to read lunar maps.")
    fake = Mock()
    fake.is_configured.return_value = True
    fake.generate = AsyncMock(side_effect=[
        SimpleNamespace(points=[SimpleNamespace(text="Invented evidence", item_ids=[str(uuid4())])]),
        SimpleNamespace(
            points=[SimpleNamespace(text="The saved record describes lunar maps.", item_ids=[id_, id_])],
            limitations="No full book was supplied.", model_name="fixture-model",
            input_tokens=90, output_tokens=30,
        ),
    ])
    with patch("app.services.intelligence.IntelligenceAdapter", return_value=fake):
        request = {"mode": "summary", "item_ids": [id_], "use_gemini": True}
        first = client.post("/api/v1/intelligence/analyze", json=request).json()
        second = client.post("/api/v1/intelligence/analyze", json=request).json()
    assert first["method"] == "library"
    assert "Invented evidence" not in str(first)
    assert second["method"] == "gemini"
    assert second["points"][0]["item_ids"] == [id_]
    assert second["output_tokens"] == 30
    assert second["prompt_version"]
    assert fake.generate.await_count == 2
    assert "direct_url" not in fake.generate.await_args.args[2][0]


def test_intelligence_validates_actions_and_provider_outage_falls_back(client):
    id_ = create_item(client, "Seed Library", "Notes on preserving seeds.")
    for payload in (
        {"mode": "ask", "question": "   "},
        {"mode": "compare", "item_ids": [id_, id_]},
        {"mode": "summary", "item_ids": [id_], "use_gemini": "yes"},
    ):
        assert client.post("/api/v1/intelligence/analyze", json=payload).status_code == 422
    fake = Mock()
    fake.is_configured.return_value = True
    fake.generate = AsyncMock(side_effect=TimeoutError("fixture upstream timeout"))
    with patch("app.services.intelligence.IntelligenceAdapter", return_value=fake):
        response = client.post("/api/v1/intelligence/analyze", json={
            "mode": "summary", "item_ids": [id_], "use_gemini": True,
        })
    assert response.status_code == 200
    assert response.json()["method"] == "library"
    assert response.json()["citations"][0]["item_id"] == id_
    assert "upstream timeout" not in response.text
