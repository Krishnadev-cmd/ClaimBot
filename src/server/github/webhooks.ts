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
  repository?: { full_name: string; private?: boolean };
  label?: { name: string };
  issue?: { number: number; title?: string; body?: string | null; html_url?: string; assignees?: User[]; pull_request?: unknown };
  comment?: { user: User; body?: string | null };
  pull_request?: { number: number; user?: User; body?: string | null; draft?: boolean; merged?: boolean };
  review?: { state?: string };
};

/** Only the fields above: what is saved while a delivery waits to be handled. */
export function essentials(p: Payload): Payload {
  const user = (u?: User) => (u ? { login: u.login } : undefined);
  return {
    action: p.action,
    repository: p.repository && { full_name: p.repository.full_name, private: p.repository.private },
    label: p.label && { name: p.label.name },
    issue: p.issue && {
      number: p.issue.number,
      title: p.issue.title,
      body: p.issue.body,
      html_url: p.issue.html_url,
      assignees: p.issue.assignees?.map((u) => ({ login: u.login })),
      pull_request: p.issue.pull_request ? true : undefined,
    },
    comment: p.comment && { user: { login: p.comment.user.login }, body: p.comment.body },
    pull_request: p.pull_request && {
      number: p.pull_request.number,
      user: user(p.pull_request.user),
      body: p.pull_request.body,
      draft: p.pull_request.draft,
      merged: p.pull_request.merged,
    },
    review: p.review && { state: p.review.state },
  };
}

/** Returns a short description of what happened, for logs and the simulator. */
export async function dispatch(bot: Bot, event: string, p: Payload): Promise<string> {
  const repo = p.repository?.full_name ?? "";
  const action = p.action ?? "";
  // Everyone who signs in sees the whole board, so private work stays off it unless allowed.
  if (p.repository?.private && !bot.settings.allowPrivateRepos) return "private repository, ignored";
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
