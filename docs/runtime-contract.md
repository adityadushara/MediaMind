# MediaMind runtime ownership and Phase 1 gate

## Decision

Next.js is the user interface. FastAPI owns new domain APIs and the persistent Python worker owns new background processing and schedules. Supabase remains the identity, PostgreSQL and private object-storage boundary. Do not build a parallel Next worker or a second library for the expansion.

The existing serving modes remain selectable. Set `NEXT_PUBLIC_API_URL` to the configured FastAPI origin for the canonical path; an empty value continues to use the in-tree Next handlers for already-supported workflows. This is not a production cutover. Keep existing APIs and IDs intact until equivalent behavior is proven. No messaging, Discord, or WhatsApp components are in scope.

## Compatibility contracts

| Route family | Contract and release check |
|---|---|
| Auth | Supabase validates interactive sessions. FastAPI uses the project's Auth user endpoint with the public/publishable key. User identity comes from the verified response, never a caller-supplied owner. Access without credentials is denied outside explicitly enabled loopback SQLite fixtures. Unavailable verification fails closed. |
| Library | List, detail, edit, and review are owner-scoped. Stats return `total`, five `by_status` counters, `needs_review`, and `unverified` across all the owner's rows, independent of preview limits. |
| Capture | The upload API retains original bytes before AI processing. Mixed batches give per-file outcomes. Retry does not bypass deduplication, and verification is independent of processing state. |
| Storage | Item deletion and unlinking preserve originals. Explicit source purge verifies ownership and removes the original before reporting success. A storage error returns 502 and retains the source record for retry. Legacy media URLs must never forward session credentials to an external origin. |
| Processing | New jobs use the persistent worker, leases, bounded retry and visible outcomes. No module uses in-request scheduling for new durable work. |
| Retrieval | Current library search and Ask Library stay available. New Intelligence requires bounded owner-scoped retrieval and server-validated saved-item references, not current recent-item caps. |

## Rollout and verification

1. Do not overwrite the local redesign or original storage. Never use the production database, mail accounts, or storage for Phase 1 testing.
2. On a disposable Supabase instance, exercise the recorded clean-install and upgrade paths. Do not replay migration 008. Verify schema, retry scheduling and email confirmation changes, and check that original files and IDs persist.
3. Create two test accounts plus an anonymous context. Verify cross-user reads, mutations, evidence and signed-media access through both API paths, then verify data and Storage policies directly using user credentials. A service-role connection alone is not an RLS test.
4. Retest a disposable original through upload, display, linked item deletion, and explicit source deletion. Confirm failure and retry never silently lose the only reference. Validate both old and current object-key layouts before changing Storage policies.
5. Run the offline frontend/backend suites, lint, typecheck, production build and desktop/mobile browser checks. Remain in Phase 1 until the real disposable Supabase acceptance checks pass. Use an approved Gemini test budget for live extraction later.

## Configuration

FastAPI uses `SUPABASE_URL` and `SUPABASE_ANON_KEY` for interactive session verification. Supply a real project URL and public/publishable key to test that path. `SUPABASE_SERVICE_ROLE_KEY` remains server-only for privileged storage work. `ENABLE_LOCAL_DEV_AUTH` defaults to false; opt in only for loopback SQLite development without hosted Supabase Auth. The optional legacy test JWT secret is only consumed in that fixture mode.

Configure explicit frontend origins with `BACKEND_CORS_ORIGINS` outside development. Do not expose the development fallback through proxies or enable it on a deployable instance. Existing media-only query authorization is transitional; replace it with resource-scoped signed URLs or authenticated media before broadening access.

Bucket-backed source purge in the Next compatibility mode needs a server-only `SUPABASE_SERVICE_ROLE_KEY`; inline originals do not. PostgreSQL and object storage do not share a transaction: if storage deletion succeeds but the database write fails, a retry can remove the remaining record, but cannot restore the bytes. Privileged media reads check the object key's owner namespace as well as database ownership. FastAPI also attempts to remove registered derivatives with verified owner-scoped keys. Old globally keyed crops are not served by privileged media endpoints or removed during purge until their ownership can be established.
