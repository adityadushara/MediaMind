# Acceptance audit — Phase 7

Date: 2026-11-30. Scope: the personal, local-first MediaMind website and backend
as they exist in the working tree (uncommitted). This file records what was
verified, the deploy prerequisites, and the known limitations. It makes no
accuracy claim for live AI output: no live Gemini call was made.

## Verdict

All four suites pass on the final state of the tree:

| Check | Result |
| --- | --- |
| Backend tests (pytest, SQLite) | 324 passed, 2 skipped |
| Migration runner tests | 21 passed |
| Frontend tests (vitest, jsdom) | 168 passed, 2 skipped |
| Frontend lint, `tsc --noEmit`, production build | clean |
| Real disposable PostgreSQL (Supabase Auth + Storage) | acceptance harness passed; fixtures removed |
| Responsive browser sweep | 3 public, 10 desktop, 10 mobile routes; 0 console errors; no horizontal overflow |

A real scheduled automation fired once through the persistent worker during the
browser sweep and its notification arrived; pause then stopped the next run.

## What the hosted audit covered

The harness (`phase7-hosted.py` in the audit scratch directory) runs against a
disposable Supabase project with two real accounts and an anonymous context, and
never touches the configured MediaMind project:

- 14 protected routes reject anonymous calls with 401; the API surface outside
  development does not expose `/docs`, `/redoc` or `/openapi.json`.
- Library: creation, organization fields (tags, collections, favorite,
  archive), 22-row pagination with a limit of 20, stats totals, foreign reads
  and mutations rejected with 404.
- Storage: a real screenshot upload keeps the exact SHA-256, deduplicates a
  second identical upload, links to an item, and serves the owner a 15-minute
  signed URL that returns the original bytes byte-for-byte. The public object
  URL of the same object is rejected. Deleting the item keeps the asset.
- Intelligence: an ask retrieves only the owner's verified evidence; a foreign
  account and an unsupported question get `insufficient_evidence`.
- News: fixture feed refresh deduplicates, attributes and stores provenance;
  foreign accounts see nothing; briefings keep their citation snapshot;
  `Cache-Control: private, no-store` is set.
- Automations: an Asia/Calcutta daily rule fired exactly once in the PostgreSQL
  scheduler, recorded a run, and produced a notification; a foreign account
  cannot read the rule's history.
- Settings and data controls persist preferences and delete briefings, cached
  articles and notifications for the owner only.
- After account removal and purge, every application table and the private
  bucket are empty. Note: deleting an `auth.users` row does **not** cascade to
  media rows (no account-deletion endpoint exists); the audit purge was done
  explicitly by the harness.

## Deploy prerequisites

1. Supabase project with Auth, PostgreSQL (pgvector) and private storage; run
   `python BE/scripts/apply_migrations.py` (see `migration-runner.md`) to apply
   migrations 001–015 in one transaction each.
2. Backend environment: `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`,
   `ENVIRONMENT=production`; optional `GEMINI_API_KEY` for opt-in AI. See
   `BE/.env.example`. Never expose the service role key.
3. Run the API and persistent worker with `python BE/run.py`. Scheduled rules
   need the worker process running; the API alone never executes a schedule.
4. Frontend: `NEXT_PUBLIC_API_URL` pointed at the FastAPI origin for the full
   workspace (Intelligence, News, Automations and Settings are FastAPI-only);
   without it the Next compatibility mode serves the original workflows.

## Known limitations

Found by the independent audit and accepted for this milestone, each with its
recommended fix:

- **Next error passthrough (medium)**: legacy Next route handlers return raw
  PostgREST/PostgreSQL error text in some failure branches (about 24 sites,
  e.g. `library/route.ts:100`). Map `PostgrestError.code` to fixed messages.
- **Token in query string (low)**: media routes accept the access token as
  `?token=` for legacy image rendering; it can land in logs and history.
  Replace with short-lived single-use media grants.
- **Rate limits are per process (medium)**: the new limiter bounds AI, capture
  and upload abuse per account per process, but a multi-process deployment
  would need a shared store.
- **Capture fairness (low)**: the URL capture semaphore is global; four
  concurrent captures can briefly 429 other users.
