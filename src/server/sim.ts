// Simulate mode only: play GitHub yourself and fast-forward time.
//
// Every action builds a payload shaped exactly like GitHub's webhook and sends it through
// the same `dispatch()` that real webhooks use. So what you see in the simulator is what
// would happen on a real repository.

import { TRUST_PRIOR } from "./core/scoring.ts";
import { dispatch, type Payload } from "./github/webhooks.ts";
import { SIM_OUTSIDER, SIM_REPO } from "./sim-cast.ts";
import { advanceClock, fakeGitHub, resetClock, run, settings, tick } from "./runtime.ts";
import { ALL_TABLES_CHILD_FIRST } from "./schema.ts";
import * as market from "./services/market.ts";

/** Thrown for a bad simulator request; the route turns it into an HTTP error. */
export class SimError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// --- Payload builders (the same shapes GitHub sends) -------------------------------------
const repository = { full_name: SIM_REPO };

function issueEvent(action: string, number: number, title = "", body = "", assignees: string[] = []): Payload {
  return {
    action,
    repository,
    label: { name: settings().triggerLabel },
    issue: {
      number,
      title,
      body,
      html_url: `https://github.com/${SIM_REPO}/issues/${number}`,
      assignees: assignees.map((login) => ({ login })),
    },
  };
}

function commentEvent(number: number, login: string, body: string): Payload {
  return { action: "created", repository, issue: { number }, comment: { user: { login }, body } };
}

function prEvent(action: string, prNumber: number, author: string, issueNumber: number, draft = false, merged = false): Payload {
  return { action, repository, pull_request: { number: prNumber, user: { login: author }, draft, merged, body: `Fixes #${issueNumber}` } };
}

function reviewEvent(prNumber: number, state: string): Payload {
  return { action: "submitted", repository, pull_request: { number: prNumber }, review: { state } };
}

function send(event: string, payload: Payload): Promise<string> {
  return run((bot) => dispatch(bot, event, payload));
}

// --- Actions ----------------------------------------------------------------------------------
/** Move time forward one hour at a time, ticking after each hour, so nothing is skipped
 *  (asked -> warned -> released are separate moves you can watch). */
export async function advance(hours: number): Promise<void> {
  if (!(hours > 0 && hours <= 24 * 14)) throw new SimError(422, "hours must be between 0 and 336");
  const steps = [...Array(Math.floor(hours)).fill(1), ...(hours % 1 ? [hours % 1] : [])];
  for (const step of steps) {
    advanceClock(step);
    await tick();
  }
}

/** Delete everything and put the clock back to real time. */
export async function reset(): Promise<void> {
  await run(async (bot) => {
    for (const table of ALL_TABLES_CHILD_FIRST) await bot.store.sql.run(`DELETE FROM ${table}`);
  });
  resetClock();
  const fake = fakeGitHub();
  fake.calls.length = 0;
  fake.outsiders.clear();
  fake.outsiders.add(SIM_OUTSIDER);
}

export async function newIssue(title: string, body = "", assignee?: string): Promise<number> {
  title = title.trim();
  if (!title || title.length > 200) throw new SimError(422, "title must be 1 to 200 characters");
  const number = await run(async (bot) => {
    const rows = await bot.store.sql.all<{ n: number | null }>("SELECT MAX(number) AS n FROM issues");
    return (Number(rows[0]?.n ?? 0) || 100) + 1;
  });
  await send("issues", issueEvent("labeled", number, title, body, assignee ? [assignee] : []));
  return run(async (bot) => (await bot.store.findIssue(SIM_REPO, number))!.id);
}

export async function comment(issueId: number, login: string, body: string): Promise<string> {
  login = login.trim();
  if (!login || login.length > 39) throw new SimError(422, "login must be 1 to 39 characters");
  if (!body.trim() || body.length > 2000) throw new SimError(422, "comment must be 1 to 2000 characters");
  return send("issue_comment", commentEvent(await issueNumber(issueId), login, body));
}

export type PrAction = "open" | "draft" | "request_changes" | "push" | "merge" | "close";
export const PR_ACTIONS: PrAction[] = ["open", "draft", "request_changes", "push", "merge", "close"];

