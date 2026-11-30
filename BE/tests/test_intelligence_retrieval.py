import json
from dataclasses import FrozenInstanceError, asdict
from datetime import datetime, timedelta
from pathlib import Path
from uuid import uuid4

import pytest

from app.models.entities import ItemNote, LibraryItem
from app.services.intelligence_retrieval import load_evidence, retrieve_evidence

_FIXTURE = Path(__file__).resolve().parents[1] / "app/eval/fixtures/intelligence_retrieval.json"


@pytest.fixture
def labeled_library(db_session):
    fixture = json.loads(_FIXTURE.read_text(encoding="utf-8"))
    owner, outsider = str(uuid4()), str(uuid4())
    ids = {}
    for record in fixture["items"]:
        item_id = str(uuid4())
        ids[record["key"]] = item_id
        item_owner = outsider if record.get("other_owner") else owner
        db_session.add(LibraryItem(
            id=item_id,
            user_id=item_owner,
            direct_url="https://private.example.com/direct",
            cover_image_url="https://private.example.com/cover",
            provider_metadata={"private": "never project"},
            **{key: value for key, value in record.items() if key not in {"key", "notes", "other_owner"}},
        ))
        db_session.add_all([
            ItemNote(library_item_id=item_id, user_id=item_owner, content=content)
            for content in record.get("notes", [])
        ])
    db_session.flush()
    return owner, outsider, ids, fixture["queries"]


def test_retrieval_fixture_recall_at_five(db_session, labeled_library):
    owner, _, ids, queries = labeled_library
    matched_count = relevant_count = 0
    for query in queries:
        relevant = {ids[key] for key in query["relevant"]}
        matched = {item.id for item in retrieve_evidence(db_session, owner, query["question"])}
        matched_count += len(matched & relevant)
        relevant_count += len(relevant)
        assert matched <= relevant, query["question"]
    recall = matched_count / relevant_count
    print(f"Fixture micro recall@5: {matched_count}/{relevant_count} ({recall:.1%})")
    assert recall == 1.0


def test_selected_evidence_is_owned_bounded_and_immutable(db_session, labeled_library):
    owner, outsider, ids, _ = labeled_library
    db_session.add(ItemNote(library_item_id=ids["focus"], user_id=outsider, content="cross tenant marker"))
    db_session.add(ItemNote(library_item_id=ids["outside"], user_id=owner, content="wrong item tenant"))
    db_session.flush()

    requested = [ids[key] for key in ("archive", "review", "outside", "thread", "dune", "focus", "archive")]
    requested.insert(1, str(uuid4()))
    evidence = load_evidence(db_session, owner, requested)
    assert [item.id for item in evidence] == [ids[key] for key in ("archive", "thread", "dune", "focus")]
    assert evidence[1].notes == ("A signed reference [link removed] and a local one [link removed]",)
    assert evidence[3].notes == ("An interview that explains the Pomodoro technique.",)
    assert set(asdict(evidence[1])) == {
        "id", "title", "creator", "content_type", "overview", "notes", "verification_status", "subcategory",
    }
    with pytest.raises(FrozenInstanceError):
        evidence[1].title = "Mutated"
    assert retrieve_evidence(db_session, owner, "cross tenant marker") == []
    assert retrieve_evidence(db_session, owner, "wrong item tenant") == []


def test_sql_matches_and_ranks_before_candidate_limit(db_session):
    owner = str(uuid4())
    old = datetime(2020, 1, 1)
    target = LibraryItem(user_id=owner, title="Ancient Quasars", content_type="course", created_at=old)
    db_session.add_all([
        LibraryItem(user_id=owner, title="New unrelated record", content_type="book", created_at=old + timedelta(days=1))
        for _ in range(120)
    ] + [
        LibraryItem(user_id=owner, title="New astronomy record", overview="Contains quasars",
                    content_type="book", created_at=old + timedelta(days=1))
        for _ in range(60)
    ] + [target])
    db_session.flush()
    assert [item.id for item in retrieve_evidence(db_session, owner, "quasars", limit=1)] == [target.id]
    assert len(retrieve_evidence(db_session, owner, "quasars", limit=1000)) == 10
    question = "quasars starch plasma radiation galaxies kelp ecology coral unrelated"
    assert [item.id for item in retrieve_evidence(db_session, owner, question, limit=1)] == [target.id]
    assert retrieve_evidence(db_session, owner, "quasars", limit=0) == []


def test_note_matches_take_priority_over_more_recent_notes(db_session):
    owner = str(uuid4())
    item = LibraryItem(user_id=owner, title="T" * 1000, creator="C" * 1000, content_type="book", overview="O" * 1000)
    db_session.add(item)
    db_session.flush()
    old = datetime(2020, 1, 1)
    db_session.add(ItemNote(library_item_id=item.id, user_id=owner, content="zymurgy " * 100, updated_at=old))
    db_session.add_all([
        ItemNote(library_item_id=item.id, user_id=owner, content="Recent generic note",
                 updated_at=old + timedelta(days=index + 1))
        for index in range(5)
    ])
    db_session.flush()

    evidence, = retrieve_evidence(db_session, owner, "zymurgy")
    assert evidence.notes[0].startswith("zymurgy")
    assert len(evidence.notes) == 3 and len(evidence.notes[0]) == 400
    assert (len(evidence.title), len(evidence.creator), len(evidence.overview)) == (240, 160, 600)
    assert all("zymurgy" not in note for note in load_evidence(db_session, owner, [item.id])[0].notes)
