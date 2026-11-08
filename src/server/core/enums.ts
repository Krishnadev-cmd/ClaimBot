// The words the whole system agrees on.
//
// Plain `as const` objects instead of TypeScript `enum`s: they are ordinary JavaScript,
// so Node can run the tests straight from the .ts files.

import type { Status } from "../../lib/types.ts";

/** Where an issue is in its life. Mirrored to GitHub as a `claimbot: ...` label. */
export const IssueStatus = {
  BIDDING: "bidding", //                  open for /claim offers
  ASSIGNED: "assigned", //                someone won it; no progress report yet
  IN_PROGRESS: "in_progress", //          the holder told the agent they are working
  BLOCKED: "blocked", //                  the holder told the agent they are stuck
  STALLED: "stalled", //                  the agent asked and got no answer in time
  IN_REVIEW: "in_review", //              a PR is open; the holder's clock is paused
  DONE: "done", //                        the PR was merged
  NEEDS_MAINTAINER: "needs_maintainer", // too many people failed it; a human decides
  CANCELLED: "cancelled", //              label removed or issue closed
} as const satisfies Record<string, Status>;

/** `in_progress` -> `in progress`, for the GitHub label. */
export function statusLabel(status: string): string {
  return status.replaceAll("_", " ");
}

/** Someone holds the issue AND their clock is running, so the agent watches it. */
export const WATCHED: readonly string[] = [IssueStatus.ASSIGNED, IssueStatus.IN_PROGRESS, IssueStatus.BLOCKED, IssueStatus.STALLED];

/** Nothing more will happen unless a maintainer re-labels the issue. */
export const FINISHED: readonly string[] = [IssueStatus.DONE, IssueStatus.NEEDS_MAINTAINER, IssueStatus.CANCELLED];

/** How an assignment ended. Each moves trust differently (see core/scoring.ts). */
export const Outcome = {
  ON_TIME: "on_time",
  LATE: "late",
  WITHDREW: "withdrew", //   said "I can't": honest, small penalty
  ABANDONED: "abandoned", // went silent: big penalty
  CANCELLED: "cancelled", // the issue went away: no trust change
} as const;
export type Outcome = (typeof Outcome)[keyof typeof Outcome];

/** Outcomes that count as "this person failed the issue". */
export const FAILURES: readonly string[] = [Outcome.WITHDREW, Outcome.ABANDONED];

/** What the AI agent concluded from the holder's reply. */
export const Verdict = {
  WORKING: "working",
  BLOCKED: "blocked",
  NEEDS_TIME: "needs_time",
  GIVING_UP: "giving_up",
  UNCLEAR: "unclear",
} as const;
export type Verdict = (typeof Verdict)[keyof typeof Verdict];
export const VERDICTS: readonly Verdict[] = Object.values(Verdict);

/** One line on an issue's timeline. */
export type EventKind = "bot" | "user" | "state";
