// The marketplace: rounds of sealed bids, the award, and putting issues back.
//
//     openBidding   announce a round on the issue
//     placeBid      someone commented `/claim 3 days`
//     closeBidding  the window is over: score the offers, assign the winner
//     adopt         the issue was already assigned before ClaimBot arrived
//     release       take the issue away and open a new round (or escalate)
//
// This is the Contract Net protocol: announce -> bid -> award -> monitor -> re-announce.
// Monitoring lives in checkins.ts.

import * as msg from "../core/messages.ts";
import { FAILURES, IssueStatus, Outcome } from "../core/enums.ts";
import { pickWinner, rank, updateTrust, type Offer } from "../core/scoring.ts";
import type { Assignment, Issue } from "../models.ts";
import { HOUR, same, type Bot } from "./bot.ts";

/** Holders who withdrew or went quiet since the issue was (re)labelled. */
export function failedAssignments(issue: Issue): Assignment[] {
  return issue.assignments.filter((a) => a.outcome !== null && FAILURES.includes(a.outcome) && a.round >= issue.firstRound);
}

export async function openBidding(bot: Bot, issue: Issue): Promise<void> {
  const s = bot.settings;
  await bot.setStatus(issue, IssueStatus.BIDDING);
  issue.biddingClosesAt = bot.now() + bot.hours(s.biddingWindowHours);
  await bot.say(issue, msg.biddingOpen(s.biddingWindowHours, issue.biddingClosesAt, issue.round, s.claimers === "collaborators"));

  // People watching this issue hear that it is open (again).
  if (issue.id) {
    const watchers = await bot.store.sql.all<{ login: string }>("SELECT login FROM watches WHERE issue_id = ?", [issue.id]);
    for (const w of watchers) {
      bot.notify(w.login, "open", issue, `#${issue.number} is open for bids`, issue.title, `open:${issue.id}:${issue.round}`);
    }
  }
}

export async function placeBid(bot: Bot, issue: Issue, login: string, hours: number, pitch: string): Promise<void> {
  if (bot.settings.claimers === "collaborators" && !(await bot.github.isCollaborator(issue.repo, login))) {
    await bot.say(issue, msg.claimNotCollaborator(login));
    return;
  }
  if (hours < 1) {
    // Speed counts, so "0 hours" would otherwise win the round with a promise nobody can keep.
    await bot.say(issue, msg.claimTooShort(login));
    return;
  }
  if (hours > bot.rules.maxClaimHours) {
    await bot.say(issue, msg.claimTooLong(login, bot.settings.maxClaimDays));
    return;
  }
  if (issue.bids.some((b) => b.round === issue.round && same(b.login, login))) {
    await bot.say(issue, msg.claimRepeated(login));
    return;
  }

  await bot.contributor(login); // make sure they exist, so they show on the leaderboard
  issue.bids.push({
    id: 0,
    issueId: issue.id,
    round: issue.round,
    login,
    promisedHours: hours,
    pitch,
    placedAt: bot.now(),
    trust: null,
    speed: null,
    load: null,
    total: null,
    eligible: null,
    note: "",
    won: false,
  });
  await bot.say(issue, msg.claimReceived(login, hours, issue.biddingClosesAt!));
}

export function withdrawBid(bot: Bot, issue: Issue, login: string): void {
  for (const b of issue.bids.filter((b) => b.round === issue.round && same(b.login, login))) {
    bot.store.deleteBid(issue, b);
    bot.note(issue, `@${login} withdrew their offer`);
  }
}

/** Score this round's sealed offers and hand the issue to the best one. */
export async function closeBidding(bot: Bot, issue: Issue): Promise<void> {
  const bids = issue.bids.filter((b) => b.round === issue.round);
  const failed = new Set(failedAssignments(issue).map((a) => a.login.toLowerCase()));

  const offers: Offer[] = [];
  for (const b of bids) {
    offers.push({
      login: b.login,
      promisedHours: b.promisedHours,
      trust: (await bot.contributor(b.login)).trust,
      activeIssues: await bot.store.activeCount(b.login),
      placedAt: b.placedAt,
      failedBefore: failed.has(b.login.toLowerCase()),
      away: bot.isAway(b.login),
    });
  }
  const ranked = rank(offers, bot.rules);

  // Keep every score on the bid row, so the dashboard can explain the decision.
  const byLogin = new Map(bids.map((b) => [b.login.toLowerCase(), b]));
  for (const s of ranked) {
    Object.assign(byLogin.get(s.login.toLowerCase())!, {
      trust: s.trust,
      speed: s.speed,
      load: s.load,
      total: s.total,
      eligible: s.eligible,
      note: s.note,
    });
  }

  const winner = pickWinner(ranked);
  if (!winner) {
    // Nobody (eligible) bid: keep the round open for another window.
    issue.biddingClosesAt = bot.now() + bot.hours(bot.settings.biddingWindowHours);
    await bot.say(issue, msg.noOffers(issue.biddingClosesAt));
    return;
  }

  const bid = byLogin.get(winner.login.toLowerCase())!;
  bid.won = true;
  const a = await assign(bot, issue, bid.login, bid.promisedHours);
  await bot.say(issue, msg.awarded(winner, ranked, bid.promisedHours, a.dueAt, bot.settings.checkinEveryHours));

  const round = `${issue.id}:${issue.round}`;
  bot.notify(
    winner.login,
    "won",
    issue,
    `You won #${issue.number}`,
    `Score ${winner.total.toFixed(2)}. Your deadline is ${msg.when(a.dueAt)}.`,
    `won:${round}`,
  );
  for (const s of ranked.filter((r) => r.login !== winner.login)) {
    const why = s.eligible ? `your score ${s.total.toFixed(2)}, the winner ${winner.total.toFixed(2)}` : `not eligible: ${s.note}`;
    bot.notify(
      s.login,
      "lost",
      issue,
      `#${issue.number} went to @${winner.login}`,
      why.charAt(0).toUpperCase() + why.slice(1),
      `lost:${round}:${s.login}`,
    );
  }
}