/** Act as the current holder on their pull request. */
export async function pullRequest(issueId: number, action: PrAction): Promise<string> {
  if (!PR_ACTIONS.includes(action)) throw new SimError(422, `action must be one of ${PR_ACTIONS.join(", ")}`);
  const info = await run(async (bot) => {
    const issue = await bot.store.getIssue(issueId);
    const a = issue ? bot.holder(issue) : null;
    return issue && a ? { number: issue.number, login: a.login, openPr: a.prNumber } : null;
  });
  if (!info) throw new SimError(409, "nobody holds this issue");

  const pr = info.openPr ?? 1000 + info.number;
  if (action === "open" || action === "draft") {
    return send("pull_request", prEvent("opened", pr, info.login, info.number, action === "draft"));
  }
  if (info.openPr === null) throw new SimError(409, "open a PR first");
  if (action === "request_changes") return send("pull_request_review", reviewEvent(pr, "changes_requested"));
  if (action === "push") return send("pull_request", prEvent("synchronize", pr, info.login, info.number));
  return send("pull_request", prEvent("closed", pr, info.login, info.number, false, action === "merge"));
}

export async function unlabel(issueId: number): Promise<string> {
  return send("issues", issueEvent("unlabeled", await issueNumber(issueId)));
}

/** Reset, then load four issues that together show every part of ClaimBot. */
export async function story(): Promise<void> {
  await reset();
  await seedPeople();

  // 1. A fresh round with three offers. Ann wins on trust although Ben is faster.
  await send(
    "issues",
    issueEvent(
      "labeled",
      101,
      "Invoice dates show in the wrong timezone",
      "Dates on /invoices use the server timezone instead of the user's. Probably in `formatDate()` in utils/time.ts.",
    ),
  );
  await send("issue_comment", commentEvent(101, "ben", "/claim 1 day easy one"));
  await send("issue_comment", commentEvent(101, "ann", "/claim 3 days I wrote the original date utils"));
  await send("issue_comment", commentEvent(101, "cara", "/claim 2 days"));

  // 2. The original problem: assigned long ago to someone who went quiet.
  await send(
    "issues",
    issueEvent(
      "labeled",
      102,
      "Add a dark mode toggle to settings",
      "Users keep asking for dark mode. Add a toggle under Settings > Appearance.",
      ["cara"],
    ),
  );

  // 3. Won earlier; the holder is busy and has talked to the agent.
  await send(
    "issues",
    issueEvent("labeled", 103, "Search API is slow for long queries", "Queries over 50 characters take ~3s. Add an index or cache."),
  );
  await send("issue_comment", commentEvent(103, "dev", "/claim 4 days"));
  await closeRoundNow(103);
  await send("issue_comment", commentEvent(103, "dev", "Working on it, profiling shows the LIKE query is the problem."));

  // 4. Finished: claimed, delivered and merged.
  await send(
    "issues",
    issueEvent("labeled", 104, "Document the webhook setup", "README needs a section on configuring the GitHub webhook."),
  );
  await send("issue_comment", commentEvent(104, "eli", "/claim 2 days"));
  await closeRoundNow(104);
  await send("pull_request", prEvent("opened", 1104, "eli", 104));
  await send("pull_request", prEvent("closed", 1104, "eli", 104, false, true));
}

// --- Helpers -----------------------------------------------------------------------------------
/** Dashboard ids -> GitHub issue numbers (the payloads use numbers). */
async function issueNumber(issueId: number): Promise<number> {
  const number = await run(async (bot) => (await bot.store.getIssue(issueId))?.number ?? null);
  if (number === null) throw new SimError(404, "issue not found");
  return number;
}

/** Pretend the bidding window is over for one issue, without moving the clock. */
async function closeRoundNow(number: number): Promise<void> {
  await run(async (bot) => {
    const issue = (await bot.store.findIssue(SIM_REPO, number))!;
    issue.biddingClosesAt = bot.now();
    await market.closeBidding(bot, issue);
  });
}

/** Give the demo cast some history, so trust actually differs between them. */
async function seedPeople(): Promise<void> {
  const history: Record<string, [trust: number, onTime: number, late: number, withdrew: number, abandoned: number]> = {
    ann: [0.86, 6, 1, 0, 0],
    ben: [0.31, 1, 1, 1, 2],
    cara: [0.62, 2, 1, 1, 0],
    dev: [0.74, 4, 1, 0, 0],
    eli: [0.55, 1, 0, 0, 0],
  };
  await run(async (bot) => {
    for (const [login, [trust, onTime, late, withdrew, abandoned]] of Object.entries(history)) {
      const c = await bot.contributor(login);
      Object.assign(c, { trust, onTime, late, withdrew, abandoned });
      bot.store.addTrustEvent({ login, outcome: "history", before: TRUST_PRIOR, after: trust, at: bot.now() }, null);
    }
  });
}
