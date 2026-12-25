// The outbox: every change ClaimBot makes on GitHub goes through a table first.
//
//     1. while a rule runs, its GitHub calls are only collected (OutboxGitHub)
//     2. they are saved in the same transaction as the board change
//     3. after the commit they are sent, oldest first, and removed once GitHub accepts them
//
// So a rule that rolls back sends nothing, and a GitHub outage, rate limit or restart loses
// nothing: what was not sent stays in the table and the agent's routine tries again.
//
// Calls about one issue are sent strictly in order (unassign before assign). Delivery is "at
// least once": if the process dies between GitHub's answer and our delete, one call repeats.

import type { Database, Sql } from "../db.ts";
import { GitHubError, type GitHubClient } from "./client.ts";

type Action = "comment" | "assign" | "unassign" | "add_label" | "remove_label";
export type QueuedCall = { action: Action; repo: string; number: number; content: string };

const MINUTE = 60_000;
/** While one process sends a call, others leave it alone for this long. */
const CLAIM_MS = MINUTE;
/** With the delays below, about 14 hours of trying. */
const MAX_ATTEMPTS = 20;

/** 30s, 1m, 2m ... at most an hour. */
export const retryDelay = (attempts: number) => Math.min(60 * MINUTE, 30_000 * 2 ** Math.max(0, attempts - 1));

/** What the rules get: writes are collected, the one read goes straight to GitHub. */
export class OutboxGitHub implements GitHubClient {
  readonly calls: QueuedCall[] = [];
  private real: GitHubClient;

  constructor(real: GitHubClient) {
    this.real = real;
  }

  private async queue(action: Action, repo: string, number: number, content: string): Promise<void> {
    this.calls.push({ action, repo, number, content });
  }

  comment(repo: string, number: number, body: string) {
    return this.queue("comment", repo, number, body);
  }
  assign(repo: string, number: number, login: string) {
    return this.queue("assign", repo, number, login);
  }
  unassign(repo: string, number: number, login: string) {
    return this.queue("unassign", repo, number, login);
  }
  addLabel(repo: string, number: number, label: string) {
    return this.queue("add_label", repo, number, label);
  }
  removeLabel(repo: string, number: number, label: string) {
    return this.queue("remove_label", repo, number, label);
  }
  isCollaborator(repo: string, login: string) {
    return this.real.isCollaborator(repo, login);
  }
}

export async function saveCalls(sql: Sql, calls: QueuedCall[], now: number): Promise<void> {
  for (const c of calls) {
    await sql.run("INSERT INTO github_outbox (action, repo, number, content, next_attempt_at, created_at) VALUES (?, ?, ?, ?, ?, ?)", [
      c.action,
      c.repo,
      c.number,
      c.content,
      now,
      now,
    ]);
  }
}

function send(client: GitHubClient, c: QueuedCall): Promise<void> {
  switch (c.action) {
    case "comment":
      return client.comment(c.repo, c.number, c.content);
    case "assign":
      return client.assign(c.repo, c.number, c.content);
    case "unassign":
      return client.unassign(c.repo, c.number, c.content);
    case "add_label":
      return client.addLabel(c.repo, c.number, c.content);
    case "remove_label":
      return client.removeLabel(c.repo, c.number, c.content);
  }
}

/** Send everything that is due, until done or out of time. Safe to run in several processes. */
export async function drainOutbox(db: Database, client: GitHubClient, now: () => number, budgetMs = 20_000): Promise<void> {
  const stopAt = Date.now() + budgetMs;
  while (Date.now() < stopAt) {
    // The oldest due call whose issue has no older call still waiting.
    const row = (
      await db.all<QueuedCall & { id: number; attempts: number; next_attempt_at: number }>(
        `SELECT o.* FROM github_outbox o
         WHERE o.state = 'pending' AND o.next_attempt_at <= ? AND NOT EXISTS (
           SELECT 1 FROM github_outbox p WHERE p.state = 'pending' AND p.repo = o.repo AND p.number = o.number AND p.id < o.id)
         ORDER BY o.id LIMIT 1`,
        [now()],
      )
    )[0];
    if (!row) return;
    const attempts = Number(row.attempts) + 1;
    const claimed = await db.run(
      "UPDATE github_outbox SET attempts = ?, next_attempt_at = ? WHERE id = ? AND state = 'pending' AND attempts = ? AND next_attempt_at = ?",
      [attempts, now() + CLAIM_MS, row.id, row.attempts, row.next_attempt_at],
    );
    if (!claimed.changes) continue; // another process took it

    try {
      await send(client, { ...row, number: Number(row.number) });
    } catch (error) {
      const known = error instanceof GitHubError ? error : null;
      const failed = known?.permanent || attempts >= MAX_ATTEMPTS;
      const message = String(error instanceof Error ? error.message : error).slice(0, 500);
      console.error(`github ${row.action} on ${row.repo}#${row.number} ${failed ? "failed for good" : `failed, attempt ${attempts}`}: ${message}`);
      await db.run("UPDATE github_outbox SET state = ?, next_attempt_at = ?, last_error = ? WHERE id = ?", [
        failed ? "failed" : "pending",
        now() + Math.max(retryDelay(attempts), known?.retryAfterMs ?? 0),
        message,
        row.id,
      ]);
      continue;
    }
    await db.run("DELETE FROM github_outbox WHERE id = ?", [row.id]);
  }
}
