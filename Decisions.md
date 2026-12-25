# Decisions

Why ClaimBot is built the way it is. Each entry says what was decided, why, and what it
costs. When a decision changes, update its entry rather than adding a contradicting one.

Contents: [Product rules](#product-rules) · [The AI agent](#the-ai-agent) ·
[Server](#server) · [Database](#database) · [GitHub integration](#github-integration) ·
[Frontend](#frontend) · [Design](#design) · [Known limits](#known-limits)

---

## Product rules

### 1. Issues are assigned by sealed bidding, not first come first served

**Decision.** A maintainer adds the `help wanted` label. Contributors comment
`/claim <time>` (for example `/claim 3 days`, optionally followed by a pitch). Offers are
collected for `BIDDING_WINDOW_HOURS` (48). One offer per person per round, and a second
`/claim` in the same round is refused.

**Why.** "First to comment wins" rewards whoever refreshes GitHub fastest, not whoever is
most likely to finish. A window gives everyone in every timezone a fair chance, and one
sealed offer per person stops people undercutting each other in a race.

**Cost.** An issue waits up to 48 hours before anyone starts. Maintainers can shorten the
window in `.env`.

### 2. The winner is chosen by a published score

```
score = 0.60 × trust + 0.25 × speed + 0.15 × load
speed = 48 / (48 + promised_hours)        0.5 for a 48h promise, never reaches 0
load  = 1 − active_issues / 3             1.0 when free, 0.0 at the limit
```

**Decision.** Weights live in `.env` (`WEIGHT_TRUST`, `WEIGHT_SPEED`, `WEIGHT_LOAD`). The
full score table is posted as a comment on the issue when the round closes.

**Why.**
- **Trust dominates** because the problem being solved is people not finishing. A fast
  promise from someone who often disappears is worth less than a slower one from someone
  reliable.
- **Speed uses `ref / (ref + hours)`, not a straight line,** so 2 days versus 3 matters
  more than 20 versus 21, and a very long promise still scores above zero.
- **Load spreads work** around instead of piling it onto the same few people.
- **Publishing the table** makes the decision auditable. Nobody has to trust the bot.

**Tie break.** On an exact tie the earlier offer wins. That is the only place bidding
early helps.

### 3. Some offers can never win

An offer is marked ineligible, with the reason stored and shown, when the bidder:
- already holds `MAX_ACTIVE_ISSUES` (3) issues, or
- promised more than `MAX_CLAIM_DAYS` (30), or
- already failed this same issue (withdrew or went quiet) since it was last labelled.

If no eligible offer exists, the round stays open for another window.

### 4. Trust is a moving average, starting at 0.5

**Decision.** After each finished assignment, trust moves `TRUST_ALPHA` (30%) of the way
towards a target:

| Outcome | Target | Meaning |
|---|---|---|
| on time | 1.0 | PR handed in before the deadline and merged |
| late | 0.7 | merged, but handed in after the deadline |
| withdrew | 0.35 | said "I can't" or `/unclaim` |
| abandoned | 0.0 | went silent and was released |
| cancelled | no change | the issue went away, not the person's fault |

**Why.**
- **A moving average forgets,** so trust reflects how someone behaves now. With a plain
  success rate, one disappearance after 50 good jobs would barely register.
- **Starting at 0.5** gives newcomers a real chance without letting them outrank people
  with a proven record.
- **Withdrawing costs far less than vanishing,** because an honest hand-back is exactly the
  behaviour we want to encourage.

### 5. Issues that were already assigned are adopted, not re-auctioned

**Decision.** If the issue already has an assignee when the label is added, ClaimBot keeps
them, gives them an `ADOPT_DEADLINE_DAYS` (7) deadline, and starts checking in. It does not
re-assign on GitHub because they are already assigned.

**Why.** This is the original problem: issues assigned months ago to someone who went
quiet. Taking the issue away on day one would be rude to people who are still working;
checking in first is fair and still unblocks silent ones within days.

### 6. Status is mirrored to GitHub as labels

**Decision.** Every status change swaps a label such as `claimbot: bidding`,
`claimbot: in progress`, `claimbot: stalled`. The prefix is `STATUS_LABEL_PREFIX`, and
`SYNC_STATUS_LABELS=false` turns it off.

**Why.** Most people never open the dashboard. The issue list on GitHub should tell the
truth by itself, and labels are filterable.

**Statuses:** bidding, assigned, in progress, blocked, stalled, in review, done,
needs maintainer, cancelled. See [Flow.md](Flow.md#1-the-life-of-an-issue).

### 7. Check-in timing

| Rule | Value | Why |
|---|---|---|
| First check-in | the sooner of 24h or half the promise | a 1 day promise should not wait a full day for the first question |
| Then every | `CHECKIN_EVERY_HOURS` (24) | often enough to notice silence, rare enough not to nag |
| Blocked | next check-in after 12h | stuck people need help sooner |
| No reply for | `REPLY_GRACE_HOURS` (24) → **stalled** plus one warning | a single, kind warning before anything happens |
| No reply for | 2 × grace (48h) → **released** | silence has a clear, known price |
| Deadline passes | the agent asks once and the same grace clock applies | |

**Decision.** A vague reply ("hmm") gets a clarifying question but **does not reset the
silence clock**. "Still working" after the deadline, with no PR, is treated as a request
for more time.

**Why.** Without these two rules, a string of vague comments or a cheerful "still on it"
could hold an issue forever, which is the exact problem being solved.

### 8. Extensions: one, and never longer than the original promise

**Decision.** `MAX_EXTENSIONS` (1). The extra time is what the person asked for (24 hours if
they gave no number), capped at the original promise (minimum 24h). Asking again after the
extension is used releases the issue as *withdrew*.

**Why.** Without the cap, "3 days" could quietly become "3 months" through one generous
reply.

### 9. A pull request stops the clock

- **Ready PR** from the holder that says `Fixes #N` → **in review**, deadline paused,
  `handed_in_at` recorded. On time means `handed_in_at ≤ due_at`.
- **Draft PR** counts as a sign of life (moves to *in progress*, clears the silence clock)
  but does **not** pause the deadline. Otherwise a one-line draft would freeze an issue.
- **Changes requested** → back to *in progress*, and the deadline is pushed out to at
  least one grace period from now. Handing in with an hour to spare should not leave an
  hour to address review comments.
- **New commits** after a review → back to *in review*.
- **Closed without merge** → the holder keeps the issue and the clock resumes.
- **Issue closed while in review** → ignored until the PR event arrives, because GitHub
  may send "issue closed" (from `Fixes #N`) before "PR merged", and the holder must still
  get credit.

### 10. After three failures, a human decides

**Decision.** When `MAX_FAILURES` (3) holders have withdrawn or been released, the issue
moves to **needs maintainer** and ClaimBot stops. Adding the label again starts a fresh
cycle: earlier failures no longer count (tracked by `Issue.firstRound`).

**Why.** Three failures usually means the issue is badly scoped, not that three people
were bad. Re-auctioning forever would burn contributors' trust on a broken task.

### 11. Removing the label only cancels an open round

**Why.** Maintainers often remove `help wanted` once someone holds the issue. That should
not take the issue away from them.

### 12. Who may bid is a setting

`CLAIMERS=anyone` (default) or `collaborators`, which checks GitHub's collaborator endpoint
before accepting an offer. Open source projects usually want anyone; company repositories
usually do not.

---

## The AI agent

### 13. The AI only interprets; plain code decides

**Decision.** The agent does exactly two things:
1. `ask(situation)` writes a short, friendly check-in.
2. `understand(situation, reply)` returns a verdict: working, blocked, needs time,
   giving up or unclear, plus the reply to post and any extra hours asked for.

Every consequence (status change, extension, release, trust) is ordinary TypeScript in
`src/server/services/checkins.ts`, covered by tests.

**Why.** Rules people argue about must be readable and testable without a network. The
model's job is the part code is bad at: reading "honestly the settings refactor ate my
week, could I get till Friday?" correctly.

### 14. OpenAI GPT-OSS on Groq, called with plain fetch

**Decision.** `src/server/ai/groq.ts` posts to Groq's OpenAI-compatible chat completions
endpoint using the server-side `GROQ_API_KEY`. `GROQ_MODEL` defaults to
`openai/gpt-oss-120b`. Requests have a 30-second timeout and return only the final
answer, with a low reasoning effort and a token budget that includes reasoning.

**Why.** Groq offers GPT-OSS on its free plan with rate limits. Plain fetch keeps
this integration small and adds no SDK dependency or Azure login requirement.

**Cost.** A Groq account and API key are required. Free-plan limits apply; paid-plan
usage is billed by Groq. Failed requests, including rate limits, use the keyword fallback.

### 15. The bot never depends on the AI being up

**Decision.** Keyword rules (`src/server/ai/fallback.ts`) take over when `LLM_ENABLED=false`, when no
API key is set, when a call fails, or when the model returns invalid JSON twice. The
model's JSON is checked field by field (`parseDecision()` in `agent.ts`), with one retry that tells it what
was wrong.

**Why.** A check-in system that stops when an API is down recreates the original problem.

**Visible.** Every reply on the timeline is tagged `AI: needs time` or `rules: needs time`,
so you can always see which path decided.

### 16. The agent sees only what it needs

The `Situation` handed to the model contains the issue title and description, the promise,
time elapsed and left, extensions used, the status, and the last eight messages of this
assignment. No other people's data, no database objects.

---

## Server

### 17. One Next.js app: pages, API routes and the agent in one process

**Decision.** Everything that is not UI lives in `src/server/`, written as plain TypeScript
functions that receive a `Bot` object (store, GitHub client, agent, clock, settings), split
by concern: `board.ts` (GitHub events), `market.ts` (bidding and award), `checkins.ts`
(the agent's routine). Route handlers under `src/app/api/` only read the request and call
one of those functions. Server pages call `src/server/queries.ts` directly instead of making
an HTTP request to themselves.

**Why.** One language, one install, one process to run and deploy. The old split (FastAPI
on 8787, Next.js on 3000) needed two terminals, CORS and an API URL setting. Keeping the
rules out of `src/app/` means they never import React or Next.js, so `node --test` runs
them directly from the `.ts` files, with no build step.

**Cost.** Server code imports with explicit `.ts` extensions and avoids TypeScript-only
syntax (`enum`, constructor parameter properties), because Node runs it by stripping types.

### 18. One clock, and nothing else asks what time it is

**Decision.** Rules call `bot.now()`, never `Date.now()`. Times are milliseconds since 1970
(UTC) everywhere, including the database. In simulate mode the clock can be pushed forward;
the simulator advances **one hour at a time**, running the agent's routine after each hour.

**Why.** It makes a week of behaviour testable in milliseconds and demonstrable in a
minute. Stepping hourly means "asked → warned → released" are separate, visible moves
instead of collapsing into one jump. Plain numbers mean no timezone conversion anywhere.

### 19. A background tick, started by instrumentation.ts

**Decision.** `src/instrumentation.ts` (Next.js calls `register()` once at server start)
starts a timer that runs `checkins.tick()` every `TICK_SECONDS` (60). The tick is
idempotent. Shared state (clock, timer, lock, database) lives on `globalThis`, so the dev
server's hot reloads never create a second timer or a second database pool.

**Why.** A silent holder sends no webhooks. Without a timer, silence would never be
noticed, which is the whole problem.

**Cost.** The app must run as a long-lived Node server (`next start`, a VM, App Service,
a container). On serverless hosting the timer would not survive between requests; there,
call `POST /api/admin/tick` from a scheduler instead.

### 20. One writer at a time, and a store that saves only what changed

**Decision.** Every write (webhook, simulator action, tick) goes through `runtime.run()`,
which queues it behind the previous one and wraps it in one database transaction. Inside,
`store.ts` loads an issue with its bids, holders and timeline as plain objects; the rules
change those objects; `flush()` compares each row with how it was loaded and writes only
the changed ones (INSERT for new rows, UPDATE for changed ones).

**Why.** A webhook and the tick could otherwise both close the same round. A promise queue
orders the calls in one process, and a PostgreSQL advisory lock orders the processes. The store lets the rules read like
ordinary code (`a.waitingSince = null`) without an ORM, which would mean more packages and
more concepts to learn.

**Cost.** The whole board changes one step at a time. A slow Groq call (at most 6s) holds it.

Calls to GitHub are not made in here: they are saved in `github_outbox` with the change and
sent after the commit (`github/outbox.ts`), so a rollback sends nothing and an outage loses nothing.

### 21. Every bot message goes through `say()`

**Why.** `say()` posts to GitHub **and** writes a timeline event in the same step, so the
dashboard and the issue thread can never disagree. Wording lives in `src/server/core/messages.ts`,
so the tone can change without touching a rule.

---

## Database

### 22. MySQL in production, SQLite locally and in tests

> **Superseded by 38:** production now runs on Supabase (PostgreSQL). MySQL still works outside production.

**Decision.** `DATABASE_URL=mysql://…` uses MySQL 8 through `mysql2`. When it is empty, the
app uses a local SQLite file (`claimbot.db`) through `node:sqlite`, which is built into
Node, so the project runs with no database server at all. The tests use in-memory SQLite.
The old Python style URL (`mysql+pymysql://…`) is accepted too.

Choices that keep one set of SQL working on both:
- **Times are BIGINT milliseconds,** so no `DATETIME` timezone handling exists.
- **`DOUBLE`, not `FLOAT`,** for scores and trust (MySQL's `FLOAT` is single precision).
- **`?` placeholders and `LOWER(login) = ?`** everywhere; logins are case-insensitive.
- **No reserved words as columns:** `load_score`, `trust_before`, `trust_after`.
- **`utf8mb4`,** so names and comments with any character, including emoji, survive.
- **`mysql2` pinned to 3.11.5,** because the proxy's npm cache could not resolve the newest
  release's dependencies.

### 23. `CREATE TABLE IF NOT EXISTS` instead of migrations, for now

> **Superseded:** numbered migrations now exist (`MIGRATIONS` in `src/server/schema.ts`, `npm run migrate`); each database records the steps it has run.

**Why.** The schema is still moving. `src/server/schema.ts` creates missing tables on first
use. It never alters an existing table, so add a small migrations step before real data
matters.

### 24. Scores are stored on the bid

**Why.** Recomputing later would use today's trust, not the trust at the time of the
award. Storing trust, speed, load, total, eligibility and the reason keeps every past
decision explainable exactly as it was made.

---

## GitHub integration

### 25. Webhooks are verified and de-duplicated

- **HMAC check.** `X-Hub-Signature-256` is checked against `GITHUB_WEBHOOK_SECRET` over the
  raw body. With no secret configured, requests are accepted. That is for local
  development only.
- **De-duplication.** The `X-GitHub-Delivery` id is inserted first, in the same
  transaction. A retried delivery fails on the unique key before it can place the same bid
  twice.

### 26. GitHub API failures are logged, not raised

**Why.** If a GitHub call raised, the transaction would roll back and the next tick would
post the same comment again: one broken permission would become a comment every minute.

**Cost.** The dashboard can show an action that failed on GitHub. The log says so.

### 27. The simulator is a fake GitHub, not a separate code path

**Decision.** Simulator buttons build payloads shaped exactly like GitHub's webhooks and
pass them through the same `dispatch()`. `FakeGitHub` records every call and the GitHub
log page shows them.

**Why.** What you see in the simulator is what would happen on a real repository.

---

## Frontend

### 28. Next.js 16.3.6, pinned

> **Superseded:** upgraded to Next.js 16.4.5, which fixes critical security advisories in 16.3.x. It installed cleanly through the proxy.

**Why.** Installing 16.4.2 through the corporate proxy produced a package with 85 missing
`.js` files. 16.3.6 was already in the npm cache and known to work on this machine.

### 29. Server components read, client components act

**Decision.** Pages are server components marked `dynamic = "force-dynamic"` that read
the database on every request through `src/server/queries.ts`. The few interactive pieces
(simulator, navigation, home page motion) are client components that POST to this app's
own `/api/…` routes and then call `router.refresh()`. The dashboard refreshes itself every
20 seconds while the tab is visible. All shapes live in `src/lib/types.ts`, shared by the
server and the browser.

**Why.** No client state library, no stale caches, no API URL to configure: the database is
the single source of truth.

### 30. Home page at `/`, dashboard at `/board`

**Decision.** Route groups: `app/page.tsx` is the public home page with its own floating
navigation; `app/(app)/` holds the dashboard with the dark header and simulator bar.

**Why.** A visitor needs the argument (problem, how it works, questions) before the
tools. The home page renders even when the backend is down, falling back to the default
rules.

### 31. No UI component library

**Why.** The interface is small, and Tailwind plus a handful of shared classes (`.btn`,
`.card`, `.chip`) keeps every style visible in one place for someone learning. Native
`<details>` is used for the FAQ, so it works with the keyboard and without JavaScript.

---

## Design

### 32. Motion is CSS first, with no animation libraries

**Decision.** CSS transitions and keyframes, `IntersectionObserver` for scroll reveals,
and a little `requestAnimationFrame` for the hero window's tilt. No GSAP, Lenis or
Three.js.

**Why.** CSS animations run off the main thread, the code stays readable, and installing
packages through the proxy has broken `node_modules` before.

**Rules followed:**
- Durations under 300ms for UI, with custom ease-out curves.
- Only `transform` and `opacity` are animated.
- Dashboard motion is subtle because it is seen many times a day. The home page, seen
  rarely, gets the richer moments.
- Every animation has a reduced-motion version that shows the final state.

### 33. Warm palette by redefining the grey scale

> **Superseded by 37:** the app now uses GitHub's Primer colours.

**Decision.** The palette `#F9F8F6 · #EFE9E3 · #D9CFC7 · #C9B59C` replaces Tailwind's
`zinc` scale in `globals.css`. The darker steps continue the same warm hue, and the accent
is a bronze derived from `#C9B59C`. Status colours (green done, orange stalled and so on)
are kept, because they carry meaning.

**Why.** One change in one file restyles every page, and existing class names keep working.

**Checked.** Body text is about 5.2:1 and white on the primary button about 5.1:1, above
the 4.5:1 minimum. The faintest grey (timestamps) is about 3.1:1, so it is only used for
secondary details.

### 34. Geist, served from the repository

> **Superseded:** Geist now loads from Google Fonts in the browser (see `src/app/layout.tsx`), with the system font as the fallback; the font files are no longer in the repository.

**Why.** A distinct typeface instead of the system default, and no request to Google
Fonts at build time, which matters behind the proxy. Both are variable fonts under the SIL
Open Font Licence.

### 35. The home page only claims what is true

**Decision.** No testimonials, logo walls or invented statistics. The hero shows the real
product UI; every number comes from `/api/rules`; FAQ answers describe what the code does
today. The demo cast uses initials avatars, as the product does, rather than photos of
fictional people.

**Why.** A tool that asks for trust should not open with made-up proof.

---

### 36. One switch, APP_ENV; production signs in with GitHub OAuth

**Decision.** `APP_ENV=development` gives a fake GitHub, the simulator and test users to sign
in as (`maintainer` is the admin). `APP_ENV=production` gives real GitHub and "Sign in with
GitHub" through an OAuth App. Consent comes in two levels: everyone grants only
`read:user`; an admin presses **Connect GitHub** once and grants `repo admin:repo_hook`. That
admin's token, stored AES-256-GCM encrypted, is ClaimBot's access to GitHub, and the admin
page uses it to create each repository's webhook. Sessions are a signed cookie (HMAC),
with no session table. Production refuses webhooks without `GITHUB_WEBHOOK_SECRET`.

**Why.** No personal access token to paste and rotate, and no contributor is asked for more
than their name. A signed cookie is enough for "who is this and are they an admin", and both
keys derive from one `SESSION_SECRET`.

**Cost.** Comments are posted as the connected account, so ClaimBot ignores that account's
comments: connect with a dedicated bot account. Changing `SESSION_SECRET` signs everyone out
and needs a new Connect. Admins are a list in `.env`, not repository permissions.

### 37. GitHub's design language, not a theme of our own

**Decision.** Primer's colours (Tailwind's `zinc` and `accent` scales redefined, so every
page moved at once), the system font like github.com, the repository-style underline tabs,
outlined labels, counters, and a Projects-style board. Status colours keep GitHub's
meaning: open is green, merged is purple, closed-not-planned is grey. Motion is short and
functional: the tab underline slides, rows settle in order, numbers count to new values,
the trust ring draws once, and all of it respects reduced motion.

**Why.** ClaimBot's users live on GitHub all day. An interface that already reads like
GitHub needs no learning, and a ClaimBot status label means the same thing on the issue and
on the board.

---

### 38. Production runs on Supabase, and Supabase's public API is locked out

**Decision.** `APP_ENV=production` requires a PostgreSQL connection string, from Supabase;
development keeps SQLite. ClaimBot connects to Postgres directly through `pg` and never uses
a Supabase API key. The one schema is written once and translated per database (`ddlFor`:
identity columns, `DOUBLE PRECISION`, `SMALLINT`). On every start, after the migrations,
`lockDownPostgres` turns on row level security for each ClaimBot table and revokes all
privileges from Supabase's `anon` and `authenticated` roles, sequences included.

**Why.** Supabase publishes every table in `public` through its REST API to anyone holding
the project's anon key, which is designed to be public. Without the lock-down, trust scores,
notifications and the encrypted GitHub token row would be readable from any browser. RLS
with no policies plus revoked grants is belt and braces: either alone closes the API. The
tables' owner (ClaimBot's own connection) is not bound by RLS, so nothing else changes.

**Also.** TLS is always on for a remote database and verified when `DATABASE_CA_CERT` holds
Supabase's CA; `sslmode` is removed from the URL so it cannot silently weaken that. Every
statement has a 15 second timeout and idle transactions are cut at 30 seconds. In PostgreSQL
an error aborts the whole transaction, so code inside a rule never "tries an insert and
catches the duplicate": notifications use `ON CONFLICT DO NOTHING` instead.

**Verified.** `npm run test:postgres` runs the whole test suite against PostgreSQL 18
(PGlite, in memory) through the same `pg` driver, including a test that recreates
Supabase's roles and proves `anon` is refused.

**Cost.** A third SQL dialect to keep working; the Postgres test run guards it. Supabase's
own features (auth, storage, realtime) are deliberately unused.

---

## Known limits

| Limit | What to do about it |
|---|---|
| One change to the board at a time, across all instances | a lock per repository instead of one for all |
| Rate limits live in process memory | a shared store such as Redis, with several instances |
| CSP allows inline scripts (Next.js streams data in them) | per-request nonces via middleware |
| Slow AI calls hold the queue | call the model outside the transaction, then apply the decision in a short one |
| The tick needs a long-lived server | on serverless hosting, call `POST /api/admin/tick` from a scheduler |
| No maintainer commands | `/release`, `/assign @user`, checked against repository permissions |
| Personal token, not a GitHub App | a GitHub App for per-repository installs and finer permissions |
| Trust is global | weight trust by repository, so experience in this codebase counts more |
| Admins are a list in .env | read admin rights from each repository's permissions |
| Unknown pages behind a loading screen answer HTTP 200 | they still show the 404 page and are marked noindex (Next.js streaming) |
