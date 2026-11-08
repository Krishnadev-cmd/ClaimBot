// GitHub webhook payload -> one board function call.
//
// Two jobs: prove the request really came from GitHub (HMAC signature), then translate the
// payload into the plain arguments services/board.ts wants. The simulator builds payloads
// of the same shape and sends them through the same `dispatch`, so live and simulated runs
// share one code path.
//
// Subscribe the webhook to: Issues, Issue comments, Pull requests, Pull request reviews.

import { createHmac, timingSafeEqual } from "node:crypto";
import * as board from "../services/board.ts";
import type { Bot } from "../services/bot.ts";

/** GitHub sends `X-Hub-Signature-256: sha256=<hex HMAC of the raw body>`. */
export function verifySignature(secret: string, rawBody: string, header: string | null): boolean {
  if (!secret) return true; // no secret configured: accept (local development only)
  if (!header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(rawBody).digest("hex"));
  const given = Buffer.from(header.slice("sha256=".length));
  // timingSafeEqual: comparing in constant time, so the answer leaks nothing about the secret.
  return expected.length === given.length && timingSafeEqual(expected, given);
}

// The parts of GitHub's payloads we read. Everything else is ignored.
type User = { login: string };
export type Payload = {
  action?: string;
  repository?: { full_name: string };
  label?: { name: string };
  issue?: { number: number; title?: string; body?: string | null; html_url?: string; assignees?: User[]; pull_request?: unknown };
  comment?: { user: User; body?: string | null };
  pull_request?: { number: number; user?: User; body?: string | null; draft?: boolean; merged?: boolean };
  review?: { state?: string };
};

/** Returns a short description of what happened, for logs and the simulator. */
export async function dispatch(bot: Bot, event: string, p: Payload): Promise<string> {
  const repo = p.repository?.full_name ?? "";
  const action = p.action ?? "";
  const trigger = bot.settings.triggerLabel.toLowerCase();

  if (event === "issues" && p.issue) {
    const label = (p.label?.name ?? "").toLowerCase();
    if (action === "labeled" && label === trigger) {
      await board.issueLabeled(
        bot,
        repo,
        p.issue.number,
        p.issue.title ?? "",
        p.issue.body ?? "",
        p.issue.html_url ?? "",
        (p.issue.assignees ?? []).map((u) => u.login),
      );
      return "issue is on the board";
    }
    if (action === "unlabeled" && label === trigger) {
      await board.issueUnlabeled(bot, repo, p.issue.number);
      return "label removed";
    }
    if (action === "closed") {
      await board.issueClosed(bot, repo, p.issue.number);
      return "issue closed";
    }
  } else if (event === "issue_comment" && action === "created" && p.issue && p.comment) {
    if (p.issue.pull_request) return "comment on a PR, ignored";
    await board.comment(bot, repo, p.issue.number, p.comment.user.login, p.comment.body ?? "");
    return "comment handled";
  } else if (event === "pull_request" && p.pull_request) {
    const pr = p.pull_request;
    if (["opened", "ready_for_review", "reopened"].includes(action)) {
      await board.prOpened(bot, repo, pr.number, pr.user?.login ?? "", pr.body ?? "", Boolean(pr.draft));
      return "pr opened";
    }
    if (action === "synchronize") {
      await board.prUpdated(bot, repo, pr.number);
      return "pr updated";
    }
    if (action === "closed") {
      await board.prClosed(bot, repo, pr.number, Boolean(pr.merged));
      return "pr closed";
    }
  } else if (event === "pull_request_review" && action === "submitted" && p.pull_request) {
    if ((p.review?.state ?? "").toLowerCase() === "changes_requested") {
      await board.prChangesRequested(bot, repo, p.pull_request.number);
      return "changes requested";
    }
  }
  return "ignored";
}
