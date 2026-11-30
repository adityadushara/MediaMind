from datetime import datetime, timezone
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.security import AuthenticatedUser, get_current_user
from app.db.session import get_db
from app.models.automations import AutomationRule, AutomationRun
from app.schemas.automations import (
    AutomationRuleCreate, AutomationRuleResult, AutomationRuleUpdate, AutomationRulesResult,
    AutomationRunsResult, AutomationRunResult,
)
from app.services.scheduler import rule_result, utc


router = APIRouter(prefix="/automations", tags=["Automations"])
User = Annotated[AuthenticatedUser, Depends(get_current_user)]
Database = Annotated[Session, Depends(get_db)]
Page = Annotated[int, Query(ge=1, le=10000)]
PAGE_SIZE = 20


def prevent_caching(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


router.dependencies.append(Depends(prevent_caching))


def _own_rule(db: Session, rule_id: UUID, user_id: str) -> AutomationRule:
    rule = db.scalar(select(AutomationRule).where(
        AutomationRule.id == str(rule_id), AutomationRule.user_id == user_id,
    ))
    if rule is None:
        raise HTTPException(404, "Automation not found.")
    return rule


@router.get("/rules", response_model=AutomationRulesResult)
def list_rules(user: User, db: Database, page: Page = 1):
    owner = AutomationRule.user_id == user.id
    total = db.scalar(select(func.count()).select_from(AutomationRule).where(owner))
    rules = db.scalars(
        select(AutomationRule).where(owner)
        .order_by(AutomationRule.created_at.desc(), AutomationRule.id.desc())
        .offset((page - 1) * PAGE_SIZE).limit(PAGE_SIZE)
    ).all()
    return {"items": [rule_result(db, rule) for rule in rules], "total": total, "page": page}


@router.post("/rules", response_model=AutomationRuleResult, status_code=201)
def create_rule(request: AutomationRuleCreate, user: User, db: Database):
    rule = AutomationRule(
        user_id=user.id, kind=request.kind, schedule=request.schedule.model_dump(),
        timezone=request.timezone, params=request.params.model_dump(), enabled=request.enabled,
        created_at=datetime.now(timezone.utc), updated_at=datetime.now(timezone.utc),
    )
    db.add(rule)
    db.flush()
    result = rule_result(db, rule)
    db.commit()
    return result


@router.patch("/rules/{rule_id}", response_model=AutomationRuleResult)
def update_rule(rule_id: UUID, request: AutomationRuleUpdate, user: User, db: Database):
    rule = _own_rule(db, rule_id, user.id)
    changes = request.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(422, "Provide at least one change.")
    if "schedule" in changes:
        rule.schedule = changes["schedule"]
    if "timezone" in changes:
        rule.timezone = changes["timezone"]
    if "params" in changes:
        rule.params = changes["params"]
    if "enabled" in changes:
        rule.enabled = changes["enabled"]
    rule.updated_at = datetime.now(timezone.utc)
    db.flush()
    result = rule_result(db, rule)
    db.commit()
    return result


@router.delete("/rules/{rule_id}", status_code=204)
def delete_rule(rule_id: UUID, user: User, db: Database):
    rule = _own_rule(db, rule_id, user.id)
    db.query(AutomationRun).filter(AutomationRun.rule_id == rule.id).delete()
    db.delete(rule)
    db.commit()


@router.get("/rules/{rule_id}/runs", response_model=AutomationRunsResult)
def list_runs(rule_id: UUID, user: User, db: Database, page: Page = 1):
    rule = _own_rule(db, rule_id, user.id)
    runs = db.scalars(
        select(AutomationRun).where(AutomationRun.rule_id == rule.id)
        .order_by(AutomationRun.scheduled_for.desc(), AutomationRun.id.desc())
        .offset((page - 1) * PAGE_SIZE).limit(PAGE_SIZE)
    ).all()
    total = db.scalar(select(func.count()).select_from(AutomationRun).where(AutomationRun.rule_id == rule.id))
    return {
        "items": [AutomationRunResult.model_validate({
            "id": run.id, "scheduled_for": utc(run.scheduled_for), "status": run.status,
            "detail": run.detail, "started_at": utc(run.started_at),
            "finished_at": utc(run.finished_at) if run.finished_at else None,
        }) for run in runs],
        "total": total, "page": page,
    }