/** Someone was assigned on GitHub before ClaimBot was asked to help.
 *  This is the original problem: an issue assigned to a person who then goes quiet. We
 *  keep them, give them a deadline, and start checking in. */
export async function adopt(bot: Bot, issue: Issue, login: string): Promise<void> {
  const a = await assign(bot, issue, login, bot.settings.adoptDeadlineDays * 24, true);
  await bot.say(issue, msg.adopted(login, a.dueAt, bot.settings.checkinEveryHours));
}

export async function assign(bot: Bot, issue: Issue, login: string, hours: number, adopted = false): Promise<Assignment> {
  const now = bot.now();
  const every = bot.hours(bot.settings.checkinEveryHours);
  const a: Assignment = {
    id: 0,
    issueId: issue.id,
    round: issue.round,
    login,
    promisedHours: hours,
    adopted,
    assignedAt: now,
    dueAt: now + hours * HOUR,
    extensions: 0,
    // First check-in after the usual interval, or halfway if the promise is short.
    nextCheckinAt: now + Math.min(every, (hours * HOUR) / 2),
    waitingSince: null,
    lastReplyAt: null,
    lastVerdict: null,
    checkins: 0,
    prNumber: null,
    handedInAt: null,
    endedAt: null,
    outcome: null,
  };
  issue.assignments.push(a);
  issue.biddingClosesAt = null;
  await bot.contributor(login);
  await bot.setStatus(issue, IssueStatus.ASSIGNED);
  if (!adopted) await bot.github.assign(issue.repo, issue.number, login);
  return a;
}

/** Close the assignment and move the holder's trust. Returns the new trust. */
export async function endAssignment(bot: Bot, issue: Issue, a: Assignment, outcome: Outcome): Promise<number> {
  a.endedAt = bot.now();
  a.outcome = outcome;
  a.waitingSince = null;
  const c = await bot.contributor(a.login);
  const before = c.trust;
  c.trust = updateTrust(before, outcome, bot.settings.trustAlpha);
  if (outcome !== Outcome.CANCELLED) {
    const counter = { on_time: "onTime", late: "late", withdrew: "withdrew", abandoned: "abandoned" } as const;
    c[counter[outcome]] += 1; // e.g. c.onTime += 1
    bot.store.addTrustEvent({ login: c.login, outcome, before, after: c.trust, at: bot.now() }, issue);
    if (outcome === Outcome.ON_TIME || outcome === Outcome.LATE) {
      const title = outcome === Outcome.ON_TIME ? `#${issue.number} merged on time` : `#${issue.number} merged late`;
      bot.notify(a.login, "finished", issue, title, `Trust ${before.toFixed(2)} → ${c.trust.toFixed(2)}`, `finished:${a.id}`);
    }
  }
  bot.note(issue, `@${a.login} ${outcome.replaceAll("_", " ")}: trust ${before.toFixed(2)} -> ${c.trust.toFixed(2)}`);
  return c.trust;
}

/** Unassign the holder and put the issue back on the board, or escalate to a maintainer
 *  if too many people have failed it. */
export async function release(bot: Bot, issue: Issue, a: Assignment, outcome: Outcome): Promise<void> {
  const before = (await bot.contributor(a.login)).trust;
  const after = await endAssignment(bot, issue, a, outcome);
  const why = outcome === Outcome.ABANDONED ? "No reply to the check in" : "You handed it back";
  bot.notify(
    a.login,
    "released",
    issue,
    `You were released from #${issue.number}`,
    `${why}. Trust ${before.toFixed(2)} → ${after.toFixed(2)}.`,
    `released:${a.id}`,
  );
  await bot.github.unassign(issue.repo, issue.number, a.login);

  const failures = failedAssignments(issue).length;
  if (failures >= bot.settings.maxFailures) {
    await bot.setStatus(issue, IssueStatus.NEEDS_MAINTAINER);
    await bot.say(issue, msg.needsMaintainer(failures));
    return;
  }

  issue.round += 1;
  await bot.say(issue, msg.released(a.login, outcome, issue.round));
  await openBidding(bot, issue);
}
