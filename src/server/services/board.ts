// Things that happen on GitHub, turned into moves on the board.
//
// github/webhooks.ts calls these with plain arguments (the simulator too), so nothing here
// knows what a webhook payload looks like.
//
// Lifecycle of an issue:
//
//     labelled ──> BIDDING ──round closes──> ASSIGNED ──reply──> IN_PROGRESS / BLOCKED
//                    ^                          │                      │
//                    │                     no reply              PR "Fixes #N"
//                    │                          v                      v
//                    └──── release ──────── STALLED              IN_REVIEW ──merged──> DONE
//                          (or NEEDS_MAINTAINER after too many failures)

import * as msg from "../core/messages.ts";
import { linkedIssueNumbers, parseCommand } from "../core/commands.ts";
import { FINISHED, IssueStatus, Outcome, WATCHED } from "../core/enums.ts";
import type { Issue } from "../models.ts";
import { same, type Bot } from "./bot.ts";
import * as checkins from "./checkins.ts";
import * as market from "./market.ts";

// --- Issues ----------------------------------------------------------------------------
/** A maintainer added the trigger label: ClaimBot takes over the issue. If someone was
 *  already assigned on GitHub, they are adopted instead of auctioning the issue. */
export async function issueLabeled(
  bot: Bot,
  repo: string,
  number: number,
  title = "",
  body = "",
  url = "",
  assignees: string[] = [],
): Promise<Issue> {
  let issue = await bot.store.findIssue(repo, number);
  if (!issue) {
    issue = bot.store.addIssue({ repo, number, title, body, url }, bot.now());
    bot.note(issue, "trigger label added -- ClaimBot is managing this issue");
  } else if (FINISHED.includes(issue.status)) {
    issue.round += 1; // re-labelling a finished issue starts it over
    issue.firstRound = issue.round;
    issue.title = title || issue.title;
    issue.body = body || issue.body;
  } else {
    return issue; // already on the board: nothing to do
  }

  if (assignees.length) await market.adopt(bot, issue, assignees[0]);
  else await market.openBidding(bot, issue);
  return issue;
}

/** Only cancels an OPEN round. Maintainers often drop the label once someone holds the
 *  issue, and that should not take it away from them. */
export async function issueUnlabeled(bot: Bot, repo: string, number: number): Promise<void> {
  const issue = await bot.store.findIssue(repo, number);
  if (issue && issue.status === IssueStatus.BIDDING) {
    await bot.setStatus(issue, IssueStatus.CANCELLED);
    await bot.say(issue, msg.cancelled());
  }
}

export async function issueClosed(bot: Bot, repo: string, number: number): Promise<void> {
  const issue = await bot.store.findIssue(repo, number);
  if (!issue || FINISHED.includes(issue.status)) return;
  if (issue.status === IssueStatus.IN_REVIEW) {
    // Merging a PR that says "Fixes #N" closes the issue, and GitHub may send that BEFORE
    // the "PR merged" event. Wait for the PR event so the holder still gets credit.
    bot.note(issue, "issue closed; waiting for the PR outcome");
    return;
  }
  const a = bot.holder(issue);
  if (a) await market.endAssignment(bot, issue, a, Outcome.CANCELLED);
  await bot.setStatus(issue, IssueStatus.CANCELLED);
}

// --- Comments ----------------------------------------------------------------------------
/** Someone commented. It is a /claim, an /unclaim, or the holder talking to the agent. */
export async function comment(bot: Bot, repo: string, number: number, login: string, text: string): Promise<void> {
  if (same(login, bot.settings.botLogin)) return;
  const issue = await bot.store.findIssue(repo, number);
  if (!issue || FINISHED.includes(issue.status)) return;

  const event = bot.heard(issue, login, text);
  const cmd = parseCommand(text);
  const a = bot.holder(issue);

  if (cmd?.name === "claim") {
    if (issue.status === IssueStatus.BIDDING) await market.placeBid(bot, issue, login, cmd.hours, cmd.pitch);
    else if (a && !same(a.login, login)) await bot.say(issue, msg.claimWhileHeld(login, a.login));
    return;
  }

  if (cmd?.name === "unclaim") {
    if (a && same(a.login, login)) {
      await bot.say(issue, msg.unclaimAck(login));
      await market.release(bot, issue, a, Outcome.WITHDREW);
    } else if (issue.status === IssueStatus.BIDDING) {
      market.withdrawBid(bot, issue, login);
    }
    return;
  }

  if (a && same(a.login, login) && WATCHED.includes(issue.status)) {
    await checkins.handleReply(bot, issue, a, text, event);
  }
}

