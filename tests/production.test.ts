// Production safeguards: the start-up settings check, error responses, who may call which
// route, rate limits, schema migrations, the scheduler lease, and the whole GitHub sign-in
// flow against a stand-in for GitHub (no network).

import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { freshWorld, runtime } from "./helpers.ts";

const { loadSettings, productionProblems } = await import("../src/server/config.ts");
const http = await import("../src/server/http.ts");
const auth = await import("../src/server/auth.ts");
const { listRepos } = await import("../src/server/repos.ts");
const { hit, resetLimits } = await import("../src/server/ratelimit.ts");
const { migrate, acquireLease, MIGRATIONS } = await import("../src/server/schema.ts");

const realFetch = globalThis.fetch;
beforeEach(async () => {
  await freshWorld();
  resetLimits();
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const GOOD = {
  appEnv: "production" as const,
  appMode: "live" as const,
  appUrl: "https://claimbot.harborbooks.dev",
  sessionSecret: "k".repeat(40),
  adminLogins: ["maint"],
  githubClientId: "Iv1.abc",
  githubClientSecret: "secret",
  githubWebhookSecret: "w".repeat(32),
  databaseUrl: "postgresql://postgres.abcd:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres",
  databaseCaCert: "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----",
  llmEnabled: false,
};

// --- Start-up settings check ---------------------------------------------------------------------
test("development needs no production settings", () => {
  assert.deepEqual(productionProblems(loadSettings()), []);
});

test("production with nothing set lists every fatal problem", () => {
  const problems = productionProblems({
    ...loadSettings(),
    appEnv: "production",
    appMode: "live",
    sessionSecret: "",
    adminLogins: [],
    databaseUrl: "",
  });
  const fatal = problems.filter((p) => p.fatal).map((p) => p.setting);
  for (const s of ["SESSION_SECRET", "ADMIN_LOGINS", "GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET", "GITHUB_WEBHOOK_SECRET", "DATABASE_URL"]) {
    assert.ok(fatal.includes(s), `${s} should be fatal`);
  }
});

test("a complete production configuration passes", () => {
  assert.deepEqual(productionProblems({ ...loadSettings(), ...GOOD }), []);
});

test("Vercel defaults to one connection per instance and accepts the transaction pooler", () => {
  const priorVercel = process.env.VERCEL;
  const priorPoolMax = process.env.DATABASE_POOL_MAX;
  try {
    process.env.VERCEL = "1";
    delete process.env.DATABASE_POOL_MAX;
    assert.equal(loadSettings().databasePoolMax, 1);
    assert.deepEqual(productionProblems({ ...loadSettings(), ...GOOD, databaseUrl: GOOD.databaseUrl.replace(":5432/", ":6543/") }), []);
    process.env.DATABASE_POOL_MAX = "3";
    assert.equal(loadSettings().databasePoolMax, 3);
    delete process.env.VERCEL;
    delete process.env.DATABASE_POOL_MAX;
    assert.equal(loadSettings().databasePoolMax, 5);
  } finally {
    if (priorVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = priorVercel;
    if (priorPoolMax === undefined) delete process.env.DATABASE_POOL_MAX;
    else process.env.DATABASE_POOL_MAX = priorPoolMax;
  }
});

test("production refuses http, the development secret and simulate mode", () => {
  const settingsOf = (patch: object) =>
    productionProblems({ ...loadSettings(), ...GOOD, ...patch })
      .filter((p) => p.fatal)
      .map((p) => p.setting);
  assert.deepEqual(settingsOf({ appUrl: "http://claimbot.harborbooks.dev" }), ["APP_URL"]);
  assert.deepEqual(settingsOf({ sessionSecret: "claimbot-development-only-secret" }), ["SESSION_SECRET"]);
  assert.deepEqual(settingsOf({ appMode: "simulate" }), ["APP_MODE"]);
  // localhost over http is allowed for a local trial, with a warning.
  const local = productionProblems({ ...loadSettings(), ...GOOD, appUrl: "http://localhost:3000" });
  assert.ok(local.length > 0 && local.every((p) => !p.fatal));
});

// --- Errors and access ----------------------------------------------------------------------------
test("in production an unexpected error hides its message behind a reference", async () => {
  const boom = () => Promise.reject(new Error("SELECT * FROM secret_table failed"));
  const dev = await (await http.handle(boom)).json();
  assert.match(dev.detail, /secret_table/);

  runtime.overrideSettings({ appEnv: "production" });
  const res = await http.handle(boom);
  const body = await res.json();
  assert.equal(res.status, 500);
  assert.doesNotMatch(body.detail, /secret_table/);
  assert.match(body.detail, /Reference [0-9a-f]{8}/);
});

test("read APIs need a session in production, not in development", async () => {
  const ok = () => Promise.resolve(http.json({ ok: true }));
  const anonymous = new Request("http://x/api/issues");
  assert.equal((await http.membersOnly(anonymous, ok)).status, 200);

  runtime.overrideSettings({ appEnv: "production", sessionSecret: GOOD.sessionSecret });
  assert.equal((await http.membersOnly(anonymous, ok)).status, 401);
  const token = auth.signSession(GOOD.sessionSecret, auth.newSession(runtime.settings(), { login: "ann" }, Date.now()));
  const signedIn = new Request("http://x/api/issues", { headers: { cookie: `${auth.SESSION_COOKIE}=${token}` } });
  assert.equal((await http.membersOnly(signedIn, ok)).status, 200);
});

test("the simulator is closed in production even if APP_MODE says simulate", async () => {
  runtime.overrideSettings({ appEnv: "production", appMode: "simulate" });
  assert.equal((await http.simulateOnly(() => Promise.resolve(http.json({})))).status, 404);
});

test("admin token comparison: exact match only", () => {
  assert.equal(http.sameSecret("abc", "abc"), true);
  assert.equal(http.sameSecret("abd", "abc"), false);
  assert.equal(http.sameSecret("ab", "abc"), false);
  assert.equal(http.sameSecret(null, "abc"), false);
  assert.equal(http.sameSecret("", ""), false); // an unset token never matches
});

test("rate limit: the request after the limit waits until the window ends", () => {
  const limit = { max: 3, windowMs: 60_000 };
  const t0 = 1_000_000;
  for (let i = 0; i < 3; i++) assert.equal(hit("auth:1.2.3.4", limit, t0), 0);
  assert.equal(hit("auth:1.2.3.4", limit, t0 + 1_000), 59);
  assert.equal(hit("auth:5.6.7.8", limit, t0 + 1_000), 0); // another client is unaffected
  assert.equal(hit("auth:1.2.3.4", limit, t0 + 60_000), 0); // a new window
});

test("over the limit, a route answers 429 with Retry-After", () => {
  const req = () => new Request("http://x/api/auth/dev", { headers: { "x-forwarded-for": "9.9.9.9, 10.0.0.1" } });
  const limit = { max: 1, windowMs: 60_000 };
  assert.equal(http.limited(req(), "t", limit), null);
  const res = http.limited(req(), "t", limit);
  assert.equal(res?.status, 429);
  assert.ok(Number(res?.headers.get("retry-after")) > 0);
});

// --- Schema migrations and the scheduler lease --------------------------------------------------------
test("migrations run once, in order, and are recorded", async () => {
  const db = await runtime.database();
  assert.deepEqual(await migrate(db), []); // already applied when the database opened
  const rows = await db.all<{ version: number }>("SELECT version FROM schema_migrations ORDER BY version");
  assert.deepEqual(
    rows.map((r) => Number(r.version)),
    MIGRATIONS.map((m) => m.version),
  );
});

test("only one process holds the scheduler lease until it expires", async () => {
  const db = await runtime.database();
  await db.run("DELETE FROM locks");
  const t = 5_000_000;
  assert.equal(await acquireLease(db, "scheduler", "A", 180_000, t), true);
  assert.equal(await acquireLease(db, "scheduler", "B", 180_000, t + 1_000), false);
  assert.equal(await acquireLease(db, "scheduler", "A", 180_000, t + 60_000), true); // A renews
  assert.equal(await acquireLease(db, "scheduler", "B", 180_000, t + 300_000), true); // A went quiet
  assert.equal(await acquireLease(db, "scheduler", "A", 180_000, t + 301_000), false);
});

// --- The GitHub sign-in flow, against a stand-in GitHub ---------------------------------------------------
function fakeGitHub(user: string, scopes: string, token = "gho_test_token") {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("/login/oauth/access_token")) return Response.json({ access_token: token, scope: scopes });
    if (url.endsWith("/user")) return Response.json({ login: user, name: user.toUpperCase(), avatar_url: null });
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
}

test("signing in with GitHub remembers the account and starts a session", async () => {
  const s = { ...runtime.settings(), ...GOOD };
  const db = await runtime.database();
  fakeGitHub("ann", "read:user");
  const r = await auth.completeSignIn(s, db, "signin", "code123", Date.now());
  assert.ok(r.ok);
  assert.equal(r.redirect, "/board");
  assert.equal(r.ok && r.session.role, "member");
  assert.equal((await db.all("SELECT login FROM accounts WHERE login = 'ann'")).length, 1);
  assert.equal(await auth.connection(db, s.sessionSecret), null); // signing in grants no repo access
});

test("connecting GitHub stores the admin's token as ClaimBot's access", async () => {
  const s = { ...runtime.settings(), ...GOOD };
  const db = await runtime.database();
  await db.run("DELETE FROM accounts");
  fakeGitHub("maint", "admin:repo_hook,read:user,repo", "gho_admin_token");
  const r = await auth.completeSignIn(s, db, "connect", "code123", Date.now());
  assert.ok(r.ok);
  assert.equal(r.redirect, "/admin?connected=1");
  assert.equal((await auth.connection(db, s.sessionSecret))?.token, "gho_admin_token");
});

test("ordinary sign-in refreshes an existing connection for the same admin when GitHub grants repo scopes", async () => {
  const s = { ...runtime.settings(), ...GOOD };
  const db = await runtime.database();
  fakeGitHub("maint", "repo,admin:repo_hook,read:user", "gho_old");
  assert.ok((await auth.completeSignIn(s, db, "connect", "c", Date.now())).ok);
  fakeGitHub("maint", "repo,admin:repo_hook,read:user", "gho_fresh");
  assert.ok((await auth.completeSignIn(s, db, "signin", "c", Date.now())).ok);
  assert.equal((await auth.connection(db, s.sessionSecret))?.token, "gho_fresh");
});

test("ordinary sign-in with only read:user keeps the repo connection rather than storing an unusable token", async () => {
  const s = { ...runtime.settings(), ...GOOD };
  const db = await runtime.database();
  fakeGitHub("maint", "repo,admin:repo_hook,read:user", "gho_repo");
  await auth.completeSignIn(s, db, "connect", "c", Date.now());
  fakeGitHub("maint", "read:user", "gho_signin");
  assert.ok((await auth.completeSignIn(s, db, "signin", "c", Date.now())).ok);
  assert.equal((await auth.connection(db, s.sessionSecret))?.token, "gho_repo");
});

test("ordinary sign-in cannot establish a new connection or replace another admin's connection", async () => {
  const s = { ...runtime.settings(), ...GOOD, adminLogins: ["maint", "other"] };
  const db = await runtime.database();
  await db.run("DELETE FROM accounts");
  fakeGitHub("maint", "repo,admin:repo_hook,read:user", "gho_maint");
  assert.ok((await auth.completeSignIn(s, db, "signin", "c", Date.now())).ok);
  assert.equal(await auth.connection(db, s.sessionSecret), null);
  await auth.completeSignIn(s, db, "connect", "c", Date.now());
  fakeGitHub("other", "repo,admin:repo_hook,read:user", "gho_other");
  assert.ok((await auth.completeSignIn(s, db, "signin", "c", Date.now())).ok);
  const conn = await auth.connection(db, s.sessionSecret);
  assert.equal(conn?.login, "maint");
  assert.equal(conn?.token, "gho_maint");
});

test("GitHub authentication proceeds while the database is still initializing", { timeout: 2_000 }, async () => {
  const s = { ...runtime.settings(), ...GOOD };
  const db = await runtime.database();
  let release!: (value: typeof db) => void;
  const databaseReady = new Promise<typeof db>((resolve) => { release = resolve; });
  globalThis.fetch = (async (input, init) => {
    assert.equal(init?.cache, "no-store");
    if (String(input).includes("access_token")) return Response.json({ access_token: "gho_test", scope: "read:user" });
    release(db); // A serial database-first implementation would never get here.
    return Response.json({ login: "ann", name: null, avatar_url: null });
  }) as typeof fetch;
  const stages: string[] = [];
  const result = await auth.completeSignIn(s, databaseReady, "signin", "c", Date.now(), (name) => stages.push(name));
  assert.ok(result.ok);
  for (const name of ["github_exchange", "github_user", "database", "account_save"]) assert.ok(stages.includes(name));
});

test("connect is refused for non-admins and for missing scopes", async () => {
  const s = { ...runtime.settings(), ...GOOD };
  const db = await runtime.database();
  await db.run("DELETE FROM accounts");

  fakeGitHub("mallory", "repo,admin:repo_hook");
  const notAdmin = await auth.completeSignIn(s, db, "connect", "c", Date.now());
  assert.ok(!notAdmin.ok && /not in ADMIN_LOGINS/.test(notAdmin.error));

  fakeGitHub("maint", "repo");
  const noHooks = await auth.completeSignIn(s, db, "connect", "c", Date.now());
  assert.ok(!noHooks.ok && /admin:repo_hook/.test(noHooks.error));
  assert.equal(await auth.connection(db, s.sessionSecret), null);
});

test("repository listing identifies a rejected connection and tells the admin to reconnect", async () => {
  const s = { ...runtime.settings(), ...GOOD };
  const db = await runtime.database();
  await auth.rememberAccount(db, { login: "maint", name: null, avatar_url: null }, Date.now());
  await auth.saveConnection(db, s.sessionSecret, "maint", "gho_expired", "repo,admin:repo_hook", Date.now());
  globalThis.fetch = (async (_input, init) => {
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("User-Agent"), "ClaimBot");
    assert.equal(headers.get("Authorization"), "Bearer gho_expired");
    return Response.json({ message: "Bad credentials" }, { status: 401 });
  }) as typeof fetch;
  const response = await http.handle(async () => http.json(await listRepos(db, s)));
  assert.equal(response.status, 409);
  const { detail } = await response.json();
  assert.match(detail, /GitHub answered 401.*Bad credentials/);
  assert.match(detail, /Disconnect GitHub.*connect it again/);
  assert.doesNotMatch(detail, /gho_expired/);
});

test("repository errors distinguish rate limits, SSO, permissions and non-JSON responses", async () => {
  const s = { ...runtime.settings(), ...GOOD };
  const db = await runtime.database();
  await auth.rememberAccount(db, { login: "maint", name: null, avatar_url: null }, Date.now());
  await auth.saveConnection(db, s.sessionSecret, "maint", "gho_test", "repo,admin:repo_hook", Date.now());
  const cases = [
    { response: Response.json({ message: "API rate limit exceeded" }, { status: 403, headers: { "x-ratelimit-remaining": "0" } }), expected: /Wait before trying again/ },
    { response: Response.json({ message: "SSO required" }, { status: 403, headers: { "x-github-sso": "required" } }), expected: /organization's SSO/ },
    { response: Response.json({ message: "Forbidden" }, { status: 403 }), expected: /OAuth app restrictions/ },
    { response: new Response("upstream unavailable", { status: 503 }), expected: /GitHub answered 503.*No error message returned/ },
  ];
  for (const { response, expected } of cases) {
    globalThis.fetch = (async () => response) as typeof fetch;
    const result = await http.handle(async () => http.json(await listRepos(db, s)));
    assert.equal(result.status, 502);
    assert.match((await result.json()).detail, expected);
  }
});

test("a failed token exchange returns to the sign-in page with a message", async () => {
  const s = { ...runtime.settings(), ...GOOD };
  globalThis.fetch = (async () =>
    Response.json({ error: "bad_verification_code", error_description: "The code passed is incorrect or expired." })) as typeof fetch;
  const r = await auth.completeSignIn(s, await runtime.database(), "signin", "stale", Date.now());
  assert.ok(!r.ok);
  assert.equal(r.redirect, "/login");
  assert.match(r.ok ? "" : r.error, /incorrect or expired/);
});

// --- Supabase (PostgreSQL) in production ----------------------------------------------------------
test("production runs on Supabase only, and wants the CA to verify TLS", () => {
  const fatal = (patch: object) =>
    productionProblems({ ...loadSettings(), ...GOOD, ...patch })
      .filter((p) => p.fatal)
      .map((p) => p.setting);
  assert.deepEqual(fatal({ databaseUrl: "mysql://u:p@db:3306/claimbot" }), ["DATABASE_URL"]);
  assert.deepEqual(fatal({ databaseUrl: "sqlite:claimbot.db" }), ["DATABASE_URL"]);
  const noCa = productionProblems({ ...loadSettings(), ...GOOD, databaseCaCert: "" });
  assert.deepEqual(
    noCa.map((p) => [p.setting, p.fatal]),
    [["DATABASE_CA_CERT", false]],
  );
});

test("one schema, written once, becomes valid PostgreSQL", async () => {
  const { ddlFor } = await import("../src/server/schema.ts");
  const ddl = "CREATE TABLE IF NOT EXISTS t ( id {pk}, score DOUBLE NOT NULL, won TINYINT NOT NULL DEFAULT 0 )";
  const pg = ddlFor("postgres", ddl);
  assert.match(pg, /id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY/);
  assert.match(pg, /score DOUBLE PRECISION NOT NULL/);
  assert.match(pg, /won SMALLINT NOT NULL/);
  assert.doesNotMatch(ddlFor("postgres", "x DOUBLE PRECISION"), /PRECISION PRECISION/);
  assert.match(ddlFor("mysql", ddl), /AUTO_INCREMENT.*ENGINE=InnoDB/);
  assert.match(ddlFor("sqlite", ddl), /INTEGER PRIMARY KEY AUTOINCREMENT/);
});

test("TLS to Supabase: verified with the CA, encrypted without it, off for local databases", async () => {
  const { postgresConnection } = await import("../src/server/db.ts");
  const remote = "postgresql://postgres.ref:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require";
  const verified = postgresConnection(remote, "-----BEGIN CERTIFICATE-----x");
  assert.deepEqual(verified.ssl, { ca: "-----BEGIN CERTIFICATE-----x", rejectUnauthorized: true });
  assert.doesNotMatch(verified.connectionString, /sslmode/); // our ssl settings are not overridden
  assert.deepEqual(postgresConnection(remote).ssl, { rejectUnauthorized: false });
  assert.equal(postgresConnection("postgresql://postgres@127.0.0.1:5432/postgres").ssl, false);
});

// Runs only against PostgreSQL (npm run test:postgres).
test("Supabase's public API roles cannot read ClaimBot's tables", { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const { lockDownPostgres, ALL_TABLES } = await import("../src/server/schema.ts");
  const db = await runtime.database();
  // Recreate Supabase's setup: the two API roles, with access to everything in public.
  for (const role of ["anon", "authenticated"]) {
    const exists = await db.all("SELECT 1 FROM pg_roles WHERE rolname = ?", [role]);
    if (!exists.length) await db.run(`CREATE ROLE ${role} NOLOGIN`);
    await db.run(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await db.run(`GRANT ALL ON ALL TABLES IN SCHEMA public TO ${role}`);
  }

  await lockDownPostgres(db);

  const rls = await db.all<{ relname: string; relrowsecurity: boolean }>(
    `SELECT relname, relrowsecurity FROM pg_class WHERE relname IN (${ALL_TABLES.map(() => "?").join(", ")})`,
    ALL_TABLES,
  );
  assert.equal(rls.length, ALL_TABLES.length);
  assert.ok(
    rls.every((r) => r.relrowsecurity),
    "row level security is on for every table",
  );

  // As the API's anonymous role, every read is refused. (A transaction, so SET ROLE ends with it.)
  for (const table of ["accounts", "contributors", "notifications"]) {
    await assert.rejects(
      db.transaction(async (tx) => {
        await tx.run("SET LOCAL ROLE anon");
        await tx.all(`SELECT * FROM ${table}`);
      }),
      /permission denied/,
      `anon must not read ${table}`,
    );
  }
});
