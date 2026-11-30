# PostgreSQL migration runner

Run these commands from the repository root with the backend dependencies
installed. Set `DATABASE_URL` for the intended Supabase PostgreSQL database
using the normal backend configuration. Use a direct or session-mode connection
with a role that can create the ledger schema and apply the migration DDL.
Do not put credentials in the command line or in source control.

## Fresh database

Start with a provisioned Supabase project: migration 001 needs the existing
`auth.users` table, `auth.uid()` function and the `vector` type from pgvector.
SQLite is not supported by this runner.

```sh
python BE/scripts/apply_migrations.py --dry-run
python BE/scripts/apply_migrations.py
```

`--dry-run` reads the database and reports recorded and proposed versions with
their SHA-256 checksums. It does not create the ledger or execute migration SQL.
It is a plan, not a test execution of the SQL. A normal run locks the target
database against other runner invocations, validates recorded history, and
applies all pending SQL and ledger writes in one transaction. If an operation
fails, no changes from that run are committed. On a rerun, matching entries in
`mediamind_migrations.schema_migrations` are skipped. A history mismatch stops
the run; restore the original migration files or investigate the target rather
than rewriting ledger rows to make them match.

Migration 008 is obsolete. It is neither executed nor recorded, even when
baselining through a later version. Migration 011 removes the historical
auto-confirm trigger and function without rewriting existing users. The
Supabase email-confirmation setting still needs to be enabled separately.

Apply migration 012 before starting the Phase 3 API against PostgreSQL. It adds
library organization fields and indexes while preserving all existing items
and source links. It does not change the owner policy.

Apply migration 013 before opening the News workspace against PostgreSQL.
It creates three new private tables and does not change existing media data.
SQLite creates these new tables on startup.

## Adopt the ledger on an existing database

If MediaMind tables already exist without recorded history, a normal run stops
instead of replaying SQL or assuming a version. The baseline is **an operator
attestation, not schema validation**; the runner only checks that the initial
MediaMind tables are present and that the ledger has no entries.

1. Confirm the database identity and take a backup. Use deployment records and
   a schema-only comparison against the expected schema from the same SQL
   files to confirm exactly which active migrations have been applied. Check
   relevant effects outside the public schema separately (for example, the
   bucket created by 009 and legacy trigger removal in 011). Do not inspect,
   alter or export existing account records as part of this procedure.
2. Identify the highest verified version in an uninterrupted active prefix.
   Ignore 008 when determining the prefix. Do not baseline if a version is
   partially applied, missing while a later version is present, or uncertain.
   Reconcile that database on a restored copy first.
3. Preview and then record the verified prefix. These examples use **009
   only as an example**; use the version verified on the target database.

   ```sh
   python BE/scripts/apply_migrations.py --dry-run --baseline-through 009
   python BE/scripts/apply_migrations.py --baseline-through 009
   ```

   Baseline mode only writes ledger metadata marked `baselined`. It does not
   execute any migration SQL or apply any pending migration.
4. Run `--dry-run` again and review the remaining versions before applying
   them in a separate normal run. Don't run old/manual migration runners
   concurrently; they do not respect the advisory lock.

New migration files must be numbered consecutively and be compatible with a
single PostgreSQL transaction: don't include `BEGIN`, `COMMIT`, `ROLLBACK` or
commands such as `CREATE INDEX CONCURRENTLY`. Do not edit or rename recorded
migration files. Checksum calculation normalizes line endings to LF so a
Windows checkout and a Linux checkout have the same checksum.

Apply migration 014 before using Automations against PostgreSQL. It adds the
private rule, run-history and notification tables and changes no existing media
or News data. SQLite creates these tables on startup.

Apply migration 015 before a release that uses human verification against
PostgreSQL. It widens the `identification_candidates.resolution_status` CHECK
to accept the `resolved` value the API writes (the original constraint rejected
it) and enables RLS with revoked grants on `evaluation_runs`. It changes no
existing media rows; rows already stored with an accepted status are unaffected.
