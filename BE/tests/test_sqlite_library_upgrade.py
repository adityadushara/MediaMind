from uuid import uuid4

from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import dialect as postgres_dialect

from app.db.sqlite_schema import upgrade_sqlite_library
from app.models.entities import LibraryItem, ProcessingJob


def test_postgres_orm_reads_native_ids_as_api_strings() -> None:
    dialect = postgres_dialect()
    native = uuid4()
    for field in (LibraryItem.__table__.c.id, LibraryItem.__table__.c.user_id, ProcessingJob.__table__.c.source_asset_id):
        decode = field.type.dialect_impl(dialect).result_processor(dialect, None)
        assert decode is not None
        assert decode(native) == str(native)


def test_existing_sqlite_library_keeps_data_when_organization_is_added() -> None:
    engine = create_engine("sqlite://")
    with engine.begin() as conn:
        conn.exec_driver_sql("CREATE TABLE library_items (id TEXT PRIMARY KEY, title TEXT NOT NULL)")
        conn.exec_driver_sql("INSERT INTO library_items VALUES ('existing-item', 'Preserved title')")

    upgrade_sqlite_library(engine)
    with engine.begin() as conn:
        assert conn.exec_driver_sql(
            "SELECT id, title, favorite, archived, tags, collections FROM library_items"
        ).fetchone() == ("existing-item", "Preserved title", 0, 0, "[]", "[]")
        conn.exec_driver_sql("UPDATE library_items SET favorite = 1, tags = '[\"fiction\"]'")
    upgrade_sqlite_library(engine)
    with engine.begin() as conn:
        assert conn.exec_driver_sql("SELECT favorite, tags FROM library_items").fetchone() == (1, '["fiction"]')
