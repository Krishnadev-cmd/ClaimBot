# ClaimBot

**A bidding marketplace for GitHub issues, with an AI agent that keeps them moving.**

One Next.js app: the dashboard, the API routes, the webhook receiver and the background
agent all run in a single process. It looks and feels like GitHub (Primer colours, the
system font, repository-style tabs), so contributors feel at home.

| | Development (`APP_ENV=development`, the default) | Production (`APP_ENV=production`) |
|---|---|---|
| GitHub | fake: every call is recorded on the GitHub log page | real REST calls and webhooks |
| Sign in | pick a test user (`maintainer` is the admin) | Sign in with GitHub (OAuth) |
| Repository access | none needed | an admin presses **Connect GitHub** once |
| Time | a clock you fast-forward from the yellow bar | real time |

## The problem

An issue gets assigned to someone, and then that person goes quiet. Nobody else can pick it
up because it is "taken", and nobody wants to nag. The issue just sits there.

## The solution

1. A maintainer adds the `help wanted` label. ClaimBot takes over the issue.
2. Contributors bid: `/claim 3 days` is a sealed promise of when a PR will be open.
3. When bidding closes, ClaimBot scores every offer on **trust, speed and current load**,
   assigns the winner on GitHub, and posts the score table so everyone sees why.
4. An **AI agent** checks in with the holder every day, reads their reply
   (working / blocked / needs more time / giving up / unclear) and **changes the issue's
   status** to match. The status is mirrored on GitHub as a `claimbot: …` label.
5. If the holder stops answering, the issue is marked **stalled**, then the holder is
   **unassigned** and a new round of bidding opens. After too many failures a maintainer is
   asked.
6. If an issue was **already assigned** when the label was added, ClaimBot adopts that
   person with a deadline, so the old "assigned and forgotten" issues get unstuck too.

A PR from the holder that says `Fixes #123` pauses their clock. A merge on time raises their
trust.

## Run it locally

You need **Node 22.13 or newer** (it has SQLite built in). MySQL is optional for trying it
out.

```bash
npm install
npm run dev
```

Open http://localhost:3000 for the home page. **Open the dashboard** asks you to pick a test
user: `maintainer` sees the admin page, the others are contributors with their own
**Your work** page.

With no `.env`, ClaimBot runs in development with a local SQLite file (`claimbot.db`), so
it works straight away. Behind the corporate proxy `npm install` can take several minutes.

### Use MySQL

Create the database once (in the `mysql` client or MySQL Workbench):

```sql
CREATE DATABASE claimbot CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

Copy `.env.example` to `.env` and set `DATABASE_URL`, for example
`mysql://root:yourpassword@localhost:3306/claimbot`. If the password contains `@ : / #`,
URL-encode it (`@` becomes `%40`). Tables are created on first start. Restart `npm run dev`
after changing `.env`.

### Try the demo (simulate mode)

Development fakes GitHub and lets you fast-forward time.

1. Sign in as `maintainer` and click **Load demo story** in the yellow bar. You get four issues:
   - **#101** is open for bids. Ben promised the fastest time, but Ann has the best record.
   - **#102** was assigned to Cara *before* ClaimBot arrived, which is the original problem.
   - **#103** is held by Dev, who told the agent they are working on it.
   - **#104** is done: claimed, delivered and merged.
2. Click **+2 days**. The round on #101 closes and Ann wins. Open it to see the score table.
3. Keep clicking **+1 day** and watch #102: the agent checks in with Cara, she stays silent,
   the issue turns **stalled**, then Cara is unassigned and bidding reopens.
