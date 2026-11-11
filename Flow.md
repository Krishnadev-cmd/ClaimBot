# Flow

How things move through ClaimBot: the life of an issue, what happens on each GitHub
event, how the agent's routine works, and how a request travels through the code.
The reasons behind each rule are in [Decisions.md](Decisions.md).

Timings below use the defaults from `.env.example`: 48h bidding window, check-in
every 24h, 24h grace to reply, one extension, three failures before a maintainer is asked.

---

## 1. The life of an issue

```mermaid
stateDiagram-v2
    [*] --> bidding: label "help wanted" added (no assignee)
    [*] --> assigned: label added, someone already assigned (adopted, 7 day deadline)

    bidding --> assigned: round closes, best eligible offer wins
    bidding --> bidding: round closes with no eligible offer (window reopens)
    bidding --> cancelled: label removed during bidding

    assigned --> in_progress: reply read as working / extension granted
    assigned --> blocked: reply read as blocked
    in_progress --> blocked: reply read as blocked
    blocked --> in_progress: reply read as working

    assigned --> stalled: no reply 24h after a question
    in_progress --> stalled: no reply 24h after a question
    blocked --> stalled: no reply 24h after a question
    stalled --> in_progress: any clear reply

    assigned --> in_review: ready PR "Fixes #N"
    in_progress --> in_review: ready PR "Fixes #N"
    blocked --> in_review: ready PR "Fixes #N"
    stalled --> in_review: ready PR "Fixes #N"
    in_review --> in_progress: changes requested / PR closed unmerged
    in_review --> done: PR merged

    stalled --> bidding: still silent at 48h, holder released (abandoned)
    in_progress --> bidding: gives up, /unclaim, or asks for time with no extension left
    bidding --> needs_maintainer: 3rd failed holder

    done --> bidding: label added again (fresh cycle)
    needs_maintainer --> bidding: label added again (fresh cycle)
    cancelled --> bidding: label added again
```

The release arrows into `bidding` really go through `market.release()`. It ends the
assignment, moves the holder's trust, unassigns them on GitHub, and then either opens round
N+1 or, on the third failure, moves the issue to `needs_maintainer`.

**Status groups** (`src/server/core/enums.ts`):

| Group | Statuses | Meaning |
|---|---|---|
| Holding | assigned, in progress, blocked, stalled, in review | someone has the issue |
| Watched | assigned, in progress, blocked, stalled | the holder's clock is running; the agent checks in |
| Finished | done, needs maintainer, cancelled | nothing happens until the label is added again |

Every status change is mirrored on GitHub by swapping a label: remove
`claimbot: <old>`, add `claimbot: <new>`.

---

## 2. A typical story, hour by hour

| Hour | What happens | Status |
|---|---|---|
| 0 | Maintainer adds `help wanted`. ClaimBot posts "open for claims, round 1, closes in 48h". | bidding |
| 2 | ben: `/claim 1 day` · ann: `/claim 3 days I wrote the date utils` · cara: `/claim 2 days` | bidding |
| 48 | Round closes. Scores: ann 0.77, cara 0.60, ben 0.50. ann is assigned on GitHub; the score table is posted. | assigned |
| 72 | First check-in (the sooner of 24h or half the 72h promise). | assigned |
| 75 | ann: "Going well, PR tomorrow". Read as *working*. | in progress |
| 99 | Check-in. No answer. | in progress |
| 123 | Still silent 24h after the question: warning posted. | stalled |
| 125 | ann: "Sorry, could I get 2 more days?" Read as *needs time*; extension granted, deadline +48h. | in progress |
| 160 | ann opens a PR "Fixes #101". The clock pauses. | in review |
| 170 | Merged. Handed in before the deadline, so *on time*: trust 0.86 → 0.90. | done |

If ann had stayed silent at hour 123, at hour 147 (48h after the question) ann would have
been released as *abandoned* (trust 0.86 → 0.60) and round 2 would open, with ann
ineligible for it.

---

## 3. What each GitHub event does

`src/server/github/webhooks.ts` turns a payload into one call in
`src/server/services/board.ts`.

