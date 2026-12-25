// Everything the dashboard reads, in the exact shapes of src/lib/types.ts.
//
// Server pages call these functions directly (no HTTP round trip), and the GET routes
// under /api return the same objects as JSON for anyone else (scripts, other tools).
// Reads do not take the writer lock: they see the last committed state.

import type * as T from "../lib/types.ts";
import { ASSIGNMENTS, BIDS, CONTRIBUTORS, EVENTS, ISSUES, fromRow, type Assignment, type Bid, type Event, type Issue } from "./models.ts";
import { clockOffsetHours, database, fakeGitHub, now, settings } from "./runtime.ts";
import { SIM_OUTSIDER, SIM_PEOPLE, SIM_REPO } from "./sim-cast.ts";
import { connection } from "./auth.ts";
import { enabledRepos, webhookUrl } from "./repos.ts";

const iso = (ms: number | null): string | null => (ms === null ? null : new Date(ms).toISOString());
const isoNow = () => new Date(now()).toISOString();
const hoursLeft = (dueAt: number, at: number) => Math.round(((dueAt - at) / 3_600_000) * 10) / 10;

// --- Building the shapes -----------------------------------------------------------------
function assignmentOut(a: Assignment, at: number): T.Assignment {
  return {
    id: a.id,
    round: a.round,
    login: a.login,
    promised_hours: a.promisedHours,
    adopted: a.adopted,
    assigned_at: iso(a.assignedAt)!,
    due_at: iso(a.dueAt)!,
    hours_left: hoursLeft(a.dueAt, a.endedAt ?? at), // a finished assignment stops counting
    extensions: a.extensions,
    checkins: a.checkins,
    next_checkin_at: iso(a.nextCheckinAt),
    waiting_since: iso(a.waitingSince),
    last_reply_at: iso(a.lastReplyAt),
    last_verdict: a.lastVerdict,
    pr_number: a.prNumber,
    handed_in_at: iso(a.handedInAt),
    ended_at: iso(a.endedAt),
    outcome: a.outcome,
  };
}

function bidOut(b: Bid): T.Bid {
  return {
    id: b.id,
    round: b.round,
    login: b.login,
    promised_hours: b.promisedHours,
    pitch: b.pitch,
    placed_at: iso(b.placedAt)!,
    trust: b.trust,
    speed: b.speed,
    load: b.load,
    total: b.total,
    eligible: b.eligible,
    note: b.note,
    won: b.won,
  };
}

function eventOut(e: Event): T.TimelineEvent {
  return { id: e.id, at: iso(e.at)!, kind: e.kind, actor: e.actor, body: e.body, tag: e.tag };
}

function cardOut(issue: Issue, offers: number, holder: Assignment | null, at: number): T.IssueCard {
  return {
    id: issue.id,
    repo: issue.repo,
    number: issue.number,
    title: issue.title,
    url: issue.url,
    status: issue.status as T.Status,
    round: issue.round,
    offers,
    bidding_closes_at: iso(issue.biddingClosesAt),
    holder: holder?.login ?? null,
    due_at: holder ? iso(holder.dueAt) : null,
    hours_left: holder ? hoursLeft(holder.dueAt, at) : null,
    waiting_for_reply: Boolean(holder?.waitingSince),
    last_verdict: holder?.lastVerdict ?? null,
    created_at: iso(issue.createdAt)!,
    updated_at: iso(issue.updatedAt)!,
  };
}

// --- Issues --------------------------------------------------------------------------------
/** The board: every issue, most recently active first. Three queries, however many issues. */
export async function listIssues(status?: string): Promise<T.IssueCard[]> {
  const db = await database();
  const rows = status
    ? await db.all("SELECT * FROM issues WHERE status = ? ORDER BY updated_at DESC, id DESC", [status])
    : await db.all("SELECT * FROM issues ORDER BY updated_at DESC, id DESC");
  const offers = await db.all<{ issue_id: number; round: number; n: number }>(
    "SELECT issue_id, round, COUNT(*) AS n FROM bids GROUP BY issue_id, round",
  );
  const open = (await db.all("SELECT * FROM assignments WHERE ended_at IS NULL")).map((r) => fromRow(ASSIGNMENTS, r));
  const offersByRound = new Map(offers.map((o) => [`${Number(o.issue_id)}:${Number(o.round)}`, Number(o.n)]));
  const holdersByIssue = new Map(open.map((a) => [a.issueId, a]));

  const at = now();
  return rows.map((row) => {
    const issue = { ...fromRow(ISSUES, row), bids: [], assignments: [], events: [] } as Issue;
    const n = offersByRound.get(`${issue.id}:${issue.round}`) ?? 0;
    const holder = holdersByIssue.get(issue.id) ?? null;
    return cardOut(issue, n, holder, at);
  });
}

