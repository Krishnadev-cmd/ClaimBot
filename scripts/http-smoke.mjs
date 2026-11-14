// Starts the built app locally with an ephemeral database and fake GitHub.
// This exercises HTTP routing and server rendering, not browser JavaScript or real OAuth.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { mkdir, writeFile } from "node:fs/promises";

const root = fileURLToPath(new URL("../", import.meta.url));
const port = 3117;
const origin = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port)], {
  cwd: root,
  env: { ...process.env, APP_ENV: "development", APP_MODE: "simulate", APP_URL: origin, DATABASE_URL: "sqlite::memory:", DATABASE_CA_CERT: "", SESSION_SECRET: "local-http-smoke-secret-".repeat(3), ADMIN_LOGINS: "maintainer", ADMIN_TOKEN: "", GITHUB_TOKEN: "", GITHUB_CLIENT_ID: "", GITHUB_CLIENT_SECRET: "", GITHUB_WEBHOOK_SECRET: "", LLM_ENABLED: "false", GROQ_API_KEY: "", TICK_SECONDS: "3600", VERCEL: "0" },
  stdio: ["ignore", "pipe", "pipe"],
});
const stopped = once(child, "exit");
let startupLog = "";
child.stdout.on("data", (chunk) => { startupLog = (startupLog + chunk).slice(-4000); });
child.stderr.on("data", () => {});
const checks = [];
async function check(name, work) {
  const start = performance.now();
  await work();
  checks.push({ name, passed: true, ms: Math.round(performance.now() - start) });
}
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error("Local app exited before becoming ready");
    try {
      // Wait for THIS child to bind, so a pre-existing service on this port is
      // never mistaken for our disposable test server.
      if (!startupLog.includes("Ready in")) { await delay(200); continue; }
      const response = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(1000) });
      if (response.ok) { ready = true; break; }
    } catch { /* Wait for local startup. */ }
    await delay(200);
  }
  assert.ok(ready, "Local app did not become ready");
  await check("signed-out dashboard redirects to login", async () => {
    const response = await fetch(`${origin}/board`, { redirect: "manual" });
    assert.equal(response.status, 307);
    assert.ok(response.headers.get("location")?.includes("/login"));
  });
  let cookie;
  await check("development sign-in sets an HTTP-only session", async () => {
    const response = await fetch(`${origin}/api/auth/dev`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ login: "maintainer" }) });
    assert.equal(response.status, 200);
    const header = response.headers.get("set-cookie");
    assert.ok(header?.toLowerCase().includes("httponly"));
    cookie = header.split(";")[0];
  });
  await check("demo seed and issue API agree", async () => {
    const response = await fetch(`${origin}/api/sim/story`, { method: "POST", headers: { cookie } });
    assert.equal(response.status, 200);
    const issues = await (await fetch(`${origin}/api/issues`, { headers: { cookie } })).json();
    assert.equal(issues.length, 4);
  });
  for (const path of ["/board", "/admin", "/me", "/calendar", "/contributors", "/rules"]) {
    await check(`server renders ${path}`, async () => {
      const response = await fetch(`${origin}${path}`, { headers: { cookie } });
      assert.equal(response.status, 200);
      const html = await response.text();
      assert.doesNotMatch(html, /The server could not load this page|Cannot reach the database/);
      assert.match(html, /<main/);
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    });
  }
  await check("advancing time assigns the expected demo winner", async () => {
    const response = await fetch(`${origin}/api/sim/advance`, { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ hours: 48 }) });
    assert.equal(response.status, 200);
    const issues = await (await fetch(`${origin}/api/issues`, { headers: { cookie } })).json();
    assert.equal(issues.find((i) => i.number === 101)?.holder, "ann");
  });
  const report = { generatedAt: new Date().toISOString(), scope: "Built Next.js app over localhost HTTP, development mode, SQLite, fake GitHub; excludes browser interaction and production OAuth.", checks };
  const dir = new URL("../reports/", import.meta.url);
  await mkdir(dir, { recursive: true });
  await writeFile(new URL("http-smoke.json", dir), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
} finally {
  child.kill();
  await stopped;
}
