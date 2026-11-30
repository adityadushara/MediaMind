import argparse
import hashlib
import re
import sys
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path

import psycopg2
from psycopg2.extensions import cursor

BACKEND_DIR = Path(__file__).resolve().parent.parent
MIGRATIONS_DIR = BACKEND_DIR.parent / "migrations"
OBSOLETE_VERSION = 8
LEDGER = "mediamind_migrations.schema_migrations"
LOCK_KEY = 4176318139281458260
INITIAL_TABLES = (
    "profiles", "source_assets", "processing_jobs", "library_items", "item_sources",
    "identification_candidates", "item_progress", "item_notes", "item_embeddings",
    "evaluation_runs",
)


class MigrationError(Exception):
    pass


@dataclass(frozen=True)
class Migration:
    version: int
    filename: str
    checksum: str
    sql: str


def load_migrations(directory: Path = MIGRATIONS_DIR) -> list[Migration]:
    migrations: dict[int, Migration] = {}
    for path in sorted(directory.glob("*.sql")):
        match = re.fullmatch(r"([0-9]{3})_[a-z0-9_]+\.sql", path.name)
        if match is None:
            raise MigrationError(f"Invalid migration filename: {path.name}.")
        version = int(match[1])
        if version == OBSOLETE_VERSION:
            continue
        if version in migrations:
            raise MigrationError(f"Duplicate migration version: {version:03d}.")
        with path.open(encoding="utf-8", newline=None) as migration_file:
            sql = migration_file.read()
        if not sql.strip():
            raise MigrationError(f"Empty migration: {path.name}.")
        checksum = hashlib.sha256(sql.encode("utf-8")).hexdigest()
        migrations[version] = Migration(version, path.name, checksum, sql)

    versions = sorted(migrations)
    expected = [
        version for version in range(1, max(versions, default=0) + 1)
        if version != OBSOLETE_VERSION
    ]
    if not versions or versions != expected:
        raise MigrationError("Migration versions must start at 001 and be contiguous except for 008.")
    return [migrations[version] for version in versions]


def read_ledger(cur: cursor, migrations: list[Migration]) -> list[str]:
    cur.execute(f"SELECT version, filename, checksum, method FROM {LEDGER} ORDER BY version")
    rows = cur.fetchall()
    if len(rows) > len(migrations):
        raise MigrationError("The database ledger contains migrations not in this checkout.")
    methods = []
    for migration, (version, filename, checksum, method) in zip(migrations, rows):
        if (version, filename, checksum) != (migration.version, migration.filename, migration.checksum):
            raise MigrationError(
                f"Ledger history differs from this checkout at migration {version:03d}; "
                f"expected {migration.filename} with SHA-256 {migration.checksum}."
            )
        methods.append(method)
    return methods