/** One issue with its whole story: offers, holders and timeline. */
export async function getIssue(id: number): Promise<T.IssueDetail | null> {
  const db = await database();
  const row = (await db.all("SELECT * FROM issues WHERE id = ?", [id]))[0];
  if (!row) return null;
  const issue = fromRow(ISSUES, row);
  const bids = (await db.all("SELECT * FROM bids WHERE issue_id = ? ORDER BY id", [id])).map((r) => fromRow(BIDS, r));
  const assignments = (await db.all("SELECT * FROM assignments WHERE issue_id = ? ORDER BY id", [id])).map((r) => fromRow(ASSIGNMENTS, r));
  const events = (await db.all("SELECT * FROM events WHERE issue_id = ? ORDER BY id", [id])).map((r) => fromRow(EVENTS, r));

  const at = now();
  const holder = assignments.find((a) => a.endedAt === null) ?? null;
  const offers = bids.filter((b) => b.round === issue.round).length;
  return {
    ...cardOut({ ...issue, bids, assignments, events }, offers, holder, at),
    body: issue.body,
    holder_assignment: holder ? assignmentOut(holder, at) : null,
    assignments: assignments.map((a) => assignmentOut(a, at)),
    bids: bids.map(bidOut),
    events: events.map(eventOut),
  };
}

// --- Contributors ---------------------------------------------------------------------------
async function activeCounts(): Promise<Map<string, number>> {
  const db = await database();
  const rows = await db.all<{ login: string; n: number }>(
    "SELECT LOWER(login) AS login, COUNT(*) AS n FROM assignments WHERE ended_at IS NULL GROUP BY LOWER(login)",
  );
  return new Map(rows.map((r) => [String(r.login), Number(r.n)]));
}

function contributorOut(row: Record<string, unknown>, active: Map<string, number>): T.Contributor {
  const c = fromRow(CONTRIBUTORS, row);
  return {
    login: c.login,
    trust: c.trust,
    on_time: c.onTime,
    late: c.late,
    withdrew: c.withdrew,
    abandoned: c.abandoned,
    active: active.get(c.login.toLowerCase()) ?? 0,
    first_seen: iso(c.firstSeen)!,
  };
}

/** The leaderboard: most trusted first. */
export async function listContributors(): Promise<T.Contributor[]> {
  const db = await database();
  const active = await activeCounts();
  const rows = await db.all("SELECT * FROM contributors ORDER BY trust DESC, login");
  return rows.map((r) => contributorOut(r, active));
}

export async function getContributor(login: string): Promise<T.ContributorDetail | null> {
  const db = await database();
  const row = (await db.all("SELECT * FROM contributors WHERE LOWER(login) = ?", [login.toLowerCase()]))[0];
  if (!row) return null;
  const at = now();

  const history = await db.all<{ at: number; issue_id: number | null; outcome: string; trust_before: number; trust_after: number }>(
    "SELECT * FROM trust_events WHERE LOWER(login) = ? ORDER BY id",
    [login.toLowerCase()],
  );
  const held = await db.all(
    `SELECT a.*, i.repo AS i_repo, i.number AS i_number, i.title AS i_title, i.status AS i_status
     FROM assignments a JOIN issues i ON i.id = a.issue_id
     WHERE LOWER(a.login) = ? ORDER BY a.assigned_at DESC, a.id DESC`,
    [login.toLowerCase()],
  );

  return {
    ...contributorOut(row, await activeCounts()),
    history: history.map((h) => ({
      at: iso(Number(h.at))!,
      issue_id: h.issue_id === null ? null : Number(h.issue_id),
      outcome: h.outcome,
      before: Number(h.trust_before),
      after: Number(h.trust_after),
    })),
    assignments: held.map((r) => {
      const a = fromRow(ASSIGNMENTS, r);
      return {
        issue_id: a.issueId,
        repo: String(r.i_repo),
        number: Number(r.i_number),
        title: String(r.i_title),
        status: r.i_status as T.Status,
        assignment: assignmentOut(a, at),
      };
    }),
  };
}

// --- System ------------------------------------------------------------------------------------
export async function getHealth(): Promise<T.Health> {
  const s = settings();
  const db = await database();
  // An initialized pool does not prove the database is still reachable, so ask it something:
  // when did the agent's routine last finish?
  const last = (await db.all<{ expires_at: number }>("SELECT expires_at FROM locks WHERE name = 'last_tick'"))[0];
  const quiet = last ? Date.now() - Number(last.expires_at) : Infinity;
  return {
    status: "ok",
    agent: quiet < Math.max(30 * 60_000, s.tickSeconds * 3000) ? "ok" : "late",
    mode: s.appMode,
    ai_enabled: s.llmEnabled,
    ai_model: s.llmEnabled ? s.groqModel : null,
    database: db.dialect,
    now: isoNow(),
  };
}

