// `Bot`: everything a rule needs, bundled into one object.
//
// Each rule takes a `Bot` as its first argument:
//
//     await market.closeBidding(bot, issue);
//     await checkins.tick(bot);
//
// so it can reach the database (through the store), GitHub, the AI agent, the clock and
// the settings without global variables. The helpers here are used by every rule: who
// holds an issue, how to speak, how to change status.

import type { CheckInAgent } from "../ai/agent.ts";
import type { Settings } from "../config.ts";
import { statusLabel } from "../core/enums.ts";
import { TRUST_PRIOR, type Rules } from "../core/scoring.ts";
import type { GitHubClient } from "../github/client.ts";
import type { Assignment, Contributor, Event, Issue } from "../models.ts";
import type { Store } from "../store.ts";

export const HOUR = 3_600_000; // milliseconds

/** Something a person should hear about (the bell in the header). Collected while a rule
 *  runs and saved after the store, so an issue created in the same step already has an id.
 *  `key` makes it once only: the same key is never stored twice. */
export type Notice = { login: string; kind: string; issue: Issue | null; title: string; body: string; key: string | null };

/** "I am away from .. until ..": no new wins, no check-ins, no penalty for silence. */
export type AwayPeriod = { login: string; from: number; until: number };

/** GitHub logins are case-insensitive. */
export function same(a: string | null | undefined, b: string | null | undefined): boolean {
  return (a ?? "").toLowerCase() === (b ?? "").toLowerCase();
}

export function hoursBetween(start: number, end: number): number {
  return (end - start) / HOUR;
}

export class Bot {
  store: Store;
  github: GitHubClient;
  agent: CheckInAgent;
  settings: Settings;
  notices: Notice[] = [];
  away: AwayPeriod[] = [];
  private clock: () => number;

  constructor(store: Store, github: GitHubClient, agent: CheckInAgent, settings: Settings, clock: () => number) {
    this.store = store;
    this.github = github;
    this.agent = agent;
    this.settings = settings;
    this.clock = clock;
  }

  // --- time ------------------------------------------------------------------------
  /** The only way the rules ask what time it is (the simulator can move this clock). */
  now(): number {
    return this.clock();
  }

  /** `n` hours, in milliseconds. */
  hours(n: number): number {
    return n * HOUR;
  }

  get rules(): Rules {
    const s = this.settings;
    return {
      weightTrust: s.weightTrust,
      weightSpeed: s.weightSpeed,
      weightLoad: s.weightLoad,
      speedReferenceHours: s.speedReferenceHours,
      maxActiveIssues: s.maxActiveIssues,
      maxClaimHours: s.maxClaimDays * 24,
    };
  }

  // --- people -------------------------------------------------------------------------
  /** Tell someone something, once per `key` (null = every time). */
  notify(login: string, kind: string, issue: Issue | null, title: string, body = "", key: string | null = null): void {
    this.notices.push({ login, kind, issue, title, body, key });
  }

  /** Is this person on an announced break at `at` (default: now)? */
  isAway(login: string, at = this.now()): boolean {
    return this.away.some((p) => same(p.login, login) && p.from <= at && at < p.until);
  }

  // --- lookups ----------------------------------------------------------------------
  /** Find or create. Everyone starts at the trust prior. */
  contributor(login: string): Promise<Contributor> {
    return this.store.contributor(login, TRUST_PRIOR, this.now());
  }

  /** The open assignment, if anyone holds the issue. */
  holder(issue: Issue): Assignment | null {
    return issue.assignments.find((a) => a.endedAt === null) ?? null;
  }

  // --- speaking and recording ----------------------------------------------------------
  /** The bot speaks: comment on GitHub AND record it on the timeline, so the dashboard
   *  and the issue thread always match. */
  async say(issue: Issue, body: string, tag = ""): Promise<void> {
    await this.github.comment(issue.repo, issue.number, body);
    this.event(issue, "bot", this.settings.botLogin, body, tag);
  }

  /** A state change for the dashboard only. Nothing goes to GitHub. */
  note(issue: Issue, body: string): void {
    this.event(issue, "state", "system", body);
  }

  /** A person commented. Returned so the caller can tag it later. */
  heard(issue: Issue, login: string, body: string): Event {
    return this.event(issue, "user", login, body);
  }

  private event(issue: Issue, kind: Event["kind"], actor: string, body: string, tag = ""): Event {
    const event: Event = { id: 0, issueId: issue.id, at: this.now(), kind, actor, body, tag };
    issue.events.push(event); // the agent reads the conversation from this list
    issue.updatedAt = this.now();
    return event;
  }

  /** Change the status and mirror it on GitHub as a label.
   *  This makes the status visible to people who never open the dashboard: the issue on
   *  GitHub shows `claimbot: in progress`, `claimbot: stalled`, and so on. */
  async setStatus(issue: Issue, status: string): Promise<void> {
    const old = issue.status;
    if (old === status) return;
    issue.status = status;
    this.note(issue, `status: ${old || "new"} -> ${status}`);
    if (this.settings.syncStatusLabels) {
      const prefix = this.settings.statusLabelPrefix;
      if (old) await this.github.removeLabel(issue.repo, issue.number, `${prefix} ${statusLabel(old)}`);
      await this.github.addLabel(issue.repo, issue.number, `${prefix} ${statusLabel(status)}`);
    }
  }
}
