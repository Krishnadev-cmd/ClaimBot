// Production hardening: bad input, delivery to GitHub, durable webhooks, private repositories
// and more than one server process. Runs on SQLite and (npm run test:postgres) PostgreSQL.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { REPO, comments, freshWorld, holder, issue, label, runtime, say, sim } from "./helpers.ts";

const auth = await import("../src/server/auth.ts");
const http = await import("../src/server/http.ts");
const me = await import("../src/server/me.ts");
const q = await import("../src/server/queries.ts");
const { receiveWebhook } = await import("../src/server/github/receive.ts");
const { enableRepo, listRepos } = await import("../src/server/repos.ts");
const { LiveGitHub } = await import("../src/server/github/client.ts");
const { resetLimits } = await import("../src/server/ratelimit.ts");
const { MIGRATIONS } = await import("../src/server/schema.ts");

beforeEach(async () => {
  resetLimits();
  await freshWorld();
});

const labeled = (id: string, repository: Record<string, unknown> = { full_name: REPO }) => ({
  deliveryId: id,
  event: "issues",
  signature: null,
  rawBody: JSON.stringify({ action: "labeled", repository, label: { name: "help wanted" }, issue: { number: 700, title: "Hardening", body: "", assignees: [] } }),
});

const rows = async (sql: string, params: unknown[] = []) => (await runtime.database()).all(sql, params);

// --- Input ---------------------------------------------------------------------------------
test("a zero or sub-hour promise from GitHub cannot win a round on speed", async () => {
  await label();
  await say("ben", "/claim 0h");
  await say("ann", "/claim 0.5 hours");
  assert.equal((await issue()).bids.length, 0);
  assert.match(comments(1).at(-1)!, /at least 1 hour/);
});

test("ids and bodies that make no sense are client errors, not server errors", async () => {
  for (const id of [NaN, 1.5, -1, 0, 1e20]) {
    await assert.rejects(me.placeBid("ann", id, 24, ""), { status: 404 });
    await assert.rejects(me.quickReply("ann", id, "working"), { status: 404 });
    await assert.rejects(me.setWatch("ann", id, true), { status: 404 });
    await assert.rejects(me.bidPreview("ann", id, 24), { status: 404 });
  }
  const post = (text: string) => new Request("http://localhost/api/me/bid", { method: "POST", body: text });
  for (const text of ["null", "[]", "7", '"x"', "{"]) {
    const res = await http.handle(async () => http.json(await http.body(post(text))));
    assert.equal(res.status, 400, text);
  }
  assert.throws(() => http.idFrom("99999999999999"), { status: 404 });
  await assert.rejects(me.quickReply("ann", 1, "toString" as never), { status: 400 });
  assert.equal(me.loginFromToken("%zz.abc"), null);
  await me.markRead("ann", [1e20, 1]);
});

test("signed-in writes are rate limited per person, reads are not", async () => {
  runtime.overrideSettings({ sessionSecret: "test-secret" });
  const cookie = `${auth.SESSION_COOKIE}=${auth.signSession("test-secret", auth.newSession(runtime.settings(), { login: "ann" }, Date.now()))}`;
  const send = (method: string) => http.signedIn(new Request("http://localhost/api/me/watch", { method, headers: { cookie } }), async () => http.json({}));
  const statuses: number[] = [];
  for (let i = 0; i < 40; i++) statuses.push((await send("POST")).status);
  assert.equal(statuses[0], 200);
  assert.equal(statuses.at(-1), 429);
  assert.equal((await send("GET")).status, 200);
});

