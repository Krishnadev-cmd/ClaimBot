// Everything the bot says that is NOT written by the AI.
//
// Keeping the wording in one file means you can change the bot's tone without touching a
// rule. The AI agent only writes the conversational check-ins and its replies to the
// holder (see src/server/ai/).

import { humanizeHours } from "./commands.ts";
import { Outcome } from "./enums.ts";
import type { Scored } from "./scoring.ts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** 1762585200000 -> "08 Nov 2026, 07:00 UTC". Always UTC, so every reader sees the same text. */
export function when(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

const f2 = (n: number) => n.toFixed(2);

// --- Bidding ------------------------------------------------------------------------
export function biddingOpen(windowHours: number, closesAt: number, roundNo: number, collaboratorsOnly: boolean): string {
  const again = roundNo > 1 ? " again" : "";
  const who = collaboratorsOnly ? " Only collaborators of this repository can claim." : "";
  return (
    `This issue is${again} open for claims (round ${roundNo}).\n\n` +
    `To claim it, comment **\`/claim <time>\`**, for example \`/claim 3 days\`. ` +
    `That is your promise of when a PR will be open. You can add a short pitch ` +
    `after the time. Offers are sealed and collected for ${humanizeHours(windowHours)}, ` +
    `until ${when(closesAt)}. One offer per person; the best offer wins, not the first.${who}`
  );
}

export function claimReceived(login: string, hours: number, closesAt: number): string {
  return `Thanks @${login}, your offer of ${humanizeHours(hours)} is in. The round closes at ${when(closesAt)}.`;
}

export function claimRepeated(login: string): string {
  return `@${login} you already have an offer in this round, so I kept your first one.`;
}

export function claimTooShort(login: string): string {
  return `@${login} please promise at least 1 hour, and claim again.`;
}

export function claimTooLong(login: string, maxDays: number): string {
  return `@${login} the longest promise allowed is ${maxDays} days. Please claim again with a shorter time.`;
}

export function claimNotCollaborator(login: string): string {
  return `@${login} thanks for the interest! On this repository only collaborators ` + `can claim issues, so I could not take your offer.`;
}

export function claimWhileHeld(login: string, holder: string): string {
  return (
    `@${login} this issue is currently held by @${holder}. If it comes back on ` +
    `the board I will announce a new round and you can claim then.`
  );
}

export function noOffers(closesAt: number): string {
  return (
    `Nobody could take this issue in this round, so the round stays open ` +
    `until ${when(closesAt)}. Comment \`/claim <time>\` to make an offer.`
  );
}

export function awarded(win: Scored, ranked: Scored[], hours: number, dueAt: number, checkinHours: number): string {
  const rows = ranked
    .map(
      (s) =>
        `| @${s.login} | ${f2(s.trust)} | ${f2(s.speed)} | ${f2(s.load)} | **${f2(s.total)}** | ` +
        `${s.eligible ? "yes" : "no: " + s.note} |`,
    )
    .join("\n");
  return (
    `The round is closed. **@${win.login}** gets this issue, promising ` +
    `${humanizeHours(hours)} (due ${when(dueAt)}).\n\n` +
    `How I decided (higher is better):\n\n` +
    `| who | trust | speed | load | score | eligible |\n|---|---|---|---|---|---|\n${rows}\n\n` +
    `@${win.login}: I will check in about every ${humanizeHours(checkinHours)}. Just reply ` +
    `in this thread. Open a PR that says \`Fixes #<this issue>\` and the clock stops. ` +
    `If you can't finish, comment \`/unclaim\` -- that is always fine.`
  );
}

export function adopted(login: string, dueAt: number, checkinHours: number): string {
  return (
    `Hi @${login}, ClaimBot is now looking after this issue. You are already assigned, ` +
    `so it stays yours, with a deadline of ${when(dueAt)}.\n\n` +
    `I will check in about every ${humanizeHours(checkinHours)}. Reply here to tell me how ` +
    `it is going, ask for more time, or comment \`/unclaim\` to hand it back.`
  );
}

// --- While someone holds the issue ----------------------------------------------------
export function unclaimAck(login: string): string {
  return `Thanks for letting us know, @${login}. Handing an issue back is always fine.`;
}

export function noReplyWarning(login: string, graceHours: number): string {
  return (
    `@${login} I have not heard back. If there is no reply within ` +
    `${humanizeHours(graceHours)}, I will put this issue back on the board.`
  );
}

export function deadlinePassed(login: string, graceHours: number): string {
  return (
    `@${login} the time you promised has passed. How is it going? Reply within ` +
    `${humanizeHours(graceHours)}: tell me if you need more time, or \`/unclaim\` ` +
    `to hand it back.`
  );
}

export function extensionGranted(login: string, hours: number, dueAt: number): string {
  return `I have extended your deadline by ${humanizeHours(hours)}, @${login}. New deadline: ${when(dueAt)}.`;
}

export function extensionRefused(login: string): string {
  return (
    `@${login} you have already used the extensions allowed for this issue, so I am ` +
    `handing it back to the board. Thanks for the work so far -- please share any ` +
    `notes or a draft PR so the next person can build on it.`
  );
}

export function prReceived(login: string, prNumber: number): string {
  return `Thanks @${login}! PR #${prNumber} is linked, so your clock is paused while it is reviewed.`;
}

export function changesRequested(login: string, dueAt: number): string {
  return (
    `@${login} the review asked for changes, so your clock is running again ` +
    `(deadline ${when(dueAt)}). Push to the same PR when you are ready.`
  );
}

export function merged(login: string, onTime: boolean, trust: number): string {
  const how = onTime ? "on time" : "after the deadline";
  return `Merged! Thank you @${login}, delivered ${how}. Your trust score is now ${f2(trust)}.`;
}

// --- Ending -----------------------------------------------------------------------------
export function released(login: string, outcome: Outcome, roundNo: number): string {
  const why = outcome === Outcome.ABANDONED ? "went quiet" : "handed it back";
  return `@${login} ${why}, so I have unassigned them. The issue goes back on the board for round ${roundNo}.`;
}

export function needsMaintainer(failures: number): string {
  return (
    `${failures} people have tried this issue without finishing it, so I am ` +
    `stepping back. A maintainer should look at it -- maybe it needs to be split ` +
    `or described in more detail. Re-add the trigger label to restart bidding.`
  );
}

export function cancelled(): string {
  return "The label was removed, so this round is cancelled. Any offers are void.";
}
