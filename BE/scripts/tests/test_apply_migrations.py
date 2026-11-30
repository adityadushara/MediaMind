from unittest.mock import MagicMock, call

import psycopg2
import pytest

from BE.scripts import apply_migrations as runner

TEST_DSN = "postgresql://unused.invalid/unused"


@pytest.fixture
def migrations(tmp_path):
    (tmp_path / "001_first.sql").write_bytes(b"CREATE TABLE migration_test (id integer);\n")
    (tmp_path / "002_second.sql").write_bytes(b"ALTER TABLE migration_test ADD COLUMN name text;\n")
    (tmp_path / "008_obsolete.sql").write_bytes(b"THIS SQL MUST NEVER RUN;\n")
    return tmp_path


@pytest.fixture
def database(monkeypatch):
    connect = MagicMock()
    conn = connect.return_value
    cur = conn.cursor.return_value.__enter__.return_value
    cur.fetchone.side_effect = [(True,), (False,)]
    cur.fetchall.return_value = []
    monkeypatch.setattr(runner.psycopg2, "connect", connect)
    return connect, conn, cur


def ledger_inserts(cur):
    return [c.args[1] for c in cur.execute.call_args_list if c.args[0].startswith("INSERT INTO ")]


def test_repository_sequence_skips_008_and_keeps_010_and_011():
    versions = [migration.version for migration in runner.load_migrations()]
    assert versions[:10] == [1, 2, 3, 4, 5, 6, 7, 9, 10, 11]


def test_checksum_is_stable_across_git_line_endings(migrations):
    first = runner.load_migrations(migrations)[0]
    (migrations / first.filename).write_bytes(first.sql.replace("\n", "\r\n").encode())
    assert runner.load_migrations(migrations)[0] == first


@pytest.mark.parametrize("extra", ["002_duplicate.sql", "004_gap.sql", "bad_name.sql"])
def test_invalid_migration_sequence_rejected_before_connect(migrations, database, extra):
    (migrations / extra).write_bytes(b"SELECT 1;")
    with pytest.raises(runner.MigrationError):
        runner.apply_migrations(TEST_DSN, directory=migrations)
    database[0].assert_not_called()


def test_fresh_run_executes_and_records_in_order(migrations, database):
    _, conn, cur = database
    files = runner.load_migrations(migrations)
    report = runner.apply_migrations(TEST_DSN, directory=migrations)
    assert report[0].startswith("applied 001_first.sql")
    assert report[1].startswith("applied 002_second.sql")
    assert report[2].startswith("skipped 008")
    assert ledger_inserts(cur) == [(m.version, m.filename, m.checksum, "applied") for m in files]
    statements = [c.args[0] for c in cur.execute.call_args_list]
    assert "pg_try_advisory_xact_lock" in statements[1]
    assert statements[-4] == files[0].sql
    assert statements[-2] == files[1].sql
    assert "THIS SQL MUST NEVER RUN;" not in "".join(statements)
    conn.set_session.assert_called_once_with(isolation_level="READ COMMITTED", readonly=False, autocommit=False)
    conn.__exit__.assert_called_once_with(None, None, None)
    conn.close.assert_called_once_with()


def test_rerun_validates_and_skips_recorded_migrations(migrations, database):
    _, _, cur = database
    files = runner.load_migrations(migrations)
    cur.fetchone.side_effect = [(True,), (True,)]
    cur.fetchall.return_value = [(m.version, m.filename, m.checksum, "applied") for m in files]
    report = runner.apply_migrations(TEST_DSN, directory=migrations)
    assert report[0].startswith("already applied 001")
    assert report[1].startswith("already applied 002")
    assert not ledger_inserts(cur)
    assert cur.execute.call_count == 4


@pytest.mark.parametrize("drift", ["checksum", "filename", "gap", "newer"])
def test_ledger_drift_stops_before_writes(migrations, database, drift):
    _, _, cur = database
    first, second = runner.load_migrations(migrations)
    cur.fetchone.side_effect = [(True,), (True,)]
    rows = [(first.version, first.filename, first.checksum, "applied")]
    if drift == "checksum":
        rows[0] = (first.version, first.filename, "0" * 64, "applied")
    elif drift == "filename":
        rows[0] = (first.version, "001_renamed.sql", first.checksum, "applied")
    elif drift == "gap":
        rows[0] = (second.version, second.filename, second.checksum, "applied")
    else:
        rows += [(second.version, second.filename, second.checksum, "applied"),
                 (3, "003_later.sql", "0" * 64, "applied")]
    cur.fetchall.return_value = rows
    with pytest.raises(runner.MigrationError, match="ledger|Ledger"):
        runner.apply_migrations(TEST_DSN, directory=migrations)
    assert not ledger_inserts(cur)
    assert cur.execute.call_count == 4


