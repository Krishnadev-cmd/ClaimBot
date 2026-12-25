<div align="center">

<img src="src/app/icon.svg" width="84" alt="ClaimBot logo">

# ClaimBot

**Assigned issues that ship, without chasing anyone.**

A bidding marketplace for GitHub issues, with an AI agent that keeps them moving.

[![CI](https://github.com/Krishnadev-cmd/ClaimBot/actions/workflows/ci.yml/badge.svg)](https://github.com/Krishnadev-cmd/ClaimBot/actions/workflows/ci.yml)
![Next.js 16](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-20232a?logo=react&logoColor=61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Supabase-3fcf8e?logo=supabase&logoColor=white)

[Quick start](#quick-start) · [How it works](#how-it-works) · [Deploy](docs/DEPLOYMENT.md) · [User guide](USER_TESTING_GUIDE.md) · [Design decisions](Decisions.md)

<br>

<img src="docs/images/home.png" width="900" alt="ClaimBot home page: Assigned issues that ship, without chasing anyone">

</div>

## The problem

Someone gets assigned to an issue, then goes quiet. Nobody else picks it up because it is
"taken", and nobody wants to nag. The issue just sits there.

**ClaimBot gives each issue to the contributor most likely to finish it, checks in with them,
and puts the issue back on the board if they disappear.**

## How it works

```mermaid
flowchart LR
    A([help wanted]) --> B[Bidding]
    B -->|best score wins| C[Assigned]
    C -->|agent checks in| D[In progress]
    D -->|PR opened| E[In review]
    E -->|merged| F([Done])
    C -.->|no reply| G[Stalled]
    D -.->|no reply| G
    G -.->|still silent| B
```

1. **Label.** A maintainer adds `help wanted`, and ClaimBot opens a round of bids.
2. **Claim.** Contributors comment `/claim 3 days`: a promise of when a PR will be open.
3. **Award.** The best offer wins, not the first. ClaimBot assigns the winner on GitHub and
   posts the score table, so everyone sees why.
4. **Check in.** The agent asks how it is going, reads the reply and updates the status.
5. **Release.** After two days of silence the holder is unassigned and bidding reopens.
   After three failed holders, a maintainer is asked.

Already have issues that were assigned and forgotten? Label them, and ClaimBot gives the
current holder a deadline and starts checking in.

## Features

| | |
|---|---|
| ⚖️ **Fair, visible scoring** | Trust 60%, speed 25%, current load 15%. Every weight is a setting. |
| 🤖 **AI check-ins** | Understands *working*, *blocked*, *needs time* and *giving up*. Keyword rules take over if the AI is unavailable. |
| 📈 **Trust that is earned** | Finishing on time raises it, handing back costs a little, going quiet costs the most. |
| 🏷️ **Lives on GitHub** | Comments, assignments and `claimbot: …` status labels. The dashboard is optional for contributors. |
| 🌙 **Away mode** | Announce a break: no check-ins and no penalty. |
| 🔔 **Keeps people informed** | Notifications, watched issues, a private calendar feed and a trust badge for your README. |
| 🛟 **Built to recover** | Webhooks and GitHub calls are saved and retried after an outage or a crash. |

## A look inside

**The board**: every issue, who holds it and what needs attention.

<img src="docs/images/board.png" alt="The board, with columns from Open for bids to Closed">

<table>
  <tr>
    <td width="50%"><img src="docs/images/issue.png" alt="An issue page with its timeline and scored offers"></td>
    <td width="50%"><img src="docs/images/contributors.png" alt="Contributors ranked by trust"></td>
  </tr>
  <tr>
    <td align="center"><b>An issue</b>: the full story and every score</td>
    <td align="center"><b>Contributors</b>: ranked by trust</td>
  </tr>
</table>

## Quick start

You need **Node 22.13 or newer**. No database, GitHub account or API key is required.

```bash
git clone https://github.com/Krishnadev-cmd/ClaimBot.git
cd ClaimBot
npm install
npm run dev
```

Open <http://localhost:3000>, choose **Open the dashboard** and sign in as `maintainer`. Then:

1. Click **Load demo story** to fill the board with four issues.
2. Click **+2d**. The round on #101 closes, and Ann beats Ben's faster promise on trust.
3. Keep clicking **+1d** and watch the agent check in on the silent holder of #102, mark the
   issue stalled and release it.

This is development mode: GitHub is simulated, and you control the clock.

> [!IMPORTANT]
> Run the demo without a `.env` file, or with `APP_ENV=development` and an empty
> `DATABASE_URL`. Otherwise it connects to the database named there and updates its tables.

### Commands contributors use

| Comment on the issue | What happens |
|---|---|
| `/claim 3 days` | Places an offer. Also `12h` or `1 week`, with an optional pitch after it. |
| `/unclaim` | Withdraws the offer, or hands the issue back. |
| *any normal reply* | The agent reads the holder's reply and updates the status. |
| `Fixes #123` in a PR | Pauses the holder's clock while the PR is reviewed. |

## Configuration

Settings live in `.env`. Copy [`.env.example`](.env.example), which explains every one. For AI
check-ins, add a [Groq API key](https://console.groq.com/keys) as `GROQ_API_KEY`.

<details>
<summary><b>Rules you can tune</b></summary>

<br>

| Setting | Default | Meaning |
|---|---|---|
| `BIDDING_WINDOW_HOURS` | 48 | how long offers are collected |
| `CHECKIN_EVERY_HOURS` | 24 | how often the agent asks how it is going |
| `REPLY_GRACE_HOURS` | 24 | silence before *stalled*; after twice this, the holder is released |
| `MAX_EXTENSIONS` | 1 | how often more time is granted |
| `MAX_ACTIVE_ISSUES` | 3 | at this many held issues, you cannot win another |
| `MAX_FAILURES` | 3 | failed holders before a maintainer is asked |
| `ADOPT_DEADLINE_DAYS` | 7 | deadline for someone assigned before ClaimBot arrived |
| `WEIGHT_TRUST` / `SPEED` / `LOAD` | 0.6 / 0.25 / 0.15 | how offers are scored |
| `CLAIMERS` | `anyone` | or `collaborators`, to limit who may bid |
| `ALLOW_PRIVATE_REPOS` | `false` | everyone who signs in can read the whole board |

</details>

## Deploy

Production needs PostgreSQL (Supabase), a GitHub OAuth App and an HTTPS address. Follow the
**[deployment guide](docs/DEPLOYMENT.md)**, then the go-live steps in
**[production readiness](docs/PRODUCTION_READINESS.md)**.

> [!NOTE]
> Run one deployment per maintainer group, on public repositories. Vercel also needs the
> [outside scheduler](docs/DEPLOYMENT.md#database-connections-on-vercel).

## Development

| Command | Checks |
|---|---|
| `npm test` | rules, API and sign-in, on in-memory SQLite |
| `npm run test:postgres` | the same tests on PostgreSQL |
| `npm run test:prod` | the build in production mode, including crash recovery |
| `npm run test:browser` | real clicks, phone width and accessibility (needs Chrome) |
| `npm run test:http` | page rendering over HTTP |
| `npm run test:race` | four servers on one database (needs a local PostgreSQL) |

Run `npm run build` before `test:prod`, `test:browser` and `test:http`.

<details>
<summary><b>Project structure</b></summary>

<br>

```
src/
  app/             pages and API routes
  components/      dashboard and home page
  lib/             shapes and helpers shared with the browser
  server/
    core/          scoring, commands and messages (pure logic)
    services/      the rules: board, bidding, check-ins
    ai/            the agent, its prompts and the keyword fallback
    github/        client, webhooks, saved deliveries and outgoing calls
    runtime.ts     database, clock and the one-change-at-a-time lock
tests/             unit and integration tests
scripts/           load, race, production and browser tests
```

</details>

<details>
<summary><b>API routes</b></summary>

<br>

| Route | Does |
|---|---|
| `GET /api/health`, `GET /api/rules` | mode, AI, database, time; every rule with its value |
| `GET /api/issues`, `GET /api/issues/:id` | the board; one issue with offers, holders and timeline |
| `GET /api/contributors`, `GET /api/contributors/:login` | the leaderboard; one person's history |
| `POST /api/webhooks/github` | GitHub events (signature checked, retries ignored) |
| `POST /api/admin/tick` | run the agent's routine now (an admin session or `X-Admin-Token` in production) |
| `GET/POST /api/admin/repos` | list repositories; switch ClaimBot on or off (creates or deletes the webhook) |
| `DELETE /api/admin/connection` | forget the stored GitHub token |
| `POST /api/auth/dev` | sign in as a test user (development only) |
| `GET /api/auth/github` | Sign in with GitHub (`?intent=connect` for an admin's repository access) |
| `POST /api/auth/logout` | sign out |
| `/api/sim/*` | simulator actions, development only |

</details>

## Learn more

- [Flow](Flow.md): how an issue and a request move through the code
- [Decisions](Decisions.md): why each rule and technical choice is the way it is
- [User testing guide](USER_TESTING_GUIDE.md): a walkthrough with expected results
- [Launch plan](docs/LAUNCH_PLAN.md): how to run a first pilot