// --- Private repositories -----------------------------------------------------------------------
test("a private repository never reaches the shared board unless allowed", async (t) => {
  const result = await receiveWebhook(labeled("private-1", { full_name: REPO, private: true }));
  assert.equal(result.status, 200);
  assert.equal((await q.listIssues()).length, 0);

  const db = await runtime.database();
  const s = { ...runtime.settings(), githubWebhookSecret: "test-hook-secret-0123456789" };
  await auth.rememberAccount(db, { login: "maint", name: null, avatar_url: null }, Date.now());
  await auth.saveConnection(db, s.sessionSecret, "maint", "tok", "repo,admin:repo_hook", Date.now());
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    calls.push(init.method ?? "GET");
    return Response.json({ id: 1, private: true });
  });
  await assert.rejects(enableRepo(db, s, "maint/secret", "maint", Date.now()), /private/);
  assert.ok(!calls.includes("POST"), "no webhook may be created");

  runtime.overrideSettings({ allowPrivateRepos: true });
  await receiveWebhook(labeled("private-2", { full_name: REPO, private: true }));
  assert.equal((await q.listIssues()).length, 1);
});

test("repository listing follows every page", async (t) => {
  const db = await runtime.database();
  await auth.rememberAccount(db, { login: "maint", name: null, avatar_url: null }, Date.now());
  await auth.saveConnection(db, runtime.settings().sessionSecret, "maint", "tok", "repo,admin:repo_hook", Date.now());
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const page = Number(new URL(url).searchParams.get("page") ?? 1);
    const size = page === 1 ? 100 : page === 2 ? 5 : 0;
    return Response.json(Array.from({ length: size }, (_, i) => ({ full_name: `maint/r${page}-${i}`, private: false, description: null, open_issues_count: 0, permissions: { admin: true } })));
  });
  assert.equal((await listRepos(db, runtime.settings())).length, 105);
});

// --- Delivery to GitHub (outbox) ------------------------------------------------------------------
/** Live mode against a scripted GitHub. */
function live(t: import("node:test").TestContext, answer: (method: string, path: string, body: Record<string, unknown>) => Response) {
  runtime.overrideSettings({ appMode: "live", githubToken: "tok" });
  const log: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    log.push(`${init.method} ${path}`);
    return answer(String(init.method), path, init.body ? JSON.parse(String(init.body)) : {});
  });
  return log;
}

test("a GitHub outage loses nothing: calls are kept and sent, in order, when it recovers", async (t) => {
  let up = false;
  const log = live(t, () => (up ? Response.json({}) : new Response("down", { status: 503 })));
  await label(5);
  assert.equal((await issue(5)).status, "bidding");
  assert.ok((await rows("SELECT id FROM github_outbox WHERE state = 'pending'")).length >= 2);

  up = true;
  log.length = 0;
  runtime.advanceClock(2);
  await runtime.tick();
  assert.deepEqual(log, [`POST /repos/${REPO}/issues/5/labels`, `POST /repos/${REPO}/issues/5/comments`]);
  assert.equal((await rows("SELECT id FROM github_outbox WHERE state = 'pending'")).length, 0);
});

test("a call GitHub refuses for good is parked for the admin and does not block the rest", async (t) => {
  const log = live(t, (_m, path) => (path.endsWith("/labels") ? new Response("no", { status: 422 }) : Response.json({})));
  await label(6);
  assert.ok(log.some((l) => l.endsWith("/comments")));
  const failed = await rows("SELECT last_error FROM github_outbox WHERE state = 'failed'");
  assert.equal(failed.length, 1);
  assert.equal((await q.getAdminInfo()).delivery.failed, 1);
});

test("an assignment GitHub silently ignores is reported, not assumed", async (t) => {
  live(t, () => Response.json({ assignees: [] }, { status: 201 }));
  await assert.rejects(new LiveGitHub("tok").assign(REPO, 1, "ann"), /did not assign/);
});

test("nothing is sent to GitHub for work that rolled back", async () => {
  await assert.rejects(runtime.run(async (bot) => {
    await bot.github.comment(REPO, 1, "must not be sent");
    throw new Error("rule failed");
  }), /rule failed/);
  assert.equal(comments().length, 0);
});

test("a failed collaborator check is retried, never read as 'not a collaborator'", async (t) => {
  let status = 500;
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status }));
  const gh = new LiveGitHub("tok");
  await assert.rejects(gh.isCollaborator(REPO, "ann"));
  status = 404;
  assert.equal(await gh.isCollaborator(REPO, "ann"), false);
  status = 204;
  assert.equal(await gh.isCollaborator(REPO, "ann"), true);
});

