import logging
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.automations import AutomationRule, AutomationRun, Notification
from app.models.entities import Profile
from app.models.news import NewsArticle, NewsBriefing
from app.schemas.automations import AutomationRuleResult, AutomationRunResult, AutomationSchedule, Preferences
from app.schemas.news import NewsArticleResult, NewsFilters
from app.services.news import article_order, article_query

logger = logging.getLogger("mediamind.scheduler")

SWEEP_INTERVAL_SECONDS = 30
INTERRUPTED_AFTER = timedelta(minutes=10)
MAX_MISSED_SLOTS = 60
NOTIFICATION_RETENTION = timedelta(days=90)
BRIEFING_ARTICLES = 5
ALERT_ARTICLES = 5


def utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def next_occurrence(schedule: dict, timezone_name: str, after: datetime) -> datetime:
    """Return the first schedule instant strictly after `after` in the account's zone."""
    zone = ZoneInfo(timezone_name)
    days = schedule.get("weekdays") or []
    hour, minute = (int(part) for part in schedule["time"].split(":"))
    local = utc(after).astimezone(zone)
    candidate = local.replace(hour=hour, minute=minute, second=0, microsecond=0)
    for _ in range(8):
        if candidate > local and (schedule["freq"] == "daily" or candidate.weekday() in days):
            return candidate.astimezone(timezone.utc)
        candidate = (candidate + timedelta(days=1)).replace(hour=hour, minute=minute)
    raise ValueError("The schedule has no occurrence in the next eight days.")


def schedule_base(rule: AutomationRule, last_slot: datetime | None) -> datetime:
    """The instant the rule's next slot is measured from; edits and resumes skip missed slots."""
    base = max(utc(rule.created_at), utc(rule.updated_at))
    return max(base, utc(last_slot)) if last_slot else base


def last_slot(db: Session, rule_id: str) -> datetime | None:
    slot = db.scalar(
        select(AutomationRun.scheduled_for)
        .where(AutomationRun.rule_id == rule_id)
        .order_by(AutomationRun.scheduled_for.desc())
        .limit(1)
    )
    return utc(slot) if slot else None


def next_run_at(db: Session, rule: AutomationRule) -> datetime | None:
    if not rule.enabled:
        return None
    return next_occurrence(rule.schedule, rule.timezone, schedule_base(rule, last_slot(db, rule.id)))


def _run_result(run: AutomationRun) -> AutomationRunResult:
    return AutomationRunResult(
        id=run.id, scheduled_for=utc(run.scheduled_for), status=run.status, detail=run.detail,
        started_at=utc(run.started_at), finished_at=utc(run.finished_at) if run.finished_at else None,
    )


def rule_result(db: Session, rule: AutomationRule) -> AutomationRuleResult:
    previous = db.scalar(
        select(AutomationRun)
        .where(AutomationRun.rule_id == rule.id)
        .order_by(AutomationRun.scheduled_for.desc())
        .limit(1)
    )
    return AutomationRuleResult(
        id=rule.id, kind=rule.kind, schedule=AutomationSchedule.model_validate(rule.schedule),
        timezone=rule.timezone, params=NewsFilters.model_validate(rule.params or {}), enabled=rule.enabled,
        created_at=utc(rule.created_at), next_run_at=next_run_at(db, rule),
        last_run=_run_result(previous) if previous else None,
    )


def preferences(db: Session, user_id: str) -> Preferences:
    profile = db.get(Profile, user_id)
    stored = (profile.preferences or {}) if profile else {}
    notifications = stored.get("notifications") if isinstance(stored, dict) else None
    try:
        return Preferences.model_validate({"notifications": notifications or {}})
    except Exception:
        return Preferences()


def notify(
    db: Session, user_id: str, kind: str, title: str, body: str, payload: dict, now: datetime,
) -> Notification | None:
    settings = preferences(db, user_id).notifications
    if (kind == "briefing" and not settings.briefings) or (kind == "topic_alert" and not settings.topic_alerts):
        return None
    notification = Notification(
        user_id=user_id, kind=kind, title=title[:200], body=body[:1000], payload=payload, created_at=now,
    )
    db.add(notification)
    db.execute(delete(Notification).where(
        Notification.user_id == user_id, Notification.created_at < now - NOTIFICATION_RETENTION,
    ))
    return notification


def _filter_label(filters: NewsFilters) -> str:
    parts = [filters.q and f"“{filters.q}”", filters.topic, filters.region]
    return " · ".join(part for part in parts if part) or "All headlines"


