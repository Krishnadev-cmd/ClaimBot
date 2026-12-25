// Turning ClaimBot on for a repository (production, admin page).
//
// With the connected admin's token (scope admin:repo_hook), enabling a repository creates
// its webhook for you: the right URL, the shared secret and the four events. Disabling
// deletes that webhook again. A repository set up by hand keeps working too; it simply
// does not appear as "enabled here".

import { connection } from "./auth.ts";
import type { Settings } from "./config.ts";
import type { Sql } from "./db.ts";

export const HOOK_EVENTS = ["issues", "issue_comment", "pull_request", "pull_request_review"];

export class RepoError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type RepoRow = { full_name: string; private: boolean; description: string | null; enabled: boolean; open_issues: number };

export function webhookUrl(settings: Settings): string {
  return `${settings.appUrl}/api/webhooks/github`;
}

async function token(sql: Sql, settings: Settings): Promise<string> {
  const conn = await connection(sql, settings.sessionSecret);
  if (!conn) throw new RepoError(409, "Connect GitHub first");
  return conn.token;
}

async function gh(tok: string, method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(`https://api.github.com${path}`, {
    method,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${tok}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "ClaimBot",
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
}

export async function enabledRepos(sql: Sql): Promise<{ full_name: string; enabled_by: string; enabled_at: number }[]> {
  return sql.all("SELECT full_name, enabled_by, enabled_at FROM repositories ORDER BY full_name");
}

/** Repositories the connected account administers, marked with whether ClaimBot is on. */
export async function listRepos(sql: Sql, settings: Settings): Promise<RepoRow[]> {
  const tok = await token(sql, settings);
  const page = (n: number) => gh(tok, "GET", `/user/repos?per_page=100&page=${n}&sort=pushed&affiliation=owner,collaborator,organization_member`);
  const res = await page(1);
  if (!res.ok) {
    const data: unknown = await res.json().catch(() => null);
    const message = data && typeof data === "object" && "message" in data && typeof data.message === "string"
      ? data.message.slice(0, 400).split(tok).join("[redacted]")
      : "No error message returned";
    let hint = "Try again later. If this persists, check the connected account's repository access.";
    if (res.status === 401) {
      hint = "The saved GitHub token was revoked or has expired. Press Reconnect GitHub to replace it; signing in again is not enough.";
    } else if (res.status === 429 || res.headers.get("x-ratelimit-remaining") === "0" || /rate limit/i.test(message)) {
      hint = "GitHub rate limit reached. Wait before trying again; reconnecting will not reset the limit.";
    } else if (res.headers.has("x-github-sso")) {
      hint = "Authorize the connected GitHub account's OAuth access for your organization's SSO, then try again.";
    } else if (res.status === 403) {
      hint = "Check your organization's OAuth app restrictions and the connected account's repository permissions.";
    }
    const requestId = res.headers.get("x-github-request-id");
    console.error("[github repos]", { status: res.status, requestId });
    throw new RepoError(res.status === 401 ? 409 : 502, `GitHub answered ${res.status} listing repositories: ${message}. ${hint}`);
  }
  type Found = { full_name: string; private: boolean; description: string | null; open_issues_count: number; permissions?: { admin?: boolean } };
  const repos = (await res.json()) as Found[];
  // GitHub gives 100 at a time; 1,000 is plenty for one picker.
  for (let n = 2; n <= 10 && repos.length === (n - 1) * 100; n++) {
    const more = await page(n);
    if (!more.ok) break; // show what we have
    repos.push(...((await more.json()) as Found[]));
  }
  const on = new Set((await enabledRepos(sql)).map((r) => r.full_name.toLowerCase()));
  return repos
    .filter((r) => r.permissions?.admin) // creating a webhook needs admin rights on the repository
    .map((r) => ({
      full_name: r.full_name,
      private: r.private,
      description: r.description,
      open_issues: r.open_issues_count,
      enabled: on.has(r.full_name.toLowerCase()),
    }));
}

export async function enableRepo(sql: Sql, settings: Settings, fullName: string, by: string, now: number): Promise<void> {
  if (!/^[\w.-]+\/[\w.-]+$/.test(fullName)) throw new RepoError(400, "not a repository name");
  if (!settings.githubWebhookSecret) throw new RepoError(409, "Set GITHUB_WEBHOOK_SECRET first, so GitHub signs every event");
  const tok = await token(sql, settings);
  if (!settings.allowPrivateRepos) {
    const found = await gh(tok, "GET", `/repos/${fullName}`);
    if (!found.ok) throw new RepoError(502, `GitHub answered ${found.status} reading the repository`);
    if (((await found.json()) as { private?: boolean }).private) {
      throw new RepoError(409, "This repository is private, and everyone who signs in can see the board. Set ALLOW_PRIVATE_REPOS=true if that is fine here.");
    }
  }
  const res = await gh(tok, "POST", `/repos/${fullName}/hooks`, {
    name: "web",
    active: true,
    events: HOOK_EVENTS,
    config: { url: webhookUrl(settings), content_type: "json", secret: settings.githubWebhookSecret, insecure_ssl: "0" },
  });
  // 422 can mean any validation failure, not just an existing webhook. Do not
  // report a repository as active unless GitHub confirms webhook creation.
  if (!res.ok) throw new RepoError(502, `GitHub answered ${res.status} creating the webhook: ${await res.text()}`);
  const hookId = Number(((await res.json()) as { id: number }).id);
  await sql.run("DELETE FROM repositories WHERE LOWER(full_name) = ?", [fullName.toLowerCase()]);
  await sql.run("INSERT INTO repositories (full_name, hook_id, enabled_by, enabled_at) VALUES (?, ?, ?, ?)", [fullName, hookId, by, now]);
}

export async function disableRepo(sql: Sql, settings: Settings, fullName: string): Promise<void> {
  const row = (
    await sql.all<{ hook_id: number | null }>("SELECT hook_id FROM repositories WHERE LOWER(full_name) = ?", [fullName.toLowerCase()])
  )[0];
  if (!row) return;
  if (row.hook_id) {
    const res = await gh(await token(sql, settings), "DELETE", `/repos/${fullName}/hooks/${row.hook_id}`);
    if (!res.ok && res.status !== 404) throw new RepoError(502, `GitHub answered ${res.status} deleting the webhook`);
  }
  await sql.run("DELETE FROM repositories WHERE LOWER(full_name) = ?", [fullName.toLowerCase()]);
}