// --- Durable webhooks (inbox) ------------------------------------------------------------------------
test("a webhook that fails to process is kept and handled by a later tick, once", async (t) => {
  const db = await runtime.database();
  const mock = t.mock.method(db, "transaction", async () => { throw new Error("database hiccup"); });
  const first = await receiveWebhook(labeled("durable-1"));
  assert.equal(first.status, 202);
  mock.mock.restore();
  assert.equal((await q.listIssues()).length, 0);

  runtime.advanceClock(1);
  await runtime.tick();
  await runtime.tick();
  assert.equal((await q.listIssues()).length, 1);
  assert.equal((await receiveWebhook(labeled("durable-1"))).body.result, "duplicate delivery, ignored");
  // Payloads can hold comment text: they are dropped once handled.
  assert.equal((await rows("SELECT payload FROM webhook_deliveries WHERE id = ?", ["durable-1"]))[0].payload, null);
});

test("one broken issue does not stop the routine for the others", async (t) => {
  const bad = await sim.newIssue("bad");
  const good = await sim.newIssue("good");
  await sim.comment(bad, "ann", "/claim 1 day");
  await sim.comment(good, "ben", "/claim 1 day");
  const { Store } = await import("../src/server/store.ts");
  const getIssue = Store.prototype.getIssue;
  t.mock.method(Store.prototype, "getIssue", function (this: InstanceType<typeof Store>, id: number) {
    if (id === bad) throw new Error("corrupt row");
    return getIssue.call(this, id);
  });
  runtime.advanceClock(49);
  await assert.rejects(runtime.tick(), /corrupt row/);
  assert.equal((await q.getIssue(good))!.holder, "ben");
});

// --- The database holds the line -----------------------------------------------------------------------
test("the database refuses a second holder and a second offer in one round", async () => {
  const id = await sim.newIssue("constraints");
  await sim.comment(id, "ann", "/claim 1 day");
  const db = await runtime.database();
  await assert.rejects(db.run("INSERT INTO bids (issue_id, round, login, promised_hours, placed_at) VALUES (?, 1, 'ANN', 5, 1)", [id]));
  const assign = () => db.run("INSERT INTO assignments (issue_id, round, login, promised_hours, assigned_at, due_at) VALUES (?, 1, 'x', 5, 1, 1)", [id]);
  await assign();
  await assert.rejects(assign());
});

test("old duplicate rows are repaired by the migration instead of blocking start-up", async () => {
  const { openDatabase } = await import("../src/server/db.ts");
  const { migrate } = await import("../src/server/schema.ts");
  const db = await openDatabase("sqlite::memory:");
  const later = MIGRATIONS.splice(3);
  try {
    await migrate(db);
  } finally {
    MIGRATIONS.push(...later);
  }
  await db.run("INSERT INTO issues (id, repo, number, body, status, created_at, updated_at) VALUES (1, 'o/r', 1, '', 'assigned', 1, 1)");
  for (const [login, won] of [["ann", 0], ["Ann", 1], ["ben", 0]]) await db.run("INSERT INTO bids (issue_id, round, login, promised_hours, placed_at, won) VALUES (1, 1, ?, 5, 1, ?)", [login, won]);
  for (const login of ["ann", "ben"]) await db.run("INSERT INTO assignments (issue_id, round, login, promised_hours, assigned_at, due_at) VALUES (1, 1, ?, 5, 1, 1)", [login]);
  await migrate(db);
  assert.deepEqual((await db.all("SELECT login FROM bids ORDER BY id")).map((r) => r.login), ["Ann", "ben"]);
  const held = await db.all("SELECT login, outcome FROM assignments ORDER BY id");
  assert.deepEqual(held.map((r) => r.outcome), [null, "cancelled"]);
  await db.close();
});

test("holder() still agrees after the round", async () => {
  await label();
  await say("ann", "/claim 2 days");
  await sim.advance(48);
  assert.equal(holder(await issue())?.login, "ann");
});
