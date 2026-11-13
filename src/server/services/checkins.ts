// The AI agent's routine: let time pass, check in, and act on replies.
//
// `tick()` runs every TICK_SECONDS (see scheduler.ts). For every issue whose holder's
// clock is running it makes at most one move:
//
//     waiting for an answer for 2 x grace  -> release the holder (ABANDONED)
//     waiting for an answer for 1 x grace  -> mark STALLED and warn once
//     the deadline passed                   -> ask whether they need more time
//     a check-in is due                     -> the agent writes a check-in
//
// When the holder replies, `handleReply()` asks the agent what they meant and changes the
// issue's status to match:
//
//     working    -> IN_PROGRESS
//     blocked    -> BLOCKED (and the agent checks in sooner)
//     needs_time -> one extension, or release if extensions are used up
//     giving_up  -> release (WITHDREW: an honest hand-back costs little trust)
//     unclear    -> ask again; the original waiting clock keeps running

import type { Decision } from "../ai/agent.ts";
import type { Situation } from "../ai/prompts.ts";
import * as msg from "../core/messages.ts";
import { IssueStatus, Outcome, Verdict, WATCHED } from "../core/enums.ts";
import type { Assignment, Event, Issue } from "../models.ts";
import { HOUR, hoursBetween, type Bot } from "./bot.ts";
import * as market from "./market.ts";

/** Idempotent: safe to call as often as you like. */
export async function tick(bot: Bot): Promise<void> {
  const now = bot.now();

  for (const issue of await bot.store.issuesWithStatus([IssueStatus.BIDDING])) {
    if (issue.biddingClosesAt !== null && now >= issue.biddingClosesAt) await market.closeBidding(bot, issue);
  }

  for (const issue of await bot.store.issuesWithStatus(WATCHED)) {
    const a = bot.holder(issue);
    if (a) await watch(bot, issue, a, now);
  }
}

export async function watch(bot: Bot, issue: Issue, a: Assignment, now: number): Promise<void> {
  const grace = bot.hours(bot.settings.replyGraceHours);

  // Away mode: announced silence costs nothing. No check-ins, and an open question's
  // clock is held at zero, so they come back to the full grace period, not a release.
  if (bot.isAway(a.login, now)) {
    if (a.waitingSince !== null) a.waitingSince = now;
    return;
  }

  if (a.waitingSince !== null) {
    const waited = now - a.waitingSince;
    if (waited >= 2 * grace) {
      await market.release(bot, issue, a, Outcome.ABANDONED);
    } else if (waited >= grace && issue.status !== IssueStatus.STALLED) {
      await bot.setStatus(issue, IssueStatus.STALLED);
      await bot.say(issue, msg.noReplyWarning(a.login, bot.settings.replyGraceHours));
      bot.notify(
        a.login,
        "stalled",
        issue,
        `#${issue.number} is stalled`,
        `Reply within ${bot.settings.replyGraceHours} hours or you will be released.`,
        `stalled:${a.id}:${a.waitingSince}`,
      );
    }
    return;
  }

  if (now >= a.dueAt) {
    a.waitingSince = now;
    await bot.say(issue, msg.deadlinePassed(a.login, bot.settings.replyGraceHours));
    bot.notify(
      a.login,
      "deadline",
      issue,
      `The deadline for #${issue.number} has passed`,
      "Ask for more time or hand it back.",
      `deadline:${a.id}:${a.dueAt}`,
    );
    return;
  }
  if (a.dueAt - now <= bot.hours(12)) {
    bot.notify(
      a.login,
      "due_soon",
      issue,
      `#${issue.number} is due in under 12 hours`,
      `Deadline ${msg.when(a.dueAt)}.`,
      `due:${a.id}:${a.dueAt}`,
    );
  }
  if (a.nextCheckinAt !== null && now >= a.nextCheckinAt) {
    await checkIn(bot, issue, a);
  }
}

