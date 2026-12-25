// The production build in PRODUCTION mode on PostgreSQL: sign-in, permissions, webhooks,
// recovery after an outage and a crash, hostile input, and a short authenticated load.
//
//   npm run build && npm run test:prod      (PGlite; or set TEST_DATABASE_URL, local only)
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const url = process.env.TEST_DATABASE_URL ?? "";
if (!url || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) throw new Error("TEST_DATABASE_URL must be a disposable local PostgreSQL");
const port = 3118;
const origin = `http://127.0.0.1:${port}`;
const dir = mkdtempSync(join(tmpdir(), "claimbot-prod-"));
const secret = "webhook-secret-for-the-smoke-test";
const env = {
  ...process.env, NODE_ENV: "production", APP_ENV: "production", APP_MODE: "live", APP_URL: "https://claimbot.test", DATABASE_URL: url, DATABASE_CA_CERT: "",
  SESSION_SECRET: "session-secret-for-the-smoke-test-0123456789", ADMIN_LOGINS: "boss", ADMIN_TOKEN: "scheduler-token", GITHUB_TOKEN: "",
  GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret", GITHUB_WEBHOOK_SECRET: secret, LLM_ENABLED: "false", GROQ_API_KEY: "", TICK_SECONDS: "1",
  CLAIMERS: "anyone", ALLOW_PRIVATE_REPOS: "false", VERCEL: "0", FAKE_GITHUB_DIR: dir,
};
let child;
let output = "";
async function start(extra = {}) {
  output = "";
  child = spawn(process.execPath, ["--import", pathToFileURL(join(root, "scripts/fake-github.mjs")).href, "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)], { cwd: root, env: { ...env, ...extra }, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (c) => (output += c));
  child.stderr.on("data", (c) => (output += c));
}
async function ready() {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`server exited:\n${output}`);
    if (output.includes("Ready in") && (await fetch(`${origin}/api/health`).then((r) => r.ok, () => false))) return;
    await delay(200);
  }
  throw new Error(`server not ready:\n${output}`);
}
async function stop() {
  if (child?.exitCode === null && child.signalCode === null) { const gone = once(child, "exit"); child.kill("SIGKILL"); await gone; }
}
const checks = [];
async function check(name, work) {
  const at = performance.now();
  try { await work(); } catch (error) { error.message = `${name}: ${error.message}`; throw error; }
  checks.push({ name, passed: true, ms: Math.round(performance.now() - at) });
  console.log(`✔ ${name}`);
}
async function until(what, test) {
  for (let i = 0; i < 100; i++) { if (await test()) return; await delay(100); }
  throw new Error(`timed out waiting for ${what}`);
}
const github = () => (existsSync(join(dir, "log")) ? readFileSync(join(dir, "log"), "utf8") : "");
let ip = 0; // a new address each time, so checks do not use up each other's rate limit
const call = (path, { method = "GET", cookie, body, headers = {} } = {}) =>
  fetch(origin + path, { method, redirect: "manual", body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body), headers: { "x-forwarded-for": `10.0.${ip >> 8}.${ip++ & 255}`, ...(cookie ? { cookie } : {}), ...headers } });
const hook = (id, event, payload, key = secret) => {
  const body = JSON.stringify({ repository: { full_name: "acme/app", private: false }, ...payload });
  return call("/api/webhooks/github", { method: "POST", body, headers: { "x-github-event": event, "x-github-delivery": id, "x-hub-signature-256": `sha256=${createHmac("sha256", key).update(body).digest("hex")}` } });
};
const labeled = (number, repository) => ({ action: "labeled", label: { name: "help wanted" }, issue: { number, title: `Issue ${number}`, body: "<script>alert(1)</script>", assignees: [] }, ...(repository ? { repository } : {}) });
async function signIn(code, intent = "signin", as) {
  const first = await call(`/api/auth/github?intent=${intent}`, { cookie: as });
  assert.equal(first.status, 307);
  const oauth = first.headers.get("set-cookie");
  const state = new URL(first.headers.get("location")).searchParams.get("state");
  const back = await call(`/api/auth/github/callback?code=${code}&state=${state}`, { cookie: oauth.split(";")[0] });
  const session = back.headers.getSetCookie().find((c) => c.startsWith("claimbot_session="));
  return { back, session, cookie: session?.split(";")[0] };
}