def test_lock_contention_does_not_inspect_or_write_database(migrations, database):
    _, _, cur = database
    cur.fetchone.side_effect = [(False,)]
    with pytest.raises(runner.MigrationError, match="holds the database lock"):
        runner.apply_migrations(TEST_DSN, directory=migrations)
    assert cur.execute.call_count == 2


def test_existing_tables_are_never_implicitly_baselined(migrations, database):
    _, _, cur = database
    cur.fetchall.return_value = [("profiles",)]
    with pytest.raises(runner.MigrationError, match="explicit baseline"):
        runner.apply_migrations(TEST_DSN, directory=migrations)
    assert not ledger_inserts(cur)
    assert cur.execute.call_count == 4


@pytest.mark.parametrize("dry_run", [True, False])
def test_explicit_baseline_only_records_verified_prefix(migrations, database, dry_run):
    _, conn, cur = database
    cur.fetchall.return_value = [(name,) for name in runner.INITIAL_TABLES]
    first, second = runner.load_migrations(migrations)
    report = runner.apply_migrations(TEST_DSN, directory=migrations, baseline_through=1, dry_run=dry_run)
    assert call(first.sql) not in cur.execute.call_args_list
    assert call(second.sql) not in cur.execute.call_args_list
    assert report[1].startswith("pending 002")
    if dry_run:
        assert not ledger_inserts(cur)
        assert report[0].startswith("would baseline 001")
        assert cur.execute.call_count == 4
    else:
        assert ledger_inserts(cur) == [(first.version, first.filename, first.checksum, "baselined")]
        assert report[0].startswith("baselined 001")
    conn.set_session.assert_called_once_with(
        isolation_level="READ COMMITTED", readonly=dry_run, autocommit=False,
    )


def test_cannot_baseline_empty_database(migrations, database):
    _, _, cur = database
    with pytest.raises(runner.MigrationError, match="initial MediaMind tables are missing"):
        runner.apply_migrations(TEST_DSN, directory=migrations, baseline_through=1)
    assert cur.execute.call_count == 4


def test_cannot_baseline_already_tracked_database(migrations, database):
    _, _, cur = database
    first = runner.load_migrations(migrations)[0]
    cur.fetchone.side_effect = [(True,), (True,)]
    cur.fetchall.return_value = [(first.version, first.filename, first.checksum, "applied")]
    with pytest.raises(runner.MigrationError, match="cannot replace or extend recorded"):
        runner.apply_migrations(TEST_DSN, directory=migrations, baseline_through=2)
    assert cur.execute.call_count == 4


def test_cannot_baseline_obsolete_version(migrations, database):
    with pytest.raises(runner.MigrationError, match="008 is not an active migration"):
        runner.apply_migrations(TEST_DSN, directory=migrations, baseline_through=8)
    database[0].assert_not_called()


@pytest.mark.parametrize("legacy", [False, True])
def test_dry_run_reports_without_initializing_ledger(migrations, database, legacy):
    _, conn, cur = database
    if legacy:
        cur.fetchall.return_value = [("profiles",)]
    report = runner.apply_migrations(TEST_DSN, directory=migrations, dry_run=True)
    if legacy:
        assert "nothing was replayed" in report[0]
        assert report[1].startswith("untracked 001")
    else:
        assert report[0].startswith("would apply 001")
    assert cur.execute.call_count == 4
    conn.set_session.assert_called_once_with(isolation_level="READ COMMITTED", readonly=True, autocommit=False)


def test_existing_object_error_is_not_suppressed_and_transaction_exits_on_error(migrations, database):
    _, conn, cur = database
    first, second = runner.load_migrations(migrations)
    failure = psycopg2.errors.DuplicateTable("resource already exists")

    def execute(statement, parameters=None):
        if statement == second.sql:
            raise failure

    cur.execute.side_effect = execute
    with pytest.raises(runner.MigrationError, match="process migration 002_second.sql"):
        runner.apply_migrations(TEST_DSN, directory=migrations)
    assert ledger_inserts(cur) == [(first.version, first.filename, first.checksum, "applied")]
    assert conn.__exit__.call_args.args[:2] == (type(failure), failure)
    conn.close.assert_called_once_with()
