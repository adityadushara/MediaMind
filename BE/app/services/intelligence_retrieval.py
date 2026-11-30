import re
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from itertools import islice

from sqlalchemy import ColumnElement, Select, case, func, literal, select
from sqlalchemy.orm import Session
from sqlalchemy.sql.selectable import CTE

from app.models.entities import ItemNote, LibraryItem

_ELIGIBLE_STATUSES = ("verified", "manual_entry")
_MAX_ITEMS = 10
_MAX_CANDIDATES = 40
_MAX_KEYWORDS = 8
_MAX_QUESTION = 1000
_MAX_NOTES = 3
_MAX_TITLE_LENGTH = 240
_MAX_CREATOR_LENGTH = 160
_MAX_OVERVIEW_LENGTH = 600
_MAX_NOTE_LENGTH = 400
_WORD = re.compile(r"[^\W_]+")
_LINK = re.compile(
    r"(?:[a-z][a-z0-9+.-]*://|www\.|/storage/v1/|/api/v1/assets/|data:)[^\s<>\"\x27]*",
    re.IGNORECASE,
)
_SEPARATORS = "\t\r\n.,:;!?()[]/&_-\"'’–—"
_BROAD_WORDS = frozenset("""
    about all am an and any are anything as at be best book books by can could did do does
    explain find for from give have i in is it item items library list me media most movie
    movies much my of on or our please podcast podcasts recommend recommendations related
    save saved should show some tell that the their there these they this those to tv video
    videos was we were what when where which who why will with would you your youtube
    course courses documentary documentaries series something everything stuff help make
    overview summarize summary summaries suggest suggestions watch read listen how many total number count next
""".split())


@dataclass(frozen=True)
class EvidenceItem:
    id: str
    title: str
    creator: str | None
    content_type: str
    overview: str | None
    notes: tuple[str, ...]
    verification_status: str
    subcategory: str | None = None


def _keywords(question: str) -> tuple[str, ...]:
    words = _WORD.findall(_LINK.sub(" ", question[:_MAX_QUESTION]).lower())
    return tuple(islice(dict.fromkeys(
        word for word in words if 2 <= len(word) <= 40 and word not in _BROAD_WORDS
    ), _MAX_KEYWORDS))


def _match_count(column: ColumnElement[str], keywords: tuple[str, ...]) -> ColumnElement[int]:
    normalized = func.lower(func.coalesce(column, ""))
    for separator in _SEPARATORS:
        normalized = func.replace(normalized, separator, " ")
    padded = literal(" ") + normalized + literal(" ")
    return sum(case((padded.like(f"% {word} %"), 1), else_=0) for word in keywords)


def _eligible_items(owner: str, *, include_archived: bool) -> Select:
    item = LibraryItem
    query = select(
        item.id,
        func.substr(item.title, 1, _MAX_TITLE_LENGTH).label("title"),
        func.substr(item.creator, 1, _MAX_CREATOR_LENGTH).label("creator"),
        func.substr(item.content_type, 1, 50).label("content_type"),
        func.substr(item.overview, 1, _MAX_OVERVIEW_LENGTH).label("overview"),
        item.verification_status,
        func.substr(item.subcategory, 1, 100).label("subcategory"),
    ).where(item.user_id == owner, item.verification_status.in_(_ELIGIBLE_STATUSES))
    return query if include_archived else query.where(item.archived.is_(False))


def _owned_notes(owner: str, items: CTE) -> Select:
    note = ItemNote
    return select(
        note.id,
        note.library_item_id,
        note.updated_at,
        func.substr(note.content, 1, _MAX_NOTE_LENGTH).label("content"),
    ).join(items, items.c.id == note.library_item_id).where(note.user_id == owner)


def _redact(value: str | None, limit: int) -> str | None:
    return _LINK.sub("[link removed]", value)[:limit] if value is not None else None


def _materialize(db: Session, owner: str, items: CTE, keywords: tuple[str, ...] = ()) -> list[EvidenceItem]:
    note_rows = _owned_notes(owner, items).subquery()
    item_order = (items.c.id,)
    note_order = (note_rows.c.updated_at.desc(), note_rows.c.id)
    if keywords:
        item_order = (items.c.score.desc(), *item_order)
        note_order = (_match_count(note_rows.c.content, keywords).desc(), *note_order)
    ranked_notes = select(
        note_rows.c.library_item_id,
        note_rows.c.content,
        func.row_number().over(
            partition_by=note_rows.c.library_item_id, order_by=note_order
        ).label("position"),
    ).subquery()
    rows = {}
    notes: dict[str, list[str]] = defaultdict(list)
    for row in db.execute(
        select(items, ranked_notes.c.content).outerjoin(
            ranked_notes,
            (ranked_notes.c.library_item_id == items.c.id) & (ranked_notes.c.position <= _MAX_NOTES),
        ).order_by(*item_order, ranked_notes.c.position)
    ):
        rows.setdefault(row.id, row)
        if row.content is not None:
            notes[row.id].append(_redact(row.content, _MAX_NOTE_LENGTH) or "")

    return [
        EvidenceItem(
            id=row.id,
            title=_redact(row.title, _MAX_TITLE_LENGTH) or "",
            creator=_redact(row.creator, _MAX_CREATOR_LENGTH),
            content_type=_redact(row.content_type, 50) or "",
            overview=_redact(row.overview, _MAX_OVERVIEW_LENGTH),
            notes=tuple(notes[row.id]),
            verification_status=row.verification_status,
            subcategory=_redact(row.subcategory, 100),
        )
        for row in rows.values()
    ]


def retrieve_evidence(db: Session, owner: str, question: str, limit: int = 5) -> list[EvidenceItem]:
    keywords = _keywords(question)
    if not keywords or limit <= 0:
        return []

    items = _eligible_items(owner, include_archived=False).cte("eligible_items")
    owned_notes = _owned_notes(owner, items).subquery()
    note_scores = select(
        owned_notes.c.library_item_id,
        func.max(_match_count(owned_notes.c.content, keywords)).label("score"),
    ).group_by(owned_notes.c.library_item_id).subquery()
    score = (
        5 * _match_count(items.c.title, keywords)
        + 4 * _match_count(items.c.creator, keywords)
        + 3 * _match_count(items.c.subcategory, keywords)
        + 2 * _match_count(items.c.overview, keywords)
        + 2 * func.coalesce(note_scores.c.score, 0)
    )
    scored = select(items, score.label("score")).outerjoin(
        note_scores, note_scores.c.library_item_id == items.c.id
    ).subquery()
    candidates = select(scored).where(scored.c.score > 0).order_by(
        scored.c.score.desc(), scored.c.id
    ).limit(_MAX_CANDIDATES).cte("evidence_candidates")
    evidence = _materialize(db, owner, candidates, keywords)
    search_terms = set(keywords)
    matches = [
        item for item in evidence
        if search_terms.intersection(_WORD.findall(" ".join(
            text for text in (item.title, item.creator, item.subcategory, item.overview, *item.notes)
            if text
        ).lower().replace("[link removed]", "")))
    ]
    return matches[:min(limit, _MAX_ITEMS)]


def load_evidence(db: Session, owner: str, item_ids: Sequence[str]) -> list[EvidenceItem]:
    ids = tuple(dict.fromkeys(islice(item_ids, _MAX_ITEMS)))
    if not ids:
        return []

    items = _eligible_items(owner, include_archived=True).where(LibraryItem.id.in_(ids)).cte("selected_items")
    by_id = {item.id: item for item in _materialize(db, owner, items)}
    return [by_id[item_id] for item_id in ids if item_id in by_id]
