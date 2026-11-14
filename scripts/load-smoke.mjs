// Local service-layer workload only. Never loads .env or targets a hosted database.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const url = process.env.TEST_DATABASE_URL || "sqlite::memory:";
if (url !== "sqlite::memory:") {
  const parsed = new URL(url);
  if (!/^postgres(ql)?:$/.test(parsed.protocol) || !["127.0.0.1", "localhost"].includes(parsed.hostname)) {
    throw new Error("Load smoke test accepts only in-memory SQLite or localhost PostgreSQL");
  }
}
Object.assign(process.env, { APP_ENV: "development", APP_MODE: "simulate", DATABASE_URL: url, DATABASE_CA_CERT: "", LLM_ENABLED: "false", CLAIMERS: "anyone", DATABASE_POOL_MAX: "5" });
const runtime = await import("../src/server/runtime.ts");
const q = await import("../src/server/queries.ts");
const sim = await import("../src/server/sim.ts");
const db = await runtime.database();
try {
  // The workload owns this ephemeral database, not any user/production data.
  await sim.reset();
  const at = Date.now();
  await db.transaction(async (sql) => {
    for (let i = 1; i <= 500; i++) {
      const { insertId } = await sql.run("INSERT INTO issues (repo, number, title, body, status, created_at, updated_at, bidding_closes_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", ["load/sandbox", i, `Load issue ${i}`, "Synthetic fixture", "bidding", at, at, at + 172_800_000]);
      for (let b = 1; b <= 5; b++) await sql.run("INSERT INTO bids (issue_id, round, login, promised_hours, placed_at) VALUES (?, ?, ?, ?, ?)", [insertId, 1, `person-${b}`, 72, at]);
    }
  });
  const samples = [];
  // 100 board reads at each concurrency, with all rows materialized and verified.
  for (const concurrency of [1, 5, 20]) {
    const durations = [];
    let next = 0;
    let errors = 0;
    const start = performance.now();
    await Promise.all(Array.from({ length: concurrency }, async () => {
      while (next++ < 100) {
        const began = performance.now();
        try {
          const issues = await q.listIssues();
          assert.equal(issues.length, 500);
          assert.ok(issues.every((i) => i.offers === 5));
        } catch { errors++; }
        durations.push(performance.now() - began);
      }
    }));
    durations.sort((a, b) => a - b);
    const elapsed = performance.now() - start;
    const percentile = (p) => Number(durations[Math.ceil(durations.length * p) - 1].toFixed(2));
    samples.push({ concurrency, operations: durations.length, errors, p50Ms: percentile(0.5), p95Ms: percentile(0.95), p99Ms: percentile(0.99), operationsPerSecond: Number((durations.length * 1000 / elapsed).toFixed(2)) });
  }
  const report = { generatedAt: new Date().toISOString(), node: process.version, database: db.dialect === "postgres" ? "localhost PGlite via node-postgres" : "in-memory SQLite", scope: "Single-process service-layer reads; synthetic data; no HTTP, browser, GitHub, AI, remote network, or multi-instance load. Not a production capacity claim.", fixture: { issues: 500, bids: 2500 }, samples };
  const dir = new URL("../reports/", import.meta.url);
  await mkdir(dir, { recursive: true });
  const output = new URL(`local-load-${db.dialect}.json`, dir);
  await writeFile(output, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
  console.log(`Report: ${fileURLToPath(output)}`);
  if (samples.some((s) => s.errors)) process.exitCode = 1;
} finally {
  await db.close();
}
