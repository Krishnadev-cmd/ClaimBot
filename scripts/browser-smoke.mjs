// Real clicks in a real browser (installed Chrome) against the built app: the demo journey,
// a contributor's bid, sign-out, phone width, and an accessibility scan of every page.
//
//   npm run build && npm run test:browser      (SHOTS=<folder> also saves screenshots)
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("../", import.meta.url));
const axe = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const port = 3119;
const origin = `http://localhost:${port}`;
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], {
  cwd: root,
  env: { ...process.env, APP_ENV: "development", APP_MODE: "simulate", APP_URL: origin, DATABASE_URL: "sqlite::memory:", DATABASE_CA_CERT: "", SESSION_SECRET: "browser-smoke-secret-".repeat(3), ADMIN_LOGINS: "maintainer", ADMIN_TOKEN: "", GITHUB_TOKEN: "", GITHUB_WEBHOOK_SECRET: "", LLM_ENABLED: "false", GROQ_API_KEY: "", TICK_SECONDS: "3600", VERCEL: "0" },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
server.stdout.on("data", (c) => (log += c));
server.stderr.on("data", (c) => (log += c));
const failures = [];
const problems = [];
let browser;
async function step(name, work) {
  try { await work(); console.log(`✔ ${name}`); } catch (e) { failures.push(name); console.log(`✖ ${name}: ${e.message.split("\n").slice(0, 6).join(" | ")}`); }
}
try {
  for (let i = 0; !log.includes("Ready in"); i++) { assert.ok(i < 100 && server.exitCode === null, log); await delay(200); }
  browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  context.setDefaultTimeout(8000);
  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`${page.url()} ${e.message}`));
  page.on("console", (m) => m.type() === "error" && problems.push(`${page.url()} ${m.text()}`));
  const signIn = async (login) => {
    await page.goto(`${origin}/login`);
    await page.getByRole("button", { name: new RegExp(`^${login}`) }).click();
    await page.waitForURL(/\/(admin|board)/);
  };

  await step("a maintainer signs in, loads the demo and sees four issues", async () => {
    await signIn("maintainer");
    await page.getByRole("button", { name: "Load demo story" }).click();
    await page.waitForURL(/\/board/);
    await page.getByText("Invoice dates show in the wrong timezone").first().waitFor();
    await page.getByText("Search API is slow for long queries").first().waitFor();
  });
  await step("a contributor bids from the issue page", async () => {
    await signIn("zed");
    await page.goto(`${origin}/board`);
    await page.getByText("Invoice dates show in the wrong timezone").first().click();
    await page.waitForURL(/\/issues\/\d+/);
    await page.getByRole("button", { name: "1 week", exact: true }).click();
    await page.getByRole("button", { name: /^Claim for 7d/ }).click();
    await page.getByText("Your offer is in").first().waitFor();
  });
  await step("time moves on and the best offer wins", async () => {
    await page.getByRole("button", { name: "+2d" }).click();
    await page.getByText("gets this issue").first().waitFor();
    const issues = await (await context.request.get(`${origin}/api/issues`)).json();
    assert.equal(issues.find((i) => i.number === 101).holder, "ann");
  });
  await step("the loser finds a notification", async () => {
    await page.reload();
    await page.getByRole("button", { name: /notification/i }).first().click();
    await page.getByText("#101 went to @ann").first().waitFor();
  });
  await step("an unknown issue shows a not-found page", async () => {
    const res = await page.goto(`${origin}/issues/999999`);
    assert.ok(res.status() < 500);
    await page.getByText(/not found|does not exist|404/i).first().waitFor();
    problems.length = 0; // the browser reports the expected 404 itself
  });

  await signIn("maintainer");
  const pages = ["/", "/login", "/board", "/issues/1", "/me", "/calendar", "/contributors", "/contributors/ann", "/rules", "/admin", "/github-log", "/privacy", "/terms"];
  for (const path of pages) {
    await step(`${path}: accessible, and fits a phone`, async () => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(origin + path);
      await delay(400);
      await page.addScriptTag({ path: axe }).catch(async () => page.evaluate((await import("node:fs")).readFileSync(axe, "utf8")));
      const found = await page.evaluate(async () => (await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa"], preload: false })).violations.filter((v) => ["serious", "critical"].includes(v.impact)).map((v) => `${v.id} x${v.nodes.length} ${v.nodes[0].target} ${(v.nodes[0].any[0]?.message ?? "").slice(0, 140)}`));
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `desktop${path.replaceAll("/", "_")}.png`) });
      await page.setViewportSize({ width: 375, height: 800 });
      await delay(150);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `phone${path.replaceAll("/", "_")}.png`) });
      assert.deepEqual({ found, over: Math.max(0, over) }, { found: [], over: 0 }, JSON.stringify({ found, over }));
    });
  }
  await step("signing out closes the dashboard", async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${origin}/board`);
    await page.getByRole("button", { name: "Open user menu" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await page.waitForURL(/\/login/);
    await page.goto(`${origin}/board`);
    assert.match(page.url(), /\/login/);
  });
  await step("no errors in the browser console", async () => assert.deepEqual([...new Set(problems)], []));
} finally {
  await browser?.close();
  const gone = once(server, "exit");
  server.kill();
  await gone;
}
console.log(failures.length ? `FAIL: ${failures.length}` : "PASS");
process.exitCode = failures.length ? 1 : 0;