// --- Pull requests --------------------------------------------------------------------------
/** A PR from the holder that says "Fixes #N".
 *  A ready PR pauses the holder's clock (IN_REVIEW). A draft PR does not, but it counts as
 *  a sign of life: no need to nag someone who is visibly working. */
export async function prOpened(bot: Bot, repo: string, prNumber: number, author: string, body: string, draft: boolean): Promise<void> {
  for (const number of linkedIssueNumbers(body)) {
    const issue = await bot.store.findIssue(repo, number);
    const a = issue ? bot.holder(issue) : null;
    if (!issue || !a || !same(a.login, author) || !WATCHED.includes(issue.status)) continue;
    a.waitingSince = null;
    a.lastReplyAt = bot.now();
    if (draft) {
      await bot.setStatus(issue, IssueStatus.IN_PROGRESS);
      bot.note(issue, `draft PR #${prNumber} opened by @${author}`);
    } else {
      a.prNumber = prNumber;
      a.handedInAt = a.handedInAt ?? bot.now();
      await bot.setStatus(issue, IssueStatus.IN_REVIEW);
      await bot.say(issue, msg.prReceived(author, prNumber));
    }
  }
}

/** The reviewer bounced it back: the holder's clock runs again. */
export async function prChangesRequested(bot: Bot, repo: string, prNumber: number): Promise<void> {
  const [issue, a] = await bot.store.findByPr(repo, prNumber);
  if (!issue || !a || issue.status !== IssueStatus.IN_REVIEW) return;
  // Handing in with an hour to spare should not mean an hour to fix review comments.
  a.dueAt = Math.max(a.dueAt, bot.now() + bot.hours(bot.settings.replyGraceHours));
  a.nextCheckinAt = bot.now() + bot.hours(bot.settings.checkinEveryHours);
  await bot.setStatus(issue, IssueStatus.IN_PROGRESS);
  await bot.say(issue, msg.changesRequested(a.login, a.dueAt));
}

/** New commits pushed after a review: back into review, clock paused again. */
export async function prUpdated(bot: Bot, repo: string, prNumber: number): Promise<void> {
  const [issue, a] = await bot.store.findByPr(repo, prNumber);
  if (!issue || !a || !WATCHED.includes(issue.status)) return;
  a.waitingSince = null;
  a.lastReplyAt = bot.now();
  await bot.setStatus(issue, IssueStatus.IN_REVIEW);
}

export async function prClosed(bot: Bot, repo: string, prNumber: number, merged: boolean): Promise<void> {
  const [issue, a] = await bot.store.findByPr(repo, prNumber);
  if (!issue || !a) return;
  if (merged) {
    const onTime = a.handedInAt !== null && a.handedInAt <= a.dueAt;
    const trust = await market.endAssignment(bot, issue, a, onTime ? Outcome.ON_TIME : Outcome.LATE);
    await bot.setStatus(issue, IssueStatus.DONE);
    await bot.say(issue, msg.merged(a.login, onTime, trust));
  } else {
    // Closed without merging: they still hold the issue and the clock resumes.
    a.prNumber = null;
    a.handedInAt = null;
    a.dueAt = Math.max(a.dueAt, bot.now() + bot.hours(bot.settings.replyGraceHours));
    a.nextCheckinAt = bot.now() + bot.hours(bot.settings.checkinEveryHours);
    await bot.setStatus(issue, IssueStatus.IN_PROGRESS);
    bot.note(issue, `PR #${prNumber} closed without merging; the clock is running again`);
  }
}
