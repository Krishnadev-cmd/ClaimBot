# ClaimBot

**A bidding marketplace for GitHub issues, with an AI agent that keeps them moving.**

One Next.js app: the dashboard, the API routes, the webhook receiver and the background
agent all run in a single process. It looks and feels like GitHub (Primer colours, the
system font, repository-style tabs), so contributors feel at home.

For a walkthrough with actions and expected results, see the [user testing guide](USER_TESTING_GUIDE.md).

Before onboarding real maintainers, read the [production readiness assessment](docs/PRODUCTION_READINESS.md)
and [maintainer launch plan](docs/LAUNCH_PLAN.md). Repeatable local checks are available with
`npm test`, `npm run test:postgres`, `npm run test:load:postgres`, and (after building)
`npm run test:http`, `npm run test:prod` and `npm run test:browser` (needs Chrome).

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

You need **Node 22.13 or newer** (it has SQLite built in). No database server is needed for trying it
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

### The database

| | Development | Production |
|---|---|---|
| Database | a local SQLite file, `claimbot.db` (nothing to install) | **Supabase** (PostgreSQL), required |
| `DATABASE_URL` | empty | Supabase's session pooler connection string |

Tables are created and kept up to date by numbered migrations (`src/server/schema.ts`) every
time the server starts. To apply them as a separate deploy step, or to see a database's
schema version:

```bash
npm run migrate
```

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

