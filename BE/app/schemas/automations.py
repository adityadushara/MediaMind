from datetime import datetime, timezone
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from app.schemas.news import DateUTC, NewsFilters


ScheduleTime = Annotated[str, StringConstraints(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")]
ZoneName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]


def validate_timezone(value: str) -> str:
    try:
        ZoneInfo(value)
    except Exception:
        raise ValueError("Use an IANA time zone name such as Asia/Calcutta.") from None
    return value


class AutomationSchedule(BaseModel):
    model_config = ConfigDict(extra="forbid")

    freq: Literal["daily", "weekly"]
    time: ScheduleTime
    weekdays: list[Annotated[int, Field(ge=0, le=6)]] | None = None

    @model_validator(mode="after")
    def check_weekdays(self):
        if self.freq == "weekly":
            if not self.weekdays:
                raise ValueError("A weekly schedule needs at least one weekday (0=Monday through 6=Sunday).")
            if len(set(self.weekdays)) != len(self.weekdays):
                raise ValueError("Weekdays must not repeat.")
        elif self.weekdays is not None:
            raise ValueError("A daily schedule does not take weekdays.")
        return self


class AutomationRuleCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["news_briefing", "topic_alert"]
    schedule: AutomationSchedule
    timezone: Annotated[ZoneName, Field(json_schema_extra={"examples": ["Asia/Calcutta"]})]
    params: NewsFilters = NewsFilters()
    enabled: bool = True

    @field_validator("timezone")
    @classmethod
    def check_timezone(cls, value: str) -> str:
        return validate_timezone(value)


class AutomationRuleUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schedule: AutomationSchedule | None = None
    timezone: Annotated[ZoneName | None, Field(json_schema_extra={"examples": ["Asia/Calcutta"]})] = None
    params: NewsFilters | None = None
    enabled: bool | None = None

    @field_validator("timezone")
    @classmethod
    def check_timezone(cls, value: str | None) -> str | None:
        return validate_timezone(value) if value is not None else None


class AutomationRunResult(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    scheduled_for: DateUTC
    status: Literal["succeeded", "failed", "skipped"]
    detail: str | None
    started_at: DateUTC
    finished_at: DateUTC | None


class AutomationRuleResult(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    kind: Literal["news_briefing", "topic_alert"]
    schedule: AutomationSchedule
    timezone: str
    params: NewsFilters
    enabled: bool
    created_at: DateUTC
    next_run_at: DateUTC | None = None
    last_run: AutomationRunResult | None = None


class AutomationRunsResult(BaseModel):
    items: list[AutomationRunResult]
    total: int
    page: int


class AutomationRulesResult(BaseModel):
    items: list[AutomationRuleResult]
    total: int
    page: int


class NotificationResult(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    kind: Literal["briefing", "topic_alert"]
    title: str
    body: str
    payload: dict
    created_at: DateUTC
    read_at: DateUTC | None


class NotificationsResult(BaseModel):
    items: list[NotificationResult]
    total: int
    unread_count: int
    page: int


class NotificationReadResult(BaseModel):
    updated: int


class NotificationDeleteResult(BaseModel):
    deleted: int


class NotificationPreferences(BaseModel):
    model_config = ConfigDict(extra="forbid")

    briefings: bool = True
    topic_alerts: bool = True


class Preferences(BaseModel):
    model_config = ConfigDict(extra="forbid")

    notifications: NotificationPreferences = NotificationPreferences()


class SettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    preferences: Preferences


class SettingsResult(BaseModel):
    preferences: Preferences


def utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
