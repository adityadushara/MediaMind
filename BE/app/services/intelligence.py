import logging
import re
from asyncio import Semaphore
from time import monotonic

from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.adapters.ai.intelligence_adapter import INTELLIGENCE_PROMPT_VERSION, IntelligenceAdapter
from app.schemas.intelligence import IntelligenceCitation, IntelligencePoint, IntelligenceRequest, IntelligenceResponse
from app.services.intelligence_retrieval import EvidenceItem, load_evidence, retrieve_evidence


logger = logging.getLogger(__name__)
provider_slots = Semaphore(2)


def _read(db: Session, owner: str, request: IntelligenceRequest) -> list[EvidenceItem]:
    if request.mode == "ask":
        return retrieve_evidence(db, owner, request.question or "", limit=5)
    items = load_evidence(db, owner, [str(id_) for id_ in request.item_ids])
    return items if len(items) == len(request.item_ids) else []


def _excerpt(value: str, size: int) -> str:
    value = " ".join(value.split())
    return value if len(value) <= size else value[: size - 1].rstrip() + "…"


def _library_points(items: list[EvidenceItem]) -> list[IntelligencePoint]:
    points = []
    for item in items:
        description = item.content_type.replace("_", " ")
        creator = f" by {item.creator}" if item.creator else ""
        detail = next((note for note in item.notes if note.strip()), item.overview or "")
        text = f"{item.title}{creator} — {description}."
        if detail:
            text += " From your saved record: " + _excerpt(detail, 260)
        else:
            text += " No additional description or note is saved."
        points.append(IntelligencePoint(text=text, item_ids=[item.id]))
    return points


async def analyze_library(db: Session, owner: str, request: IntelligenceRequest) -> IntelligenceResponse:
    started = monotonic()
    items = await run_in_threadpool(_read, db, owner, request)
    if not items:
        return IntelligenceResponse(
            mode=request.mode,
            status="insufficient_evidence",
            method="library",
            limitations=(
                "I couldn’t find enough verified or manually added evidence for this request. "
                "Try a saved title, creator or topic, or choose eligible items you can access."
            ),
            duration_ms=int((monotonic() - started) * 1000),
        )

    citations = {
        item.id: IntelligenceCitation(
            item_id=item.id, title=item.title, creator=item.creator, content_type=item.content_type
        )
        for item in items
    }
    response = IntelligenceResponse(
        mode=request.mode,
        status="answered",
        method="library",
        points=_library_points(items),
        limitations="Based on saved metadata and notes only. No Gemini request was made.",
        duration_ms=0,
    )
    if request.mode == "compare":
        formats = list(dict.fromkeys(item.content_type.replace("_", " ") for item in items))
        topics = list(dict.fromkeys(item.subcategory for item in items if item.subcategory))
        heading = (
            f"All selected items have the same saved format: {formats[0]}."
            if len(formats) == 1 else f"The saved formats differ: {', '.join(formats)}."
        )
        if topics:
            heading += f" Recorded topics: {_excerpt(', '.join(topics), 160)}."
        response.points.insert(0, IntelligencePoint(text=heading, item_ids=[item.id for item in items]))

    if request.use_gemini:
        response.limitations = "Gemini was unavailable or could not return a cited result. Showing saved evidence instead."
        try:
            adapter = IntelligenceAdapter()
            if adapter.is_configured() and not provider_slots.locked():
                context = [{
                    "item_id": item.id,
                    "title": item.title,
                    "creator": item.creator,
                    "content_type": item.content_type,
                    "subcategory": item.subcategory,
                    "overview": item.overview,
                    "notes": list(item.notes),
                } for item in items]
                async with provider_slots:
                    draft = await adapter.generate(request.mode, request.question, context)
                allowed = set(citations)
                used = {id_ for point in draft.points for id_ in point.item_ids}
                if (
                    not draft.points or not used or not used <= allowed or
                    any(not point.item_ids or re.search(r"https?://", point.text, re.I) for point in draft.points) or
                    (request.mode != "ask" and used != allowed)
                ):
                    raise ValueError("Invalid intelligence citations")
                response.method = "gemini"
                response.points = [
                    IntelligencePoint(text=point.text, item_ids=list(dict.fromkeys(point.item_ids)))
                    for point in draft.points
                ]
                response.limitations = "AI interpretation of your saved records, not independently verified."
                if draft.limitations:
                    response.limitations += " " + draft.limitations
                response.prompt_version = INTELLIGENCE_PROMPT_VERSION
                response.model_name = draft.model_name
                response.input_tokens = draft.input_tokens
                response.output_tokens = draft.output_tokens
        except Exception as exc:
            logger.warning("Intelligence returned local evidence (%s)", type(exc).__name__)

    cited = {id_ for point in response.points for id_ in point.item_ids}
    response.citations = [citation for id_, citation in citations.items() if id_ in cited]
    response.duration_ms = int((monotonic() - started) * 1000)
    logger.info(
        "Intelligence mode=%s method=%s citations=%d duration_ms=%d input_tokens=%s output_tokens=%s",
        response.mode, response.method, len(response.citations), response.duration_ms,
        response.input_tokens, response.output_tokens,
    )
    return response