| Event | Condition | Result |
|---|---|---|
| `issues.labeled` with the trigger label | new issue, no assignee | create issue, open round 1 |
| | new issue, has an assignee | adopt the first assignee, 7 day deadline |
| | issue is finished | round + 1, fresh cycle (old failures stop counting) |
| | already bidding or held | nothing |
| `issues.unlabeled` trigger label | bidding | cancelled |
| | held | nothing (the holder keeps it) |
| `issues.closed` | in review | wait for the PR event |
| | otherwise | end the assignment as *cancelled* (no trust change); cancelled |
| `issue_comment.created` | author is the bot | ignored |
| | `/claim <time>` while bidding | place the offer (or refuse: too long, repeated, not a collaborator) |
| | `/claim` while held by someone else | "this issue is held by @x" |
| | `/unclaim` by the holder | release as *withdrew* |
| | `/unclaim` while bidding | withdraw that person's offer |
| | anything else from the holder, clock running | the agent reads it (section 5) |
| `pull_request.opened` / `reopened` / `ready_for_review` | from the holder, body says `Fixes #N`, not a draft | in review, clock paused |
| | same, but a draft | in progress, silence cleared, clock keeps running |
| `pull_request_review.submitted` | changes requested | in progress, deadline at least now + 24h |
| `pull_request.synchronize` | after changes requested | back to in review |
| `pull_request.closed` | merged | on time or late; trust up; done |
| | not merged | holder keeps the issue; clock resumes |

---

## 4. The agent's routine (every minute)

A timer started by `src/instrumentation.ts` calls `checkins.tick()` every `TICK_SECONDS`. Each tick:

```mermaid
flowchart TD
    T([tick]) --> R{bidding issues whose<br/>window has closed?}
    R -->|yes| C[closeBidding: score offers,<br/>assign winner or reopen window]
    R --> W[for each watched issue]
    C --> W
    W --> Q{waiting for a reply?}
    Q -->|yes, 48h or more| REL[release as abandoned<br/>→ new round or needs maintainer]
    Q -->|yes, 24h or more, not yet stalled| ST[mark stalled, post one warning]
    Q -->|yes, under 24h| N1[do nothing]
    Q -->|no| D{deadline passed?}
    D -->|yes| ASK1[ask: need more time or hand it back?<br/>start waiting]
    D -->|no| CI{check-in due?}
    CI -->|yes| ASK2[agent.ask writes a check-in<br/>start waiting, next check-in in 24h]
    CI -->|no| N2[do nothing]
```

Each issue gets at most one move per tick. The tick is idempotent: running it twice in a
row changes nothing the second time.

---

## 5. When the holder replies

`checkins.handleReply()`:

```mermaid
flowchart TD
    M([holder comments]) --> CLR[clear the waiting clock<br/>next check-in in 24h]
    CLR --> U[agent.understand → verdict]
    U -->|model unavailable or bad JSON twice| KW[keyword rules decide instead]
    KW --> V
    U --> V{verdict}
    V -->|working, but past the deadline| NT
    V -->|working| IP[in progress, post reply]
    V -->|blocked| BL[blocked, post reply,<br/>next check-in in 12h]
    V -->|needs time| NT{extension left?}
    NT -->|yes| EXT[deadline + min of asked and original promise<br/>in progress]
    NT -->|no| WD[release as withdrew]
    V -->|giving up| WD
    V -->|unclear| UN[ask one clarifying question<br/>keep the ORIGINAL waiting clock]
```

The reply on the timeline is tagged with how it was read, for example `AI: needs time` or
`rules: blocked`.

---

## 6. How a request travels through the code

### A GitHub webhook

```mermaid
sequenceDiagram
    participant GH as GitHub
    participant R as app/api/webhooks/github/route.ts
    participant W as server/github/receive.ts
    participant RT as runtime.run()
    participant D as github/webhooks.ts dispatch()
    participant B as services/board.ts
    participant S as market.ts / checkins.ts
    participant ST as store.ts
    participant DB as MySQL (or SQLite)
    participant AI as Groq (OpenAI GPT-OSS)

    GH->>R: POST /api/webhooks/github
    R->>W: event, delivery id, signature, raw body
    W->>W: verify HMAC over the raw body
    W->>RT: run(bot => ...)
    RT->>RT: wait for the one-writer queue, BEGIN a transaction
    RT->>DB: insert delivery id (a retry fails here)
    RT->>D: dispatch(event, payload)
    D->>B: e.g. comment(repo, number, login, text)
    B->>ST: findIssue() loads the issue with its bids, holders, timeline
    B->>S: placeBid / release / handleReply (they change plain objects)
    S-->>AI: understand(situation, reply), holder replies only
    S->>GH: comment, assign, labels (FakeGitHub in simulate mode)
    RT->>ST: flush(): write only the rows that changed
    RT->>DB: COMMIT (or ROLLBACK on error)
    R-->>GH: 200 {"result": "comment handled"}
```