4. On any held issue, use the simulator panel to reply as the holder ("Could I get 2 more
   days?", "I'm stuck…") and watch the status change. Open a PR, request changes, merge.
5. **GitHub log** shows every API call ClaimBot would have made.

## Use the AI

The agent uses **Azure OpenAI (gpt-4o)** and signs in with your Azure login, so there is no
API key to manage. Sign in once before starting the app:

```bash
az login
```

Your account needs the **Cognitive Services OpenAI User** role on the Azure OpenAI resource.
In `.env`:

```
LLM_ENABLED=true
AZURE_OPENAI_ENDPOINT=https://<your-resource>.cognitiveservices.azure.com/
AZURE_OPENAI_DEPLOYMENT=gpt-4o
AZURE_OPENAI_API_VERSION=2025-01-01-preview
```

When deployed to Azure (App Service, Container Apps) the app's managed identity is used
instead of `az login`. If no login is found or a call fails, the agent falls back to simple
keyword rules for that reply, so the board keeps moving. `LLM_ENABLED=false` uses the
keyword rules only. The dashboard header shows which one is active, and every reply on the
timeline is tagged with how it was read, for example `AI: needs time` or `rules: working`.

## Go live (production, GitHub OAuth)

1. **Create a GitHub OAuth App**: GitHub → Settings → Developer settings → OAuth Apps → New.
   Homepage URL = your address (`APP_URL`); Authorization callback URL =
   `APP_URL/api/auth/github/callback`. Copy the client ID and generate a client secret.
2. **Fill in `.env`**:
   ```
   APP_ENV=production
   APP_URL=https://claimbot.example.com
   DATABASE_URL=mysql://claimbot:…@db-host:3306/claimbot
   SESSION_SECRET=<at least 32 random characters>
   ADMIN_LOGINS=your-github-login,claimbot-bot
   GITHUB_CLIENT_ID=…
   GITHUB_CLIENT_SECRET=…
   GITHUB_WEBHOOK_SECRET=<at least 20 random characters>
   ```
   Generate each secret with
   `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
   In production ClaimBot **refuses to start** if any of these is missing or too weak, and
   prints one line per problem, so a misconfigured server never runs half working.
3. **Build and start** it as a long-running server: `npm run build` then `npm start`
   (Node 22.13 or newer). Run **one** instance: the agent's timer and the one-writer queue
   live in that process. If a second instance is started by mistake, a database lease keeps
   it from running the agent's routine twice, but webhooks would still race, so do not
   scale out. It must be reachable from GitHub over https; for a trial use a tunnel such as
   `ngrok http 3000` and set `APP_URL` to the tunnel's address. Point your host's health
   check at `/api/health` (200 when the database answers, 503 when it does not).
4. **Sign in** with GitHub as an admin, open **Admin**, and press **Connect GitHub**. GitHub
   asks for `repo` and `admin:repo_hook`; that token (stored encrypted) is what ClaimBot
   uses to comment, assign, label and create webhooks. Best practice: sign in as a dedicated
   bot account for this step, since ClaimBot ignores the connected account's comments.
5. Under **Repositories**, switch ClaimBot on for a repository. It creates the webhook for
   you (URL, secret and the four events).
6. Add the `help wanted` label to an issue.

Contributors only ever grant `read:user` when they sign in. A personal `GITHUB_TOKEN` still
works and wins over the connection if you prefer setting up webhooks by hand.

Set `CLAIMERS=collaborators` to let only people with access to the repository bid.

### What production mode protects

- **Sign-in required**: the dashboard and the read APIs (`/api/issues`, `/api/contributors`,
  `/api/rules`) need a session; `/api/health` stays public but says only `ok`.
- **Closed doors**: the simulator and test-user sign-in answer 404; admin routes need an
  admin session or `X-Admin-Token` (compared in constant time).
- **Webhooks**: refused unless signed with `GITHUB_WEBHOOK_SECRET`; retries are ignored.
- **Rate limits** per client address: 20 sign-in requests and 300 webhook deliveries a minute
  (429 with `Retry-After` beyond that).
- **Errors**: unexpected ones show "Something went wrong" and a reference; the server log has
  the full error under the same reference.
- **Headers**: Content-Security-Policy, X-Frame-Options, HSTS, nosniff, Referrer-Policy,
  Permissions-Policy, and no `X-Powered-By`.
- **Schema**: numbered migrations run once each at start-up (`src/server/schema.ts`). To
  change the schema, append a step; never edit one that has shipped.

## Rules you can tune

All in `.env` (defaults in `src/server/config.ts`):

| Setting | Default | Meaning |
|---|---|---|
| `BIDDING_WINDOW_HOURS` | 48 | how long offers are collected |
| `CHECKIN_EVERY_HOURS` | 24 | how often the agent asks "how is it going?" |
| `REPLY_GRACE_HOURS` | 24 | silence before *stalled*; twice this and the holder is released |
| `MAX_EXTENSIONS` | 1 | how often "I need more time" is granted (never more than the original promise) |
| `MAX_ACTIVE_ISSUES` | 3 | at this many held issues you cannot win another |
| `MAX_FAILURES` | 3 | failed holders before a maintainer is asked |
| `ADOPT_DEADLINE_DAYS` | 7 | deadline given to someone assigned before ClaimBot arrived |
| `WEIGHT_TRUST / SPEED / LOAD` | 0.6 / 0.25 / 0.15 | how offers are scored |

## API

Every route is under `/api` on the same app:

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

## How the code is organised

```
src/
  instrumentation.ts     starts the agent's heartbeat when the server starts
  app/                   pages (home, login, board, your work, admin, …) and api/ route handlers
  components/            the dashboard and home page pieces
  lib/types.ts           every shape the dashboard reads, shared with the server
  server/                everything that is not UI, plain TypeScript
    config.ts              every setting, and the APP_ENV switch
    auth.ts, session.ts    sign-in: signed session cookies, GitHub OAuth, encrypted tokens
    repos.ts               switching ClaimBot on for a repository (creates its webhook)
    runtime.ts             database, clock, GitHub, agent; run() = one writer + one transaction
    db.ts, schema.ts       MySQL or SQLite behind one small interface; the tables
    models.ts, store.ts    row types; load rows as objects and save only what changed
    queries.ts             what pages and GET routes read
    core/                  pure logic: scoring, commands, messages, enums
    ai/                    the agent: Azure OpenAI over fetch, prompts, keyword fallback
    services/              the rules: board (GitHub events), market (bids, award,
                           release), checkins (the agent's routine and replies)
    github/                Live / Fake client, webhook verify + dispatch
    sim.ts                 the simulator's actions
tests/                   node --test, no database server needed
```

[Flow.md](Flow.md) walks through how an issue and a request move through all of this, and
[Decisions.md](Decisions.md) explains why each rule and technical choice is the way it is.

Run the tests (in-memory SQLite, fake GitHub, keyword rules, so no network):

```bash
npm test
```

## Next steps worth doing

- Maintainer commands (`/release`, `/assign @user`) checked against repository permissions.
- A GitHub App instead of a personal token, for per-repository installs.
- Weighting trust by repository, so experience in *this* codebase counts more.