def apply_migrations(
    db_url: str,
    *,
    directory: Path = MIGRATIONS_DIR,
    dry_run: bool = False,
    baseline_through: int | None = None,
) -> list[str]:
    if not db_url.startswith(("postgresql://", "postgres://")):
        raise MigrationError("Set DATABASE_URL to a PostgreSQL connection URL.")
    migrations = load_migrations(directory)
    if baseline_through is not None and not any(m.version == baseline_through for m in migrations):
        raise MigrationError(f"Baseline version {baseline_through:03d} is not an active migration.")

    status = {OBSOLETE_VERSION: "skipped 008 (obsolete; never executed or recorded)"}
    for migration in migrations:
        status[migration.version] = f"pending {migration.filename} {migration.checksum}"

    step = "connect to PostgreSQL"
    try:
        with closing(psycopg2.connect(db_url, connect_timeout=10)) as conn:
            conn.set_session(isolation_level="READ COMMITTED", readonly=dry_run, autocommit=False)
            with conn, conn.cursor() as cur:
                step = "inspect migration history"
                cur.execute("SET LOCAL search_path TO public, extensions, pg_temp")
                cur.execute("SELECT pg_catalog.pg_try_advisory_xact_lock(%s::bigint)", (LOCK_KEY,))
                if not cur.fetchone()[0]:
                    raise MigrationError("Another migration run holds the database lock; retry later.")

                cur.execute("SELECT pg_catalog.to_regclass(%s) IS NOT NULL", (LEDGER,))
                ledger_exists = cur.fetchone()[0]
                methods = read_ledger(cur, migrations) if ledger_exists else []
                if baseline_through is not None and methods:
                    raise MigrationError("A baseline cannot replace or extend recorded migration history.")
                if not methods:
                    cur.execute(
                        """
                        SELECT name
                        FROM unnest(%s::text[]) AS name
                        WHERE pg_catalog.to_regclass('public.' || name) IS NOT NULL
                        ORDER BY name
                        """,
                        (list(INITIAL_TABLES),),
                    )
                    existing = {name for (name,) in cur.fetchall()}
                    if baseline_through is not None and existing != set(INITIAL_TABLES):
                        raise MigrationError("Cannot baseline: one or more initial MediaMind tables are missing.")
                    if baseline_through is None and existing:
                        message = (
                            "Untracked MediaMind tables found: " + ", ".join(sorted(existing))
                            + ". Verify the applied migrations and choose an explicit baseline; nothing was replayed."
                        )
                        if dry_run:
                            return [message] + [
                                line.replace("pending ", "untracked ", 1) for _, line in sorted(status.items())
                            ]
                        raise MigrationError(message)

                if not ledger_exists and not dry_run:
                    step = "initialize the migration ledger"
                    cur.execute("CREATE SCHEMA mediamind_migrations")
                    cur.execute(f"""
                        CREATE TABLE {LEDGER} (
                            version integer PRIMARY KEY,
                            filename text NOT NULL UNIQUE,
                            checksum text NOT NULL CHECK (length(checksum) = 64),
                            method text NOT NULL CHECK (method IN ('applied', 'baselined')),
                            recorded_at timestamptz NOT NULL DEFAULT now()
                        )
                    """)

                for migration, method in zip(migrations, methods):
                    status[migration.version] = f"already {method} {migration.filename} {migration.checksum}"
                for migration in migrations[len(methods):]:
                    if baseline_through is not None and migration.version > baseline_through:
                        break
                    step = f"process migration {migration.filename}"
                    method = "baselined" if baseline_through is not None else "applied"
                    if not dry_run:
                        if baseline_through is None:
                            cur.execute(migration.sql)
                        cur.execute(
                            f"INSERT INTO {LEDGER} (version, filename, checksum, method) VALUES (%s, %s, %s, %s)",
                            (migration.version, migration.filename, migration.checksum, method),
                        )
                    action = method
                    if dry_run:
                        action = "would baseline" if baseline_through is not None else "would apply"
                    status[migration.version] = f"{action} {migration.filename} {migration.checksum}"
                step = "commit the migration transaction"
    except psycopg2.Error as exc:
        code = f" (SQLSTATE {exc.pgcode})" if exc.pgcode else ""
        raise MigrationError(f"Could not {step}{code}; check the target PostgreSQL database.") from None

    return [line for _, line in sorted(status.items())]


def main() -> int:
    parser = argparse.ArgumentParser(description="Apply and record MediaMind PostgreSQL migrations.")
    parser.add_argument("--dry-run", action="store_true", help="Report history and planned changes without writing.")
    parser.add_argument(
        "--baseline-through", metavar="VERSION", type=int,
        help="Record the operator-verified prefix through VERSION without executing any migration SQL.",
    )
    args = parser.parse_args()
    if str(BACKEND_DIR) not in sys.path:
        sys.path.insert(0, str(BACKEND_DIR))
    from app.core.config import settings

    try:
        for line in apply_migrations(
            settings.DATABASE_URL, dry_run=args.dry_run, baseline_through=args.baseline_through,
        ):
            print(line)
    except (MigrationError, OSError, UnicodeError) as exc:
        print(f"Migration error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