try {
  await check("refuses to start when settings are missing", async () => {
    await start({ SESSION_SECRET: "", GITHUB_WEBHOOK_SECRET: "" });
    await until("the server to exit", () => child.exitCode !== null);
    assert.notEqual(child.exitCode, 0);
    assert.match(output, /SESSION_SECRET/);
  });
  await start();
  await ready();

  await check("signed out: pages redirect, APIs refuse, health says little", async () => {
    for (const p of ["/board", "/me", "/admin", "/calendar", "/contributors", "/issues/1"]) assert.equal((await call(p)).status, 307, p);
    for (const p of ["/api/issues", "/api/issues/1", "/api/contributors", "/api/rules", "/api/me/notifications"]) assert.equal((await call(p)).status, 401, p);
    for (const p of ["/api/admin/tick", "/api/admin/repos"]) assert.equal((await call(p, { method: "POST", body: {} })).status, 403, p);
    assert.deepEqual(Object.keys(await (await call("/api/health")).json()).sort(), ["agent", "status"]);
    for (const p of ["/", "/login", "/privacy", "/terms"]) assert.equal((await call(p)).status, 200, p);
  });
  await check("simulator and test users are closed", async () => {
    for (const p of ["/api/sim/reset", "/api/sim/story", "/api/sim/advance", "/api/sim/issues", "/api/auth/dev"]) assert.equal((await call(p, { method: "POST", body: { login: "maintainer" } })).status, 404, p);
    assert.equal((await call("/api/sim/state")).status, 404);
  });
  await check("security headers", async () => {
    const h = (await call("/")).headers;
    assert.match(h.get("content-security-policy"), /frame-ancestors 'none'/);
    assert.match(h.get("strict-transport-security"), /max-age=\d{7,}/);
    assert.equal(h.get("x-frame-options"), "DENY");
    assert.equal(h.get("x-powered-by"), null);
  });

  let ann, boss;
  await check("GitHub sign-in: state must match, cookie is locked down, roles hold", async () => {
    const forged = await call("/api/auth/github/callback?code=x&state=forged", { cookie: "claimbot_oauth=signin.other" });
    assert.match(forged.headers.get("location"), /error=/);
    assert.equal(forged.headers.getSetCookie().some((c) => c.startsWith("claimbot_session=")), false);
    ann = await signIn("member-code");
    for (const flag of [/HttpOnly/i, /Secure/i, /SameSite=lax/i]) assert.match(ann.session, flag);
    // Next streams this page, so "not found" arrives inside a 200: look at what it shows.
    assert.doesNotMatch(await (await call("/admin", { cookie: ann.cookie })).text(), /Webhook URL|ADMIN_LOGINS|Run agent routine/);
    assert.equal((await call("/api/admin/repos", { cookie: ann.cookie })).status, 403);
    assert.equal((await call("/api/auth/github?intent=connect", { cookie: ann.cookie })).status, 403);
    const [body, mac] = ann.cookie.split("=")[1].split(".");
    const forgedBody = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url")), login: "boss" })).toString("base64url");
    assert.equal((await call("/api/issues", { cookie: `claimbot_session=${forgedBody}.${mac}` })).status, 401);
    boss = await signIn("admin-code");
    boss = await signIn("admin-code", "connect", boss.cookie);
    assert.match(boss.back.headers.get("location"), /connected=1/);
  });
  await check("webhooks: signature required, answered fast, handled once, private repositories ignored", async () => {
    assert.equal((await hook("bad", "issues", labeled(1), "wrong")).status, 401);
    const at = performance.now();
    assert.equal((await hook("d1", "issues", labeled(1))).status, 202);
    assert.ok(performance.now() - at < 2000);
    assert.equal((await hook("d1", "issues", labeled(1))).status, 200);
    await hook("d2", "issues", labeled(2, { full_name: "acme/secret", private: true }));
    await until("the comment on GitHub", () => github().includes("/repos/acme/app/issues/1/comments"));
    const issues = await (await call("/api/issues", { cookie: ann.cookie })).json();
    assert.deepEqual(issues.map((i) => i.number), [1]);
    assert.equal(github().split("\n").filter((l) => l.includes("open for claims")).length, 1);
  });
  await check("a bid from the dashboard reaches GitHub", async () => {
    const res = await call("/api/me/bid", { method: "POST", cookie: ann.cookie, body: { issueId: 1, hours: 48, pitch: "I know this\u0000 code" } });
    assert.equal(res.status, 200, await res.text());
    assert.match(github(), /@ann\*\* replied from the ClaimBot dashboard/);
  });
  await check("GitHub down and the server killed: nothing is lost", async () => {
    writeFileSync(join(dir, "down"), "");
    assert.equal((await hook("d3", "issues", labeled(3))).status, 202);
    await until("the issue", async () => (await (await call("/api/issues", { cookie: ann.cookie })).json()).some((i) => i.number === 3));
    await stop();
    assert.doesNotMatch(github(), /issues\/3\//);
    rmSync(join(dir, "down"));
    await start();
    await ready();
    // The first retry is due 30 seconds after the failure; the server's own timer does it.
    const at = Date.now();
    while (!github().includes("/issues/3/comments")) { assert.ok(Date.now() - at < 60_000, "not delivered within a minute"); await delay(250); }
  });
  await check("the scheduler's token works, a wrong one does not, health reports the routine", async () => {
    assert.equal((await call("/api/admin/tick", { method: "POST", headers: { "x-admin-token": "nope" } })).status, 403);
    assert.equal((await call("/api/admin/tick", { method: "POST", headers: { "x-admin-token": "scheduler-token" } })).status, 200);
    assert.equal((await (await call("/api/health")).json()).agent, "ok");
  });
  await check("hostile input never causes a server error", async () => {
    const bad = [];
    const nasty = ["null", "[]", "{", '"x"', "{}", '{"issueId":"1; DROP TABLE issues","hours":"x"}', '{"issueId":1e99,"hours":-1}', '{"issueId":1,"hours":null,"kind":"__proto__","from":"x","until":{},"ids":["a",1e99],"on":1,"note":{"a":1}}', JSON.stringify({ issueId: 1, hours: 5, pitch: "\u0000\ud800".repeat(9), note: "\u0000" })];
    for (const p of ["/api/me/bid", "/api/me/reply", "/api/me/watch", "/api/me/away", "/api/me/notifications"])
      for (const body of nasty) { const r = await call(p, { method: "POST", cookie: ann.cookie, body }); if (r.status >= 500) bad.push(`${p} ${body} ${r.status}`); }
    const ids = ["0", "-1", "1.5", "99999999999", "abc", "%00", "%27%20OR%201=1", "%25zz", "..%2f..%2fetc", "%3Cscript%3E"];
    for (const id of ids)
      for (const p of ["/api/issues/", "/api/contributors/", "/api/badge/", "/api/calendar/", "/issues/", "/contributors/", "/api/me/bid/preview?issue=", "/api/issues?status="]) {
        const r = await call(p + id, { cookie: ann.cookie });
        const text = await r.text();
        if (r.status >= 500 || /<script>alert|syntax error|SELECT /.test(text.replace(/<script[^>]*>self\.__next[\s\S]*?<\/script>/g, ""))) bad.push(`${p}${id} ${r.status}`);
      }
    assert.deepEqual(bad, []);
  });
  await check("issue text from GitHub is escaped", async () => {
    const page = await (await call("/issues/1", { cookie: ann.cookie })).text();
    assert.doesNotMatch(page, /<script>alert\(1\)/);
    assert.match(page, /&lt;script&gt;alert\(1\)/);
  });
  await check("rate limits answer 429", async () => {
    const headers = { "x-forwarded-for": "203.0.113.9" };
    const codes = [];
    for (let i = 0; i < 25; i++) codes.push((await call("/api/auth/github", { headers })).status);
    assert.equal(codes.at(-1), 429);
  });
  const load = [];
  await check("authenticated load without errors", async () => {
    const paths = ["/board", "/api/issues", "/me", "/api/me/notifications", "/issues/1"];
    for (const users of [10, 25, 50]) {
      const times = [];
      let errors = 0;
      const end = performance.now() + 4000;
      await Promise.all(Array.from({ length: users }, async (_, u) => {
        for (let i = u; performance.now() < end; i++) {
          const at = performance.now();
          const r = await call(paths[i % paths.length], { cookie: ann.cookie });
          await r.arrayBuffer();
          if (r.status !== 200) errors++;
          times.push(performance.now() - at);
        }
      }));
      times.sort((a, b) => a - b);
      load.push({ users, requests: times.length, perSecond: Math.round(times.length / 4), p50: Math.round(times[times.length >> 1]), p95: Math.round(times[Math.floor(times.length * 0.95)]), errors });
    }
    console.table(load);
    assert.ok(load.every((l) => l.errors === 0));
  });
  await check("no secret in the server log", async () => {
    for (const s of [secret, env.SESSION_SECRET, "admin-token", "scheduler-token"]) assert.equal(output.includes(s), false, "a secret was logged");
  });
  mkdirSync(join(root, "reports"), { recursive: true });
  writeFileSync(join(root, "reports/prod-smoke.json"), JSON.stringify({ generatedAt: new Date().toISOString(), scope: "Production build and mode over localhost HTTP, PostgreSQL, stand-in GitHub. Load is one local machine, not a capacity claim.", checks, load }, null, 2) + "\n");
  console.log(`PASS: ${checks.length} checks`);
} catch (error) {
  console.error("--- server log ---\n" + output.slice(-3000));
  throw error;
} finally {
  await stop();
  rmSync(dir, { recursive: true, force: true });
}
