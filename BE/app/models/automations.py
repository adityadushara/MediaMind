from sqlalchemy import (
    JSON, Boolean, Column, DateTime, ForeignKey, Index, String, Text, UniqueConstraint,
    text, true,
)
from sqlalchemy.dialects.postgresql import JSONB

from app.db.session import Base
from app.models.entities import generate_uuid, utc_now, uuid_string


class AutomationRule(Base):
    __tablename__ = "automation_rules"
    __table_args__ = (Index("idx_automation_rules_user", "user_id", "created_at", "id"),)

    id = Column(uuid_string, primary_key=True, default=generate_uuid)
    user_id = Column(uuid_string, nullable=False)
    kind = Column(String(32), nullable=False)
    schedule = Column(JSON().with_variant(JSONB(), "postgresql"), nullable=False)
    timezone = Column("timezone", String(64), nullable=False)
    params = Column(JSON().with_variant(JSONB(), "postgresql"), default=dict, server_default=text("'{}'"), nullable=False)
    enabled = Column(Boolean, nullable=False, server_default=true())
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class AutomationRun(Base):
    __tablename__ = "automation_runs"
    __table_args__ = (
        UniqueConstraint("rule_id", "scheduled_for", name="uq_automation_runs_rule_slot"),
        Index("idx_automation_runs_rule", "rule_id", "scheduled_for"),
    )

    id = Column(uuid_string, primary_key=True, default=generate_uuid)
    rule_id = Column(uuid_string, ForeignKey("automation_rules.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(uuid_string, nullable=False)
    scheduled_for = Column(DateTime(timezone=True), nullable=False)
    status = Column(String(16), nullable=False)
    detail = Column(Text, nullable=True)
    started_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    finished_at = Column(DateTime(timezone=True), nullable=True)


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (Index("idx_notifications_user_created", "user_id", "created_at", "id"),)

    id = Column(uuid_string, primary_key=True, default=generate_uuid)
    user_id = Column(uuid_string, nullable=False)
    kind = Column(String(32), nullable=False)
    title = Column(String(200), nullable=False)
    body = Column(Text, default="", nullable=False)
    payload = Column(JSON().with_variant(JSONB(), "postgresql"), default=dict, server_default=text("'{}'"), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    read_at = Column(DateTime(timezone=True), nullable=True)
