# ClaimBot production readiness assessment

Assessment date: 14 November 2026. Target users: open-source maintainers managing contributors.

## Decision

**Not ready for an unrestricted shared SaaS launch or horizontal scaling.** A supervised
pilot can follow staging validation, using one continuously running process and one
trusted maintainer group per deployment. Keep pilot data to explicitly approved public
repositories. Do not onboard unrelated maintainers into one shared deployment yet.

Passing the tests below establishes specific local behaviors, not uptime, a supported
user count, or reliable live GitHub delivery. Changes in this assessment have not been
deployed to the live site.

## Verified test results

| Check | Result | What it establishes |
| --- | --- | --- |
| `npm test` | 106 passed, 1 skipped | SQLite suite; the PostgreSQL-specific access-control test is skipped here. |
| `npm run test:postgres` | 107 passed, none skipped | Same suite against local PostgreSQL 18.6 via PGlite and the `pg` driver. The startup-recovery fixture intentionally uses SQLite. |
| `npm run test:http` | 10 passed | Built Next.js app, development auth, six rendered pages, security header, demo seed, and timed assignment over localhost HTTP. |
| `npm run test:load` | 300 reads, zero errors | Single-process SQLite workload, 500 issues and 2,500 bids. |
| `npm run test:load:postgres` | 300 reads, zero errors | Same synthetic workload through local PGlite/`pg`, pool size 5. |
| `npm run lint` | Passed | Repository ESLint checks. |
| TypeScript `--noEmit` | Passed | Static type checking. |
| `npm run build` | Passed | Optimized Next.js build. |
| `npm audit --omit=dev --json` | Zero reported production dependency vulnerabilities | Point-in-time npm advisory lookup; not a security certification or audit of development dependencies. |

Raw load reports: [PostgreSQL](../reports/local-load-postgres.json),
[SQLite](../reports/local-load-sqlite.json). HTTP checks: [report](../reports/http-smoke.json).

### Local read workload

100 calls to `listIssues()` at each concurrency. Every call verifies all 500 issues
and their offer counts. Figures below are from one run after the lookup optimization.

| Concurrent operations | PostgreSQL p95 | PostgreSQL operations/s | Errors |
| --- | --- | --- | --- |
| 1 | 5.83 ms | 194.47 | 0 |
| 5 | 19.62 ms | 300.16 | 0 |
| 20 | 94.53 ms | 271.31 | 0 |

This is a **service-layer smoke benchmark**, not 20 concurrent browser users. It excludes
HTTP rendering, remote Supabase latency, GitHub API limits, AI, background jobs, and
multiple application instances. PGlite is PostgreSQL compiled to WebAssembly, not the
production Supabase host. Small before/after files are retained in `reports/`; one pair
of local runs is not sufficient to claim a stable percentage improvement.

The local HTTP checks exercise the actual production build in **development application
mode**, with in-memory SQLite and fake GitHub. They do not exercise real OAuth, production
cookie behavior, browser hydration, or clicks.

## Defects reproduced and fixed

The new reliability suite first reproduced eight failing behaviors, then passed after fixes.

| Defect | Resulting behavior after the fix | Regression coverage |
| --- | --- | --- |
| Health returned OK after a cached pool lost database access. | Each health check executes `SELECT 1`; outages propagate to the health route. | Injected outage after successful initialization. |
| Agent routine swallowed failures, so its API could report success. | The caller receives the failure; scheduled execution retains its error handler. | Missing GitHub access rejects the routine. |
| Malformed cookie encoding threw before route error handling. | Invalid encoding is treated as signed out. | Malformed percent-encoded cookie. |
| Removing an admin left old signed admin cookies privileged. | Page/API session readers derive the current role from configured admins. | Old cookie is denied after removing its login. Deployment settings must still reach each instance. |
| Missing webhook IDs bypassed replay protection. | Non-ping deliveries without an ID receive 400. | No issue is created without a delivery ID. |
| JSON values such as `null` crashed webhook dispatch. | Non-object top-level payloads receive 400. | Null, array, number, and string payloads. Full event-schema validation remains future work. |
| Any database unique conflict could be misreported as a duplicate delivery. | Only conflicts inserting the delivery record are acknowledged as duplicates; other conflicts surface. | Injected issue conflict rolls back the delivery record. |
| Any GitHub 422 webhook error marked a repository active. | Rejected creation is surfaced and no active repository row is inserted. | GitHub validation failure fixture. Existing manual webhooks must be inspected rather than assumed valid. |

