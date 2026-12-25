# ClaimBot production readiness

Assessed 25 December 2026. Replaces the assessment of 14 November 2026.

## Decision

**Ready for production for one maintainer group per deployment, on public repositories**, once
the go-live steps below are done. **Not ready as a shared service for unrelated maintainers**:
everyone who signs in sees the whole board, and there is one GitHub connection per deployment.

Not tested: the live site, real GitHub (OAuth, webhooks, permissions), real Groq answers, and
remote Supabase latency. Step 5 below covers the first two.

## Go-live steps

1. Back up the database. The first start applies schema steps 4 and 5; step 5 removes duplicate
   offers and ends duplicate holders, if there are any, before adding unique indexes.
2. In the host's production environment set `APP_ENV=production` and everything it requires
   (the server refuses to start otherwise), plus `ADMIN_TOKEN`.
3. On Vercel, turn on the scheduler ([deployment guide](DEPLOYMENT.md#database-connections-on-vercel)).
4. Point an uptime monitor at `/api/health`: alert on a status other than 200, and on
   `"agent":"late"`.
5. On a sandbox repository, walk label → claim → award → reply → PR → merge
   (`USER_TESTING_GUIDE.md`), and check that the admin page shows no GitHub delivery problems.

## What is tested

| Command | Covers |
|---|---|
| `npm test`, `npm run test:postgres` | rules, API, sign-in, hardening, on SQLite and PostgreSQL |
| `npm run test:race` | 4 processes on one PostgreSQL: no duplicate rounds, holders or GitHub calls |
| `npm run test:prod` | the build in production mode: permissions, webhooks, outage and crash recovery, hostile input, short load |
| `npm run test:browser` | real clicks in Chrome, phone width, serious WCAG A/AA violations on 13 pages |
| `npm run test:http`, `test:load`, `test:load:postgres` | page rendering, board query speed |

CI runs all of these except `test:load`. Load figures in `reports/` come from one developer
machine and are not a capacity claim.

## Earlier blockers

| Was | Now |
|---|---|
| Competing decisions between instances | PostgreSQL advisory lock per change, plus unique indexes |
| Webhooks lost when handling failed | Saved first, answered at once, retried for hours |
| GitHub failures logged and forgotten | Outbox: sent after commit, in order, retried; refusals shown to admins |
| Timer sleeps on Vercel | External scheduler workflow; visits and webhooks also trigger it; health reports `late` |
| One failing issue stopped the whole routine | One short transaction per issue |
| Private issues visible to every signed-in user | Private repositories refused unless `ALLOW_PRIVATE_REPOS=true` |
| Missing indexes, first 100 repositories only | Indexes added; up to 1,000 repositories listed |

## Known limits

- Shared hosting for unrelated maintainers needs a GitHub App and per-repository access rules.
- A repository made private after its issues joined the board stays visible until removed.
- If the database is down when GitHub sends an event, that event is lost unless you press
  *Redeliver* in the repository's webhook settings.
- GitHub calls are "at least once": a crash at the wrong moment can repeat a comment.
- AI calls run inside the board's lock (at most 6 seconds each). Fine for a team, not for
  hundreds of busy repositories.
- Rate limits are counted per instance. Sessions last 7 days and cannot be revoked one by one;
  changing `SESSION_SECRET` signs everyone out.
- The board and the timeline load in full; add paging before thousands of issues.