export async function checkIn(bot: Bot, issue: Issue, a: Assignment): Promise<void> {
  const question = await bot.agent.ask(situation(bot, issue, a));
  a.waitingSince = bot.now();
  a.checkins += 1;
  a.nextCheckinAt = bot.now() + bot.hours(bot.settings.checkinEveryHours);
  await bot.say(issue, question, "check-in");
  bot.notify(
    a.login,
    "checkin",
    issue,
    `The agent asked how #${issue.number} is going`,
    "One click on Your work answers it.",
    `checkin:${a.id}:${a.checkins}`,
  );
}

/** What the agent may know: the issue, the promise and this holder's conversation. */
export function situation(bot: Bot, issue: Issue, a: Assignment): Situation {
  const talk = issue.events
    .filter((e) => (e.kind === "bot" || e.kind === "user") && e.at >= a.assignedAt)
    .map((e) => [e.actor, e.body] as [string, string]);
  return {
    issueTitle: issue.title,
    issueBody: issue.body,
    holder: a.login,
    promisedHours: a.promisedHours,
    hoursElapsed: hoursBetween(a.assignedAt, bot.now()),
    hoursLeft: hoursBetween(bot.now(), a.dueAt),
    extensionsUsed: a.extensions,
    extensionsMax: bot.settings.maxExtensions,
    status: issue.status,
    conversation: talk,
  };
}

/** The holder wrote something. Ask the agent what they meant, then act. */
export async function handleReply(bot: Bot, issue: Issue, a: Assignment, text: string, event: Event): Promise<void> {
  const now = bot.now();
  const askedAt = a.waitingSince;
  a.lastReplyAt = now;
  a.waitingSince = null;
  a.nextCheckinAt = now + bot.hours(bot.settings.checkinEveryHours);

  let decision: Decision = await bot.agent.understand(situation(bot, issue, a), text);

  // "Still working" after the deadline with no PR is really a request for more time.
  if (decision.verdict === Verdict.WORKING && now >= a.dueAt) {
    decision = { ...decision, verdict: Verdict.NEEDS_TIME, extraHours: 24 };
  }

  a.lastVerdict = decision.verdict;
  event.tag = `${decision.byAi ? "AI" : "rules"}: ${decision.verdict.replaceAll("_", " ")}`;

  switch (decision.verdict) {
    case Verdict.WORKING:
      await bot.setStatus(issue, IssueStatus.IN_PROGRESS);
      await bot.say(issue, decision.reply);
      break;

    case Verdict.BLOCKED:
      await bot.setStatus(issue, IssueStatus.BLOCKED);
      a.nextCheckinAt = now + bot.hours(bot.settings.checkinEveryHours / 2); // look in sooner
      await bot.say(issue, decision.reply);
      break;

    case Verdict.NEEDS_TIME:
      if (a.extensions < bot.settings.maxExtensions) {
        const extra = extensionHours(decision.extraHours, a.promisedHours);
        a.extensions += 1;
        a.dueAt = Math.max(a.dueAt, now) + extra * HOUR;
        await bot.setStatus(issue, IssueStatus.IN_PROGRESS);
        await bot.say(issue, `${decision.reply}\n\n${msg.extensionGranted(a.login, extra, a.dueAt)}`);
        bot.notify(
          a.login,
          "extension",
          issue,
          `Extension granted on #${issue.number}`,
          `New deadline ${msg.when(a.dueAt)}.`,
          `ext:${a.id}:${a.extensions}`,
        );
      } else {
        await bot.say(issue, msg.extensionRefused(a.login));
        await market.release(bot, issue, a, Outcome.WITHDREW);
      }
      break;

    case Verdict.GIVING_UP:
      await bot.say(issue, decision.reply);
      await market.release(bot, issue, a, Outcome.WITHDREW);
      break;

    default:
      // UNCLEAR: ask again, but keep the ORIGINAL waiting time, so a string of vague
      // replies cannot hold an issue forever.
      a.waitingSince = askedAt ?? now;
      await bot.say(issue, decision.reply);
  }
}

/** Grant what was asked (24h if nothing was said), but never more than the original
 *  promise. Otherwise "3 days" could quietly become "3 months". */
export function extensionHours(asked: number, promised: number): number {
  return Math.min(asked || 24, Math.max(24, promised));
}
