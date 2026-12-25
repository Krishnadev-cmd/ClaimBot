import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { freshWorld, runtime, sim, REPO } from "./helpers.ts";

const auth = await import("../src/server/auth.ts");
const http = await import("../src/server/http.ts");
const q = await import("../src/server/queries.ts");
const { receiveWebhook } = await import("../src/server/github/receive.ts");
const { enableRepo } = await import("../src/server/repos.ts");

beforeEach(freshWorld);

const delivery = (id = "burst-delivery") => ({
  deliveryId: id,
  event: "issues",
  signature: null,
  rawBody: JSON.stringify({ action: "labeled", repository: { full_name: REPO }, label: { name: "help wanted" }, issue: { number: 900, title: "Reliability check", body: "", assignees: [] } }),
});

test("health detects an outage after the database was initialized", async (t) => {
  const db = await runtime.database();
  await q.getHealth();
  t.mock.method(db, "all", async () => { throw new Error("connection lost"); });
  await assert.rejects(q.getHealth(), /connection lost/);
});

test("an agent failure reaches its caller rather than reporting success", async () => {
  const db = await runtime.database();
  await auth.dropConnection(db);
  runtime.overrideSettings({ appMode: "live", githubToken: "" });
  await assert.rejects(runtime.tick(), /No GitHub access/);
});

test("a malformed percent-encoded session cookie is treated as signed out", () => {
  assert.equal(http.sessionOf(new Request("http://localhost/api/issues", { headers: { cookie: "claimbot_session=%" } })), null);
});

test("removing an admin revokes access even while their old signed cookie remains valid", async () => {
  runtime.overrideSettings({ appEnv: "production", adminLogins: ["maint"], sessionSecret: "test-secret" });
  const cookie = auth.signSession("test-secret", auth.newSession(runtime.settings(), { login: "maint" }, Date.now()));
  runtime.overrideSettings({ adminLogins: [] });
  const request = new Request("http://localhost/api/admin/repos", { headers: { cookie: `${auth.SESSION_COOKIE}=${cookie}` } });
  const response = await http.adminOnly(request, async () => http.json({ secret: true }));
  assert.equal(response.status, 403);
});

test("25 concurrent copies of one webhook produce one issue and one opening comment", async () => {
  const results = await Promise.all(Array.from({ length: 25 }, () => receiveWebhook(delivery())));
  assert.ok(results.every((r) => r.status === 200));
  assert.equal(results.filter((r) => r.body.result === "issue is on the board").length, 1);
  assert.equal((await q.listIssues()).length, 1);
  assert.equal(runtime.fakeGitHub().calls.filter((c) => c.action === "comment").length, 1);
});

test("a webhook without a delivery ID cannot bypass deduplication", async () => {
  assert.equal((await receiveWebhook(delivery(""))).status, 400);
  assert.equal((await q.listIssues()).length, 0);
});

test("valid JSON that is not an object is rejected before processing", async () => {
  for (const rawBody of ["null", "[]", "123", '"text"']) {
    assert.equal((await receiveWebhook({ ...delivery(), rawBody })).status, 400);
  }
});

test("a business constraint conflict is not acknowledged as an already delivered webhook", async (t) => {
  const db = await runtime.database();
  const transaction = db.transaction.bind(db);
  t.mock.method(db, "transaction", (fn: Parameters<typeof db.transaction>[0]) => transaction((sql) => fn({
    ...sql,
    async run(text, params) {
      if (/^INSERT INTO issues\b/i.test(text)) throw Object.assign(new Error("issue conflict"), { code: "23505" });
      return sql.run(text, params);
    },
  })));
  const answer = await receiveWebhook(delivery());
  assert.equal(answer.status, 202);
  assert.doesNotMatch(String(answer.body.result), /duplicate/);
  const [saved] = await db.all("SELECT state, last_error FROM webhook_deliveries WHERE id = ?", ["burst-delivery"]);
  assert.deepEqual({ ...saved }, { state: "pending", last_error: "issue conflict" }); // kept for a retry
});

test("overlapping routine calls produce one winner and one winning notification on one instance", async () => {
  const id = await sim.newIssue("Concurrent routine test");
  await sim.comment(id, "ann", "/claim 3 days");
  runtime.advanceClock(48);
  await Promise.all(Array.from({ length: 20 }, () => runtime.tick()));
  const issue = (await q.getIssue(id))!;
  assert.equal(issue.status, "assigned");
  assert.equal(issue.assignments.length, 1);
  const db = await runtime.database();
  const notices = await db.all<{ n: number }>("SELECT COUNT(*) AS n FROM notifications WHERE login = ? AND kind = ?", ["ann", "won"]);
  assert.equal(Number(notices[0].n), 1);
});

test("a failed transaction rolls back and does not poison the write queue", async () => {
  await assert.rejects(runtime.run(async (bot) => {
    await bot.contributor("rollback-person");
    await bot.store.flush();
    throw new Error("injected failure");
  }), /injected failure/);
  const db = await runtime.database();
  assert.equal((await db.all("SELECT login FROM contributors WHERE login = ?", ["rollback-person"])).length, 0);
  const id = await sim.newIssue("Next request succeeds");
  assert.equal((await q.getIssue(id))?.title, "Next request succeeds");
});

test("GitHub webhook validation failure cannot mark a repository active", async (t) => {
  const db = await runtime.database();
  const s = { ...runtime.settings(), githubWebhookSecret: "test-hook-secret" };
  await auth.rememberAccount(db, { login: "maint", name: null, avatar_url: null }, Date.now());
  await auth.saveConnection(db, s.sessionSecret, "maint", "test-token", "repo,admin:repo_hook", Date.now());
  t.mock.method(globalThis, "fetch", async () => Response.json({ message: "Validation Failed" }, { status: 422 }));
  await assert.rejects(enableRepo(db, s, "load/invalid-webhook", "maint", Date.now()), /422/);
  assert.equal((await db.all("SELECT full_name FROM repositories WHERE full_name = ?", ["load/invalid-webhook"])).length, 0);
});