/** The rules of the board, so pages can explain them with the real numbers. No database. */
export function getRules(): T.Rules {
  const s = settings();
  return {
    trigger_label: s.triggerLabel,
    status_label_prefix: s.statusLabelPrefix,
    claimers: s.claimers,
    bidding_window_hours: s.biddingWindowHours,
    max_claim_days: s.maxClaimDays,
    adopt_deadline_days: s.adoptDeadlineDays,
    checkin_every_hours: s.checkinEveryHours,
    reply_grace_hours: s.replyGraceHours,
    max_extensions: s.maxExtensions,
    max_active_issues: s.maxActiveIssues,
    max_failures: s.maxFailures,
    trust_alpha: s.trustAlpha,
    weight_trust: s.weightTrust,
    weight_speed: s.weightSpeed,
    weight_load: s.weightLoad,
    speed_reference_hours: s.speedReferenceHours,
  };
}

/** The simulator's clock and the last 60 things the fake GitHub was asked to do. */
export function getSimState(): T.SimState {
  return {
    now: isoNow(),
    offset_hours: Math.round(clockOffsetHours() * 100) / 100,
    repo: SIM_REPO,
    people: [...SIM_PEOPLE, SIM_OUTSIDER],
    github_log: [...fakeGitHub().calls.slice(-60)].reverse(),
  };
}

// --- Signed-in pages -------------------------------------------------------------------------------
/** "Your work". Works for someone ClaimBot has never seen too (record is then null). */
export async function getMyWork(login: string): Promise<T.MyWork> {
  const db = await database();
  const key = login.toLowerCase();
  const [record, cards] = await Promise.all([getContributor(login), listIssues()]);
  const bidding = cards.filter((c) => c.status === "bidding");
  const mine = (await db.all("SELECT * FROM bids WHERE LOWER(login) = ? ORDER BY placed_at DESC", [key])).map((r) => fromRow(BIDS, r));

  const offers = bidding.flatMap((issue) => {
    const bid = mine.find((b) => b.issueId === issue.id && b.round === issue.round);
    return bid ? [{ issue, bid: bidOut(bid) }] : [];
  });
  const bidOn = new Set(offers.map((o) => o.issue.id));
  return { login, record, offers, open_to_bid: bidding.filter((c) => !bidOn.has(c.id)) };
}

/** The admin page. Reads settings and two small tables; never returns a token or secret. */
export async function getAdminInfo(): Promise<T.AdminInfo> {
  const s = settings();
  const db = await database();
  const conn = await connection(db, s.sessionSecret);
  const accounts = await db.all<{ login: string; name: string | null; avatar_url: string | null; last_login: number }>(
    "SELECT login, name, avatar_url, last_login FROM accounts ORDER BY last_login DESC LIMIT 50",
  );
  const waiting = async (table: string, state: string) =>
    Number((await db.all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE state = ?`, [state]))[0].n);
  const problems = await db.all<{ action: string; repo: string; number: number; last_error: string | null }>(
    "SELECT action, repo, number, last_error FROM github_outbox WHERE last_error IS NOT NULL ORDER BY id DESC LIMIT 5",
  );
  return {
    delivery: {
      pending: (await waiting("github_outbox", "pending")) + (await waiting("webhook_deliveries", "pending")),
      failed: (await waiting("github_outbox", "failed")) + (await waiting("webhook_deliveries", "failed")),
      problems: problems.map((p) => `${p.action.replace("_", " ")} on ${p.repo}#${Number(p.number)}: ${p.last_error}`),
    },
    env: s.appEnv,
    mode: s.appMode,
    app_url: s.appUrl,
    webhook_url: webhookUrl(s),
    webhook_secret_set: Boolean(s.githubWebhookSecret),
    oauth_ready: Boolean(s.githubClientId && s.githubClientSecret && s.sessionSecret),
    admins: s.adminLogins,
    connection: conn ? { login: conn.login, scopes: conn.scopes, connected_at: iso(conn.connectedAt)! } : null,
    token_from_env: Boolean(s.githubToken),
    repositories: (await enabledRepos(db)).map((r) => ({
      full_name: r.full_name,
      enabled_by: r.enabled_by,
      enabled_at: iso(Number(r.enabled_at))!,
    })),
    accounts: accounts.map((a) => ({
      login: a.login,
      name: a.name,
      avatar_url: a.avatar_url,
      last_login: iso(Number(a.last_login))!,
      admin: s.adminLogins.includes(a.login.toLowerCase()),
    })),
  };
}
