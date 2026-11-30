from pathlib import Path

from sqlalchemy import Engine


ORGANIZATION_SQL = Path(__file__).parent / "migrations" / "012_library_organization.sql"


def upgrade_sqlite_library(engine: Engine) -> None:
    statements = ORGANIZATION_SQL.read_text(encoding="utf-8").split(";")
    with engine.connect() as conn:
        conn.exec_driver_sql("BEGIN IMMEDIATE")
        existing = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(library_items)")}
        if existing:
            for statement in filter(None, map(str.strip, statements)):
                if statement.split()[5] not in existing:
                    conn.exec_driver_sql(statement)
        conn.commit()