### The dashboard

```mermaid
sequenceDiagram
    participant U as Browser
    participant P as Server page (app/(app)/board/page.tsx)
    participant Q as server/queries.ts
    participant DB as Database
    participant API as app/api/sim/advance/route.ts
    U->>P: GET /board
    P->>Q: listIssues(), getHealth(), getRules()
    Q->>DB: SELECT ... (no HTTP hop, no cache)
    Q-->>P: objects shaped like lib/types.ts
    P-->>U: HTML
    Note over U: AutoRefresh calls router.refresh() every 20s
    U->>API: POST /api/sim/advance {hours: 24} (simulator button, same origin)
    API->>API: 24 x (clock + 1h, run(tick))
    API-->>U: new sim state
    U->>P: router.refresh() re-renders with fresh data
```

### The agent's heartbeat

`src/instrumentation.ts` runs once when the server starts (`next dev` or `next start`) and
calls `startScheduler()` in `runtime.ts`, which sets a timer for `tick()` every
`TICK_SECONDS`. The timer and every other shared object live on `globalThis`, so the dev
server's hot reloads never start a second timer.

---

## 7. The simulator

Simulate mode (`APP_MODE=simulate`) swaps in `FakeGitHub` and enables `/api/sim/*` (they
answer 404 in live mode). Each action builds a GitHub-shaped payload and sends it through
the real `dispatch()`. The code is in `src/server/sim.ts`.

| Dashboard control | Endpoint | Does |
|---|---|---|
| +1h, +6h, +1 day, +2 days | `POST /api/sim/advance` | moves the clock hour by hour, ticking after each hour |
| Load demo story | `POST /api/sim/story` | reset, then four issues: #101 bidding, #102 adopted (cara), #103 in progress (dev), #104 done (eli) |
| Reset | `POST /api/sim/reset` | empties every table, clock to now, clears the GitHub log |
| New issue | `POST /api/sim/issues` | labels a new issue, optionally already assigned |
| Comment as … | `POST /api/sim/issues/{id}/comment` | an `issue_comment` payload |
| PR buttons | `POST /api/sim/issues/{id}/pr` | open, draft, request changes, push, merge, close |
| Remove the label | `POST /api/sim/issues/{id}/unlabel` | an `issues.unlabeled` payload |
| GitHub log page | `GET /api/sim/state` | every call ClaimBot would have made, newest first |

A good demo: **Load demo story**, then **+2 days**. Ann wins #101 on trust although Ben
promised faster, and #102 and #103 turn stalled because Cara and Dev never answered.
Keep pressing **+1 day** to watch them get released and their issues reopen. Open any held
issue to reply as the holder and drive their PR.

---

## 8. Where things live

```
src/
  instrumentation.ts   starts the agent's heartbeat when the server starts
  app/
    page.tsx           home page (/)
    (app)/             board, issues/[id], me, contributors, rules, admin, github-log
    api/               route handlers: thin adapters that call src/server
  components/          ui/ (primitives, icons), shell/ (header, tabs, palette, dev bar),
                       board/, issue/, charts/, admin/, home/
  lib/
    types.ts           every shape the dashboard reads (shared with the server)
    api.ts             post() for the simulator buttons
    format.ts          time formatting and status colours
  server/              everything that is not UI (plain TypeScript, runs under node --test)
    config.ts          every setting, read from .env
    runtime.ts         database, clock, GitHub client, agent; run() = queue + transaction
    db.ts              one small interface over MySQL (mysql2) or SQLite (node:sqlite)
    schema.ts          CREATE TABLE statements
    models.ts          row types and their table maps
    store.ts           load rows as objects, save only what changed
    queries.ts         read-only views for pages and GET routes
    sim.ts             the simulator's actions
    http.ts            JSON and error helpers for the routes
    core/              pure logic: scoring, commands, messages, enums
    ai/                agent.ts, groq.ts (fetch + API key), prompts.ts, fallback.ts
    services/          bot.ts (helpers), board.ts (events), market.ts (bids, award,
                       release), checkins.ts (routine, replies)
    github/            client.ts (Live / Fake), webhooks.ts (verify + dispatch), receive.ts
tests/                 node --test: rules, whole lifecycles, queries + simulator + webhooks
```