- **Account deletion (medium)**: there is no account-deletion endpoint;
  removing an `auth.users` row leaves media rows and storage objects behind,
  so tenant deletion must be an explicit operator step.
- **Live AI unmeasured**: Gemini adapter behavior is verified with mocks and
  fixtures only; live quality, latency and cost are unknown.
- **Coverage is two publishers**: NASA and NSF only; either can return no
  eligible headlines for a period. Coverage grows only as sources are vetted.
- **Naive model timestamps (low)**: older ORM columns use naive `DateTime`
  where PostgreSQL uses `TIMESTAMPTZ`; current code normalizes, but new
  Python-side comparisons must use the `utc()` helpers.
- **Migration 008 residue (informational)**: accounts confirmed while 008 was
  active never proved mailbox ownership; re-verify out-of-band if any exist.

## Fixed during this audit

- PostgreSQL rejected the `resolved` resolution status written by every
  accept/verify path (migration 015 widens the CHECK) — this had broken human
  verification on any deployed database.
- `evaluation_runs` had no RLS or grant revocation.
- `accept-all` could flip another account's processing job status.
- Health endpoints and the storage adapter leaked backend, provider and
  infrastructure error text in responses and logs; signed-URL failure fell
  back to a public object URL.
- The synchronous Gemini call ran on the RAG event loop.
- AI-provided `direct_url` values were persisted and rendered without a
  scheme check; oversized images could decode unbounded on the Next path.

## Next milestone

The approved roadmap ends at Phase 7. Candidate follow-ups: persistent user
account self-service deletion, an owner-facing audit log of scheduled runs and
data deletions, semantic (pgvector) retrieval for Intelligence once a labelled
dataset exists, and live Gemini evaluation when a test budget is approved.

## Production-readiness sweep (2026-11-30)

Run against the production build (`next build && next start`), the FastAPI API
and the persistent worker, with two accounts and fixture data.

**Fixed in this sweep**

- Sign-out left the previous account's cached API data in memory and did not
  leave the protected page; it now clears the response cache and redirects.
- Batch upload posted every file in one request, so a large screenshot could
  fail the whole batch at the platform body limit; uploads now go one file per
  request and report per-file outcomes.
- A revoked or expired token produced endless "Couldn't load" retries; a 401
  now signs the user out once so the route guard takes over.
- A job whose background run never started stayed "queued" forever; stale
  queued jobs are now recovered and retry accepts queued rows.
- A failed bucket upload silently wrote a multi-megabyte base64 original into
  PostgreSQL; it now fails with a retryable message, and a missing-bucket
  cache expires after 60 seconds.
- The Next worker claimed jobs without a status guard, so a job could be
  processed twice; the claim is now conditional on `queued`.
- The extraction worker marked every identified item "verified" regardless of
  confidence; it now marks confident matches `auto_accepted` and weaker ones
  `needs_review`, so uncertain matches reach the review queue.
- 5xx handlers in the Next API returned raw PostgREST/PostgreSQL text; they now
  return fixed messages and log the code.
- Security headers (nosniff, frame denial, referrer policy, HSTS) are set; the
  public health payload no longer lists bucket, model or migration names;
  `robots.txt` excludes private routes; Docker build args carry the
  `NEXT_PUBLIC_*` values that the bundler inlines.

**Verified**

| Check | Result |
| --- | --- |
| Anonymous 401 on 11 API routes, forged token rejected | pass |
| Cross-account read, patch and delete of an item | 404 each |
| Oversized upload and a 21-file batch | 413 each |
| AI rate limit per account | 30 allowed, then 429; other account unaffected |
| Security headers, robots.txt, trimmed health payload | pass |
| Client bundle scan for Gemini, service-role and JWT secrets | none found |
| Sign-up → note capture → PDF import → ask → compare → news refresh, save, briefing → scheduled run → notification → settings → sign-out | pass |
| Upload → worker extraction → review confirm → metadata edit → favorite → search → sources | pass |

**Remaining limitations** are the ones listed above, minus the fixed items.
The RAG and capture paths still depend on a single AI provider, rate limits are
per process, and no live Gemini call was made in this sweep.
