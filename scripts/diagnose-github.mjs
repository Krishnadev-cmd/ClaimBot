// Read-only checks. Never print tokens, cookies, passwords, or raw request headers.
// Run: node --env-file-if-exists=.env scripts/diagnose-github.mjs
import { performance } from "node:perf_hooks";
import { connection } from "../src/server/auth.ts";
import { loadSettings } from "../src/server/config.ts";
import { openDatabase } from "../src/server/db.ts";

const s = loadSettings();
let db;
async function probe(label, token, path) {
  const start = performance.now();
  const response = await fetch(`https://api.github.com${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "ClaimBot", "X-GitHub-Api-Version": "2022-11-28" },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const data = await response.json().catch(() => null);
  console.log(JSON.stringify({ check: label, status: response.status, ms: Math.round(performance.now() - start), requestId: response.headers.get("x-github-request-id"), grantedScopes: response.headers.get("x-oauth-scopes"), ...(response.ok && path === "/user" ? { login: data?.login } : {}) }));
  return response.ok;
}

try {
  const start = performance.now();
  console.log(JSON.stringify({ appUrl: s.appUrl, databaseHost: /^postgres/.test(s.databaseUrl) ? new URL(s.databaseUrl).host : "local", poolMax: s.databasePoolMax, envTokenPresent: Boolean(s.githubToken) }));
  db = await openDatabase(s.databaseUrl, { caCert: s.databaseCaCert || undefined, poolMax: s.databasePoolMax });
  const stored = await connection(db, s.sessionSecret);
  console.log(JSON.stringify({ check: "database and stored connection", ms: Math.round(performance.now() - start), connected: Boolean(stored), ...(stored ? { login: stored.login, connectedAt: new Date(stored.connectedAt).toISOString(), scopes: stored.scopes, tokenKind: stored.token.startsWith("gho_") ? "OAuth App" : stored.token.startsWith("ghu_") ? "GitHub App user token (may require refresh)" : "other" } : {}) }));
  if (stored) {
    if (await probe("stored token /user", stored.token, "/user")) {
      await probe("stored token /user/repos", stored.token, "/user/repos?per_page=1");
    }
  }
  if (s.githubToken) await probe("GITHUB_TOKEN /user (agent override only)", s.githubToken, "/user");
} catch (error) {
  console.error(JSON.stringify({ check: "diagnostic failed", errorType: error?.name, code: error?.code ?? error?.cause?.code ?? null }));
  process.exitCode = 1;
} finally {
  if (db) await db.close();
}