Additional verified behavior: 25 simultaneous copies of one webhook produce one issue
and one opening comment; 20 overlapping routine calls produce one assignment and one
winning notification; a failed write rolls back and the next request can proceed.
**These concurrency tests cover one application process only.**

The documented test command previously failed on this Node/Windows setup because it
passed `tests/` as an entry point. A portable explicit-file runner now backs both suites.
Tests close their database pools. Issue-card construction now uses indexed in-memory
lookups instead of repeatedly scanning all offers and assignments for each issue.

## Remaining launch blockers

P0 means required before opening one shared hosted service to unrelated maintainers.
These findings are based on source inspection unless a test is explicitly listed above.

| Priority | Finding and evidence | Required change and acceptance test |
| --- | --- | --- |
| P0 | Global GitHub connection: `auth.connection()` selects the latest account token; `runtime.github()` uses it for every repository. `dropConnection()` clears all connections. | GitHub App installations scoped to repository/organization ownership; disconnect A must leave B operational. |
| P0 | Repository authorization is missing from reads: `membersOnly()` checks sign-in; `queries.listIssues()` returns all managed issues. Issue actions also lack a per-repository access boundary. | Define public/private visibility and workspace membership, scope every read/write/feed, and prove tenant A cannot read or mutate B by guessing IDs. Public repositories still need separate admin ownership. |
| P0 | Write serialization is only the process-local queue in `runtime.run()`. Separate Vercel instances can read the same state and make competing decisions. | Database-backed locking or partitioned durable workers, plus database invariants for one bid per user/round and one active assignment. Run two-process races for bidding, closing, release, and trust. |
| P0 | `setInterval()` in `startScheduler()` is not durable and can pause on Vercel. | A supported external scheduler enqueues due work; workers record progress, retry, and catch up after restart. Prove an overdue task runs once after a forced outage. |
| P0 | Webhook handler performs the entire rule transaction and outbound API/AI calls before responding. | Persist a validated inbox event first, acknowledge quickly, then process via a durable worker with retries, dead-letter handling, and delivery visibility. |
| P0 | `LiveGitHub.call()` logs and swallows outbound failures; the database may advance even if assignment/comment/label never reached GitHub. Conversely, a successful GitHub action can precede a later database rollback. | Transactional outbox, action IDs, retry classification/backoff, and reconciliation. Inject 401/403/429/5xx/timeouts and a crash between send and acknowledgment. State must converge without duplicate assignment decisions. |
| P1 | Unbounded issue reads, full-table bid aggregation, per-issue history loads, and a scheduler scanning all watched issues. No explicit query-index migrations. | Pagination, query-shaped indexes validated with PostgreSQL query plans, due-time batches, and page size limits. Measure with realistic history and queue backlog. |
| P1 | Per-process rate limits reset on cold starts and are not shared; signed-in write endpoints have limited abuse controls. | Shared quotas per installation/user and trusted proxy handling. Test burst load and GitHub rate-limit recovery. |
| P1 | Expiring OAuth token metadata/refresh tokens are not persisted; revocation recovery remains manual in some cases. | Prefer installation-token renewal for automation; handle OAuth expiration explicitly where OAuth remains. |
| P1 | Current sessions are stateless and logout only clears the browser cookie. | Session version/revocation strategy, key rotation procedure, and account removal/export policy. |
| P1 | Database health does not cover worker heartbeat, stalled jobs, GitHub connection health, backups, or restore. | Alerting, operational dashboard, backup policy, a witnessed restore drill, and an incident runbook. |
| P2 | Repository discovery requests only the first 100 GitHub repositories. | Bounded pagination and a search/discovery UX with completeness tests. |
| P2 | UI updates poll roughly every 20 seconds; they are not pushed live. | Measure perceived delay; add scoped SSE or a suitable subscription only if the product needs it. Keep polling as a fallback. |

