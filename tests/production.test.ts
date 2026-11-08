// Production safeguards: the start-up settings check, error responses, who may call which
// route, rate limits, schema migrations, the scheduler lease, and the whole GitHub sign-in
// flow against a stand-in for GitHub (no network).

import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { freshWorld, runtime } from "./helpers.ts";

const { loadSettings, productionProblems } = await import("../src/server/config.ts");
const http = await import("../src/server/http.ts");
const auth = await import("../src/server/auth.ts");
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
  databaseUrl: "mysql://claimbot:pw@db:3306/claimbot",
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

test("a failed token exchange returns to the sign-in page with a message", async () => {
  const s = { ...runtime.settings(), ...GOOD };
  globalThis.fetch = (async () =>
    Response.json({ error: "bad_verification_code", error_description: "The code passed is incorrect or expired." })) as typeof fetch;
  const r = await auth.completeSignIn(s, await runtime.database(), "signin", "stale", Date.now());
  assert.ok(!r.ok);
  assert.equal(r.redirect, "/login");
  assert.match(r.ok ? "" : r.error, /incorrect or expired/);
});
