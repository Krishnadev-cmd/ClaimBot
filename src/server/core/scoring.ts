// The marketplace maths: how a winner is picked and how trust moves.
//
// Pure functions only: no database, no network. These are the rules people will argue
// about, so they must be easy to read and easy to test.
//
//     score = weightTrust * trust + weightSpeed * speed + weightLoad * load
//
//     trust  0..1  how reliably this person delivered before (moving average)
//     speed  0..1  how soon they promised to have a PR open
//     load   0..1  how free they are (1 = holds nothing, 0 = at the limit)

import { Outcome } from "./enums.ts";

/** Everyone starts in the middle. 1.0 would let newcomers outrank proven people;
 *  0.0 would mean nobody ever gets a first chance. */
export const TRUST_PRIOR = 0.5;

/** Where trust is pulled towards after each outcome. */
export const TRUST_TARGET: Record<Exclude<Outcome, "cancelled">, number> = {
  on_time: 1.0,
  late: 0.7,
  withdrew: 0.35, // saying "I can't" is much better than silence
  abandoned: 0.0,
};

export type Rules = {
  weightTrust: number;
  weightSpeed: number;
  weightLoad: number;
  speedReferenceHours: number;
  maxActiveIssues: number;
  maxClaimHours: number;
};

/** One sealed bid, plus what we know about the bidder. */
export type Offer = {
  login: string;
  promisedHours: number;
  trust: number;
  activeIssues: number;
  placedAt: number; // epoch milliseconds
  failedBefore: boolean; // already failed THIS issue in an earlier round
  away?: boolean; // announced a break that covers now
};

export type Scored = {
  login: string;
  trust: number;
  speed: number;
  load: number;
  total: number;
  eligible: boolean;
  note: string;
};

/** Rounds to 4 decimals, so stored scores stay readable. */
function r4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

/** 1.0 for an instant promise, 0.5 at the reference, sliding towards 0.
 *  `ref / (ref + promised)` rather than a straight line, so two days versus three
 *  matters more than twenty days versus twenty-one. */
export function speedScore(promisedHours: number, referenceHours: number): number {
  return referenceHours / (referenceHours + promisedHours);
}

/** 1.0 when idle, 0.0 when at the limit. */
export function loadScore(activeIssues: number, maxActive: number): number {
  return Math.max(0, 1 - activeIssues / maxActive);
}

export function score(offer: Offer, rules: Rules): Scored {
  const speed = speedScore(offer.promisedHours, rules.speedReferenceHours);
  const load = loadScore(offer.activeIssues, rules.maxActiveIssues);
  const total = rules.weightTrust * offer.trust + rules.weightSpeed * speed + rules.weightLoad * load;

  let eligible = true;
  let note = "";
  if (offer.failedBefore) {
    eligible = false;
    note = "already failed this issue";
  } else if (offer.away) {
    eligible = false;
    note = "away";
  } else if (offer.activeIssues >= rules.maxActiveIssues) {
    eligible = false;
    note = `already holds ${offer.activeIssues} issues`;
  } else if (offer.promisedHours > rules.maxClaimHours) {
    eligible = false;
    note = "promised longer than allowed";
  }

  return { login: offer.login, trust: r4(offer.trust), speed: r4(speed), load: r4(load), total: r4(total), eligible, note };
}

/** Score everyone, best first.
 *  Ineligible offers sink to the bottom. On an exact tie the earlier offer wins, which is
 *  the only place where bidding early helps. */
export function rank(offers: Offer[], rules: Rules): Scored[] {
  const placedAt = new Map(offers.map((o) => [o.login, o.placedAt]));
  return offers
    .map((o) => score(o, rules))
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) || // eligible first
        b.total - a.total || //                       then the highest score
        placedAt.get(a.login)! - placedAt.get(b.login)!, // then the earliest offer
    );
}

export function pickWinner(ranked: Scored[]): Scored | null {
  return ranked.find((s) => s.eligible) ?? null;
}

/** Move `alpha` of the way from the current trust towards the outcome's target.
 *  Why not a plain success rate? After 50 good jobs one disappearance would barely
 *  register. A moving average forgets, so trust tracks how someone behaves *now*. */
export function updateTrust(current: number, outcome: Outcome, alpha: number): number {
  if (outcome === Outcome.CANCELLED) return current;
  const target = TRUST_TARGET[outcome];
  return r4((1 - alpha) * current + alpha * target);
}
