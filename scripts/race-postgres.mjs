// Several server processes on one real PostgreSQL, all doing the same work at once.
// Proves what one process cannot: that instances never make competing decisions.
// PGlite has a single session, so this needs a real server:
//
//   TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/claimbot_test npm run test:race
//
// The database is wiped, so only a local one is accepted.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";

const WORKERS = 4;
const ISSUES = 30;
const PEOPLE = 12;
const REPO = "race/repo";
const url = process.env.TEST_DATABASE_URL ?? "";
if (!/^postgres(ql)?:/.test(url) || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
  throw new Error("Set TEST_DATABASE_URL to a disposable PostgreSQL on localhost");
}

if (process.send) await worker();
else await parent();

async function worker() {
  const runtime = await import("../src/server/runtime.ts");
  const { receiveWebhook } = await import("../src/server/github/receive.ts");
  const deliver = (id, event, payload) =>
    receiveWebhook({ deliveryId: id, event, signature: null, rawBody: JSON.stringify({ repository: { full_name: REPO }, ...payload }) });
  const numbers = Array.from({ length: ISSUES }, (_, i) => i + 1);
  const people = Array.from({ length: PEOPLE }, (_, i) => `p${i}`);
  const steps = {
    open: () => runtime.database(),
    label: () => Promise.all(numbers.map((n) => deliver(`label-${n}`, "issues", { action: "labeled", label: { name: "help wanted" }, issue: { number: n, title: `Issue ${n}`, body: "", assignees: [] } }))),
    // Every worker sends every claim under its own delivery id: the same offer, four times.
    claim: () => Promise.all(numbers.flatMap((n) => people.map((p) => deliver(`claim-${process.pid}-${n}-${p}`, "issue_comment", { action: "created", issue: { number: n }, comment: { user: { login: p }, body: "/claim 2 days" } })))),
    award: () => { runtime.advanceClock(49); return Promise.all([runtime.tick(), runtime.tick()]); },
    close: async () => (await runtime.database()).close(),
  };
  process.on("message", async (step) => {
    try {
      await steps[step]();
      process.send({ step, calls: runtime.fakeGitHub().calls });
    } catch (error) {
      process.send({ step, error: String(error?.stack ?? error) });
    }
    if (step === "close") process.exit(0);
  });
  process.send({ step: "ready" });
}

async function parent() {
  const { default: pg } = await import("pg");
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  await db.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  const env = { ...process.env, APP_ENV: "development", APP_MODE: "simulate", DATABASE_URL: url, DATABASE_CA_CERT: "", DATABASE_POOL_MAX: "3", LLM_ENABLED: "false", GITHUB_WEBHOOK_SECRET: "", CLAIMERS: "anyone", MAX_ACTIVE_ISSUES: "3", BIDDING_WINDOW_HOURS: "48" };
  const workers = Array.from({ length: WORKERS }, () => fork(fileURLToPath(import.meta.url), { env, silent: true }));
  const heard = (w) => new Promise((resolve, reject) => {
    w.once("message", (m) => (m.error ? reject(new Error(`${m.step}: ${m.error}`)) : resolve(m)));
    w.once("exit", (code) => code && reject(new Error(`worker exited with ${code}`)));
  });
  const all = async (step) => {
    const start = performance.now();
    const answers = await Promise.all(workers.map((w) => { const a = heard(w); w.send(step); return a; }));
    console.log(`${step}: ${Math.round(performance.now() - start)} ms`);
    return answers;
  };
  const one = async (sql) => Number((await db.query(sql)).rows[0].n);
  try {
    await Promise.all(workers.map(heard));
    await all("open"); // four cold starts migrate one empty database
    await all("label");
    assert.equal(await one("SELECT COUNT(*) n FROM issues"), ISSUES);
    await all("claim");
    assert.equal(await one("SELECT COUNT(*) n FROM webhook_deliveries WHERE state <> 'done'"), 0, "every delivery handled");
    assert.equal(await one("SELECT COUNT(*) n FROM bids"), ISSUES * PEOPLE, "one offer per person per round");
    const answers = await all("award");
    assert.equal(await one("SELECT COUNT(*) n FROM assignments"), ISSUES, "one holder per issue");
    assert.ok((await one("SELECT MAX(c) n FROM (SELECT COUNT(*) c FROM assignments GROUP BY login) t")) <= 3, "nobody above the limit");
    assert.equal(await one("SELECT COUNT(*) n FROM notifications WHERE kind = 'won'"), ISSUES);
    assert.equal(await one("SELECT COUNT(*) n FROM github_outbox"), 0, "everything was sent");
    const sent = answers.flatMap((a) => a.calls);
    assert.equal(sent.filter((c) => c.action === "assign").length, ISSUES, "each assignment sent once");
    assert.equal(sent.filter((c) => /open for claims/.test(c.body ?? "")).length, ISSUES, "each round announced once");
    await all("close");
    console.log(`PASS: ${WORKERS} processes, ${ISSUES} issues, ${WORKERS * ISSUES * PEOPLE} claims`);
  } finally {
    for (const w of workers) w.kill();
    await db.end();
  }
}