The agent uses **OpenAI GPT-OSS 120B hosted on Groq** through its OpenAI-compatible
API. Create an API key at [Groq Console](https://console.groq.com/keys) and set it in
`.env` (keep the key on the server):

```dotenv
LLM_ENABLED=true
GROQ_API_KEY=your-groq-api-key
GROQ_MODEL=openai/gpt-oss-120b
```

Use Groq's Free plan to stay within its free allowance. The model is subject to
[free-plan rate limits](https://console.groq.com/docs/rate-limits); paid-plan usage
is billed by Groq. `GROQ_MODEL` can also be `openai/gpt-oss-20b`.
Restart the app after changing settings.

If the key is missing, a request fails (including rate limits), or the model returns
invalid decisions, the agent falls back to keyword rules so the board keeps moving.
`LLM_ENABLED=false` uses keyword rules only. Every reply on the timeline is tagged
with how it was read, for example `AI: needs time` or `rules: working`.

## Go live (production, GitHub OAuth)

1. **Create a Supabase project** and copy its connection string: Project settings →
   Database → Connection string → *Session pooler*. Download the CA certificate on the same
   page (*SSL configuration*). ClaimBot connects to Postgres directly; it needs no Supabase
   API key.
2. **Create a GitHub OAuth App**: GitHub → Settings → Developer settings → OAuth Apps → New.
   Homepage URL = your address (`APP_URL`); Authorization callback URL =
   `APP_URL/api/auth/github/callback`. Copy the client ID and generate a client secret.
3. **Fill in `.env`**:
   ```
   APP_ENV=production
   APP_URL=https://claimbot.example.com
   DATABASE_URL=postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres
   DATABASE_CA_CERT=./supabase-ca.crt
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
4. **Build and start** it as a long-running server: `npm run build` then `npm start`
   (Node 22.13 or newer). Several instances may share one database: a PostgreSQL lock lets
   them change the board one at a time (`npm run test:race`). It must be reachable from GitHub over https; for a trial use a tunnel such as
   `ngrok http 3000` and set `APP_URL` to the tunnel's address. Point your host's health
   check at `/api/health` (200 when the database answers, 503 when it does not), and alert
   when its `agent` field says `late`: the routine has not finished for 30 minutes.
5. **Sign in** with GitHub as an admin, open **Admin**, and press **Connect GitHub**. GitHub
   asks for `repo` and `admin:repo_hook`; that token (stored encrypted) is what ClaimBot
   uses to comment, assign, label and create webhooks. Best practice: sign in as a dedicated
   bot account for this step, since ClaimBot ignores the connected account's comments.
6. Under **Repositories**, switch ClaimBot on for a repository. It creates the webhook for
   you (URL, secret and the four events).
7. Add the `help wanted` label to an issue.

Contributors only ever grant `read:user` when they sign in. A personal `GITHUB_TOKEN` still
works and wins over the connection if you prefer setting up webhooks by hand.

Set `CLAIMERS=collaborators` to let only people with access to the repository bid.

### Database connections on Vercel

Use Supabase's **Transaction pooler** URL (port **6543**) in Vercel's **Production**
environment variables and set `DATABASE_POOL_MAX=1`. Copy the URL from your project's
Connect dialog and URL-encode special characters in the password. Keep the CA certificate
configured; if using a file path, the file must exist in the deployment, or provide the
PEM as the environment variable. Redeploy after changing environment variables.

On Vercel, the Postgres pool releases idle connections before Fluid Compute suspends the
instance. Failed database initialization closes its pool and allows the next request to
try again. This does not retry application writes or resolve a paused/unreachable database.
For connection timeouts, also check Supabase project status, connection usage and network
restrictions. `/api/health` returns 200 when connected and 503 when unavailable.

**Vercel needs an outside scheduler.** It suspends the agent's timer when nobody is
visiting. Visits and webhooks move the routine along, but in a quiet period nobody would be
checked in on. `.github/workflows/agent-tick.yml` calls the routine every 10 minutes once you:

1. set `ADMIN_TOKEN` (a random string) in Vercel's Production environment and redeploy;
2. in the GitHub repository, add the variable `CLAIMBOT_URL` (your `APP_URL`) and the secret
   `CLAIMBOT_ADMIN_TOKEN` (the same token) under Settings → Secrets and variables → Actions.

Any other scheduler works too: `POST /api/admin/tick` with the header `X-Admin-Token`.

The checked-in `vercel.json` selects Mumbai (`bom1`) to match this deployment's Supabase
region (`ap-south-1`). If you move the database, update the function region too. This avoids
paying intercontinental latency on every database query.

### Diagnosing GitHub sign-in and repository access

Sign-in validates a new GitHub token, while repository access uses the encrypted token
saved by **Connect GitHub**. If GitHub revokes or expires that saved token, ordinary login
can succeed while repository listing returns 401. Sign-in now refreshes an existing
connection only when it belongs to the same admin and the new token has both repository
and webhook scopes. Otherwise use **Reconnect** to grant the needed access explicitly.

The OAuth callback starts database initialization alongside GitHub authentication.
Its response includes `Server-Timing`; Vercel logs show the same measurements under
`[github oauth]`: `database`, `github_exchange`, `github_user`, `account_save`, and, when
applicable, `connection_save`. These identify which step is slow without logging tokens.

For read-only checks against the database configured in your local environment:

```bash
node --env-file-if-exists=.env scripts/diagnose-github.mjs
```

The script reports connection metadata, GitHub response statuses, and elapsed times.
It never prints tokens or passwords or changes the stored connection. The local
environment may differ from Vercel Production. A TLS validation error must be resolved
with the correct trusted CA; do not disable certificate verification to run the check.

### What production mode protects

- **Sign-in required**: the dashboard and the read APIs (`/api/issues`, `/api/contributors`,
  `/api/rules`) need a session; `/api/health` stays public but says only `ok`.
- **Closed doors**: the simulator and test-user sign-in answer 404; admin routes need an
  admin session or `X-Admin-Token` (compared in constant time).
- **Webhooks**: refused unless signed with `GITHUB_WEBHOOK_SECRET`; saved before GitHub gets its
  answer, handled once, and tried again if handling fails.
- **Calls to GitHub**: saved with the board change and sent after it, in order per issue. An
  outage or rate limit means a retry; a refusal is shown on the admin page.
- **Private repositories**: refused unless `ALLOW_PRIVATE_REPOS=true`, because everyone who
  signs in can read the whole board.
- **Rate limits** per client address: 20 sign-in requests and 300 webhook deliveries a minute;
  per signed-in person: 30 changes a minute, per instance
  (429 with `Retry-After` beyond that).
- **Errors**: unexpected ones show "Something went wrong" and a reference; the server log has
  the full error under the same reference.
- **Headers**: Content-Security-Policy, X-Frame-Options, HSTS, nosniff, Referrer-Policy,
  Permissions-Policy, and no `X-Powered-By`.
- **Schema**: numbered migrations run once each at start-up (`src/server/schema.ts`), or
  with `npm run migrate`. To change the schema, append a step; never edit one that has shipped.
- **Supabase lock-down**: Supabase serves every table in `public` through its REST API to
  anyone with the project's anon key. ClaimBot turns on row level security for each of its
  tables and revokes all access from the API roles (`anon`, `authenticated`) on every
  start, so that API returns nothing. ClaimBot's own connection owns the tables.
- **Database connection**: TLS to Supabase, with the certificate verified when
  `DATABASE_CA_CERT` is set; 15 second statement timeout; a small pool (`DATABASE_POOL_MAX`).
  The stored GitHub token is encrypted before it reaches the database.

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
    db.ts, schema.ts       PostgreSQL (Supabase), MySQL or SQLite behind one small interface;
                           the tables, migrations and the Supabase lock-down
    models.ts, store.ts    row types; load rows as objects and save only what changed
    queries.ts             what pages and GET routes read
    core/                  pure logic: scoring, commands, messages, enums
    ai/                    the agent: Groq over fetch, prompts, keyword fallback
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

Run the same tests against real PostgreSQL, the database Supabase runs (PGlite, an
in-memory PostgreSQL; nothing to install):

```bash
npm run test:postgres
```

## Next steps worth doing

- Maintainer commands (`/release`, `/assign @user`) checked against repository permissions.
- A GitHub App instead of a personal token, for per-repository installs.
- Weighting trust by repository, so experience in *this* codebase counts more.