def _due_slots(db: Session, rule: AutomationRule, now: datetime) -> list[datetime]:
    base = schedule_base(rule, last_slot(db, rule.id))
    slots: list[datetime] = []
    while len(slots) < MAX_MISSED_SLOTS:
        try:
            slot = next_occurrence(rule.schedule, rule.timezone, base)
        except ValueError:
            logger.warning("Rule %s has an unusable schedule", rule.id)
            break
        if slot > now:
            break
        slots.append(slot)
        base = slot
    return slots


def _claim(db: Session, rule: AutomationRule, slot: datetime, now: datetime) -> AutomationRun | None:
    run = AutomationRun(
        user_id=rule.user_id, rule_id=rule.id, scheduled_for=slot, status="failed",
        started_at=now, finished_at=None,
    )
    db.add(run)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return None
    return run


def _recover_interrupted(db: Session, now: datetime) -> None:
    interrupted = db.scalars(select(AutomationRun).where(
        AutomationRun.finished_at.is_(None), AutomationRun.started_at < now - INTERRUPTED_AFTER,
    )).all()
    for run in interrupted:
        run.status = "skipped"
        run.detail = "Interrupted by a scheduler restart before it finished."
        run.finished_at = now
    if interrupted:
        db.commit()
        logger.info("Recovered %s interrupted scheduled runs", len(interrupted))


def _run_action(db: Session, rule: AutomationRule, now: datetime) -> str | None:
    filters = NewsFilters.model_validate(rule.params or {})
    if rule.kind == "news_briefing":
        articles = db.scalars(
            article_query(rule.user_id, filters).order_by(*article_order()).limit(BRIEFING_ARTICLES)
        ).all()
        if not articles:
            return "No headlines matched this rule, so no briefing was created."
        briefing = NewsBriefing(
            user_id=rule.user_id, created_at=now, **filters.model_dump(),
            articles=[NewsArticleResult.model_validate(row).model_dump(mode="json") for row in articles],
        )
        db.add(briefing)
        db.flush()
        notify(
            db, rule.user_id, "briefing", "Scheduled briefing ready", _filter_label(filters),
            {"briefing_id": briefing.id}, now,
        )
        return None

    since = _alert_cutoff(db, rule)
    fresh = db.scalars(
        article_query(rule.user_id, filters).where(NewsArticle.seen_at > since)
        .order_by(*article_order()).limit(ALERT_ARTICLES)
    ).all()
    if not fresh:
        return "No new headlines matched this alert."
    titles = " · ".join(row.title for row in fresh[:3])
    notify(
        db, rule.user_id, "topic_alert", f"{len(fresh)} new headline{'s' if len(fresh) != 1 else ''} matched your alert",
        f"{_filter_label(filters)}: {titles}", {"article_ids": [row.id for row in fresh]}, now,
    )
    return None


def _alert_cutoff(db: Session, rule: AutomationRule) -> datetime:
    previous = db.scalar(
        select(AutomationRun.finished_at)
        .where(
            AutomationRun.rule_id == rule.id, AutomationRun.status == "succeeded",
            AutomationRun.finished_at.is_not(None),
        )
        .order_by(AutomationRun.finished_at.desc())
        .limit(1)
    )
    return utc(previous) if previous else utc(rule.created_at)


def _execute(db: Session, rule: AutomationRule, run: AutomationRun, now: datetime) -> None:
    try:
        skip_reason = _run_action(db, rule, now)
    except Exception as exc:
        db.rollback()
        logger.error("Scheduled run %s failed (%s)", run.id, type(exc).__name__)
        run = db.get(AutomationRun, run.id)
        run.status = "failed"
        run.detail = "The action could not be completed. Check the backend logs and try again."
    else:
        run.status = "skipped" if skip_reason else "succeeded"
        run.detail = skip_reason
    run.finished_at = datetime.now(timezone.utc)
    db.commit()


def sweep(db: Session, now: datetime | None = None) -> int:
    """Run every due schedule once; older missed slots are recorded as skipped."""
    current = now or datetime.now(timezone.utc)
    _recover_interrupted(db, current)
    executed = 0
    for rule in db.scalars(select(AutomationRule).where(AutomationRule.enabled.is_(True))).all():
        slots = _due_slots(db, rule, current)
        if not slots:
            continue
        for missed in slots[:-1]:
            run = _claim(db, rule, missed, current)
            if run:
                run.status = "skipped"
                run.detail = "Missed while the scheduler was not running."
                run.finished_at = current
                db.commit()
        run = _claim(db, rule, slots[-1], current)
        if run:
            _execute(db, rule, run, current)
            executed += 1
    return executed