GitHub recommends responding within 10 seconds and accounting for out-of-order events:
[webhook troubleshooting](https://docs.github.com/en/webhooks/testing-and-troubleshooting-webhooks/troubleshooting-webhooks).
GitHub does **not** automatically redeliver failed deliveries:
[redelivery documentation](https://docs.github.com/en/webhooks/testing-and-troubleshooting-webhooks/redelivering-webhooks).
A durable inbox must preserve rejected/failed work and support reconciliation; returning
500 alone is not a retry strategy.

GitHub Apps offer repository installation boundaries, finer permissions, and installation
tokens suited to independent maintainers:
[GitHub App vs OAuth comparison](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps).

## Recommended implementation sequence

1. Choose the pilot boundary: one maintainer group per continuously running deployment.
   Add uptime/worker monitoring, verify database backups, and finish the real GitHub
   walkthrough in `USER_TESTING_GUIDE.md` with a sandbox repository.
2. Build the durable inbox/outbox and scheduler, including recovery and reconciliation.
   Keep worker concurrency low until idempotency and locking are demonstrated.
3. Introduce GitHub App installations, workspaces, membership, and repository-scoped
   authorization. Do not expose a self-serve install path before negative isolation tests pass.
4. Add per-workspace/per-issue locking, pagination, indexes, shared limits, and retention.
5. Test the resulting architecture in staging, then invite additional maintainer groups.

Suggested processing architecture:

```text
GitHub -> signature check -> durable inbox -> quick acknowledgment
                                |
                         worker + repository lock
                                |
                    atomic state change + outbox action
                                |
                      GitHub dispatcher + reconciliation

External scheduler -> due-job queue -> same workers
Dashboard -> repository-authorized API -> paginated queries
```

Exactly-once external API effects cannot be assumed. Use at-least-once delivery,
deduplication, conditional state changes, and reconciliation.

## Staging acceptance gates before broad acquisition

The following are proposed release targets, **not measurements already achieved**:

- Two unrelated installations pass read/write/admin/feed isolation tests.
- A sandbox repo completes install -> label -> bid -> assign -> reply -> PR -> merge.
- Webhook acknowledgment p95 under 2 seconds; processing lag visible and bounded under the agreed workload.
- Dashboard reads p95 under 1.5 seconds and server-side OAuth callback p95 under 5 seconds,
  measured separately from human authorization time.
- A 30-minute authenticated HTTP load run at 10, 25, then 50 concurrent users records errors,
  p95/p99 latency, pool wait, database CPU, and worker backlog. Capacity is the highest
  workload meeting agreed thresholds, not a number inferred from local microbenchmarks.
- Two workers handle duplicate/out-of-order events and simultaneous round closure correctly.
- GitHub rate limits, database disconnects, token revocation, worker restart, and deployment
  interruption recover with no permanently lost event or hidden failed assignment.
- Browser tests cover real clicks, error/retry UI, mobile layout, keyboard access, and logout.
- A staging backup is restored and repository/job state is checked afterward.

Only after a pilot establishes an operational baseline should an availability SLO be
promised. No uptime or maximum-user claim is justified by the current tests.

## Repeat the checks

```bash
npm ci
npm run lint
npx tsc --noEmit --incremental false
npm test
npm run test:postgres
npm run test:load
npm run test:load:postgres
npm run build
npm run test:http
```

The new GitHub Actions workflow runs validation on Node 22 and 24 and uploads the local
load/HTTP reports. The workflow is added but has not been executed on GitHub in this task.
Local validation here used Node 24.14.1. The load scripts use disposable local data and do
not read `.env`; run them through the supplied commands, not against a live database.
