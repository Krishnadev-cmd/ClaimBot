// What a signed-in person can do and see about themselves, from the dashboard.
//
//   act       bid, reply to a check-in, hand an issue back
//   preview   what a bid would score, before you place it
//   notices   the bell: list and mark read
//   away      announce a break: no wins, no check-ins, no penalty
//   watch     hear when an issue opens for bids
//   advice    recommendations, trust coaching, badges
//   calendar  every dated thing about you, plus a private calendar feed
//
// Acting from the dashboard goes through the SAME rules as a GitHub comment
// (services/board.ts comment()), and ClaimBot posts a quoted copy on the issue, so the
// GitHub thread stays the complete record. People keep granting only read:user.

import { createHmac, timingSafeEqual } from "node:crypto";
import type * as T from "../lib/types.ts";
import { FINISHED, IssueStatus, Outcome } from "./core/enums.ts";
import { humanizeHours } from "./core/commands.ts";
import { TRUST_PRIOR, score, updateTrust } from "./core/scoring.ts";
import { isDuplicateKeyError } from "./db.ts";
import { ASSIGNMENTS, fromRow } from "./models.ts";
import { getContributor, listIssues } from "./queries.ts";
import { database, now, run, settings } from "./runtime.ts";
import * as board from "./services/board.ts";
import { HOUR, same } from "./services/bot.ts";
import { failedAssignments } from "./services/market.ts";

export class ActionError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** A number that can be a row id (PostgreSQL's INTEGER ends at 2^31 - 1). */
export const isId = (n: number) => Number.isInteger(n) && n > 0 && n <= 2_147_483_647;
function needIssue(id: number): void {
  if (!isId(id)) throw new ActionError(404, "issue not found");
}

/** One line of someone's text: control characters (PostgreSQL refuses NUL) and runs of space gone. */
const oneLine = (text: string, max: number) => text.replace(/[\s\p{Cc}]+/gu, " ").trim().slice(0, max);

const iso = (ms: number) => new Date(ms).toISOString();
const key = (login: string) => login.toLowerCase();

// --- Acting ---------------------------------------------------------------------------------------
/** Say `body` on the issue as `login`: a quoted copy goes to GitHub, then the rules react
 *  exactly as if they had commented there. Returns the issue's status afterwards. */
async function actAs(login: string, issueId: number, body: string): Promise<string> {
  return run(async (bot) => {
    const issue = await bot.store.getIssue(issueId);
    if (!issue) throw new ActionError(404, "issue not found");
    if (FINISHED.includes(issue.status)) throw new ActionError(409, "this issue is finished");
    // Quoted, so the copy can never be read back as a command (">" starts the line).
    const quoted = body
      .split("\n")
      .map((l) => `> ${l}`)
      .join("\n");
    await bot.github.comment(issue.repo, issue.number, `**@${login}** replied from the ClaimBot dashboard:\n\n${quoted}`);
    await board.comment(bot, issue.repo, issue.number, login, body);
    return issue.status;
  });
}

export async function placeBid(login: string, issueId: number, hours: number, pitch: string): Promise<string> {
  const s = settings();
  if (!Number.isFinite(hours) || hours < 1) throw new ActionError(400, "promise at least 1 hour");
  if (hours > s.maxClaimDays * 24) throw new ActionError(400, `promise at most ${s.maxClaimDays} days`);
  const preview = await bidPreview(login, issueId, hours);
  if (preview.already_bid) throw new ActionError(409, "you already made an offer in this round");
  if (!preview.can_bid) throw new ActionError(409, "this issue is not open for bids");
  const clean = oneLine(pitch, 280);
  return actAs(login, issueId, `/claim ${Math.round(hours)}h${clean ? ` ${clean}` : ""}`);
}

export const REPLIES = {
  working: "Working on it, it is going well.",
  stuck: "I'm stuck and could use some help.",
  more_time: "Could I get 2 more days?",
  hand_back: "/unclaim",
} as const;
export type ReplyKind = keyof typeof REPLIES;

/** The one click answers on Your work. Only the holder may use them. */
export async function quickReply(login: string, issueId: number, kind: ReplyKind, note = ""): Promise<string> {
  if (!Object.hasOwn(REPLIES, kind)) throw new ActionError(400, "unknown reply");
  needIssue(issueId);
  const db = await database();
  const holder = (await db.all<{ login: string }>("SELECT login FROM assignments WHERE issue_id = ? AND ended_at IS NULL", [issueId]))[0];
  if (!holder || !same(holder.login, login)) throw new ActionError(403, "only the holder can answer for this issue");
  const extra = oneLine(note, 280);
  const text = kind === "hand_back" ? REPLIES.hand_back : `${REPLIES[kind]}${extra ? ` ${extra}` : ""}`;
  return actAs(login, issueId, text);
}

// --- Bid preview -------------------------------------------------------------------------------------
export async function bidPreview(login: string, issueId: number, hours: number): Promise<T.BidPreview> {
  needIssue(issueId);
  if (!Number.isFinite(hours) || hours < 1) throw new ActionError(400, "promise at least 1 hour");
  const s = settings();
  const db = await database();
  const issueRow = (
    await db.all<{ status: string; round: number; first_round: number }>("SELECT status, round, first_round FROM issues WHERE id = ?", [
      issueId,
    ])
  )[0];
  if (!issueRow) throw new ActionError(404, "issue not found");

  const trust = Number(
    (await db.all<{ trust: number }>("SELECT trust FROM contributors WHERE LOWER(login) = ?", [key(login)]))[0]?.trust ?? TRUST_PRIOR,
  );
  const active = Number(
    (await db.all<{ n: number }>("SELECT COUNT(*) AS n FROM assignments WHERE LOWER(login) = ? AND ended_at IS NULL", [key(login)]))[0]
      ?.n ?? 0,
  );
  const assignments = (await db.all("SELECT * FROM assignments WHERE issue_id = ?", [issueId])).map((r) => fromRow(ASSIGNMENTS, r));
  const failedBefore = failedAssignments({ assignments, firstRound: Number(issueRow.first_round) } as never).some((a) =>
    same(a.login, login),
  );
  const alreadyBid =
    (await db.all("SELECT id FROM bids WHERE issue_id = ? AND round = ? AND LOWER(login) = ?", [issueId, issueRow.round, key(login)]))
      .length > 0;
  const away = await isAwayNow(login);

  const rules = {
    weightTrust: s.weightTrust,
    weightSpeed: s.weightSpeed,
    weightLoad: s.weightLoad,
    speedReferenceHours: s.speedReferenceHours,
    maxActiveIssues: s.maxActiveIssues,
    maxClaimHours: s.maxClaimDays * 24,
  };
  const offer = (h: number) => score({ login, promisedHours: h, trust, activeIssues: active, placedAt: 0, failedBefore, away }, rules);
  const mine = offer(hours);
  return {
    issue_id: issueId,
    hours,
    trust: mine.trust,
    speed: mine.speed,
    load: mine.load,
    total: mine.total,
    eligible: mine.eligible,
    note: mine.note,
    weights: { trust: s.weightTrust, speed: s.weightSpeed, load: s.weightLoad },
    alternatives: [24, 48, 72, 168]
      .filter((h) => h !== hours && h <= rules.maxClaimHours)
      .map((h) => ({ hours: h, total: offer(h).total })),
    max_hours: rules.maxClaimHours,
    already_bid: alreadyBid,
    can_bid: issueRow.status === IssueStatus.BIDDING && !alreadyBid,
  };
}

// --- Notifications --------------------------------------------------------------------------------------
export async function notifications(login: string, limit = 30): Promise<{ items: T.Notification[]; unread: number }> {
  const db = await database();
  const rows = await db.all<{
    id: number;
    kind: string;
    title: string;
    body: string;
    issue_id: number | null;
    created_at: number;
    read_at: number | null;
  }>("SELECT * FROM notifications WHERE LOWER(login) = ? ORDER BY created_at DESC, id DESC LIMIT ?", [key(login), limit]);
  const unread = Number(
    (await db.all<{ n: number }>("SELECT COUNT(*) AS n FROM notifications WHERE LOWER(login) = ? AND read_at IS NULL", [key(login)]))[0]
      ?.n ?? 0,
  );
  return {
    unread,
    items: rows.map((r) => ({
      id: Number(r.id),
      kind: r.kind,
      title: r.title,
      body: r.body,
      issue_id: r.issue_id === null ? null : Number(r.issue_id),
      created_at: iso(Number(r.created_at)),
      read: r.read_at !== null,
    })),
  };
}

export async function markRead(login: string, ids: number[] | "all"): Promise<void> {
  const db = await database();
  if (ids !== "all") ids = ids.filter(isId).slice(0, 200);
  if (ids === "all") {
    await db.run("UPDATE notifications SET read_at = ? WHERE LOWER(login) = ? AND read_at IS NULL", [now(), key(login)]);
  } else if (ids.length) {
    const marks = ids.map(() => "?").join(", ");
    await db.run(`UPDATE notifications SET read_at = ? WHERE LOWER(login) = ? AND read_at IS NULL AND id IN (${marks})`, [
      now(),
      key(login),
      ...ids,
    ]);
  }
}

// --- Away mode ----------------------------------------------------------------------------------------------
export async function awayPeriods(login: string): Promise<T.Away[]> {
  const db = await database();
  const at = now();
  const rows = await db.all<{ id: number; from_at: number; until_at: number; note: string }>(
    "SELECT id, from_at, until_at, note FROM away_periods WHERE LOWER(login) = ? AND until_at > ? ORDER BY from_at",
    [key(login), at],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    from: iso(Number(r.from_at)),
    until: iso(Number(r.until_at)),
    note: r.note,
    active: Number(r.from_at) <= at && at < Number(r.until_at),
  }));
}

async function isAwayNow(login: string): Promise<boolean> {
  return (await awayPeriods(login)).some((p) => p.active);
}

/** One announced break at a time: setting a new one replaces any that has not ended. */
export async function setAway(login: string, from: number, until: number, note: string): Promise<void> {
  if (!Number.isFinite(from) || !Number.isFinite(until)) throw new ActionError(400, "pick both dates");
  if (until <= from) throw new ActionError(400, "the end must be after the start");
  if (until <= now()) throw new ActionError(400, "that break has already ended");
  if (until - from > 60 * 24 * HOUR) throw new ActionError(400, "a break can be at most 60 days");
  const db = await database();
  await db.run("DELETE FROM away_periods WHERE LOWER(login) = ? AND until_at > ?", [key(login), now()]);
  await db.run("INSERT INTO away_periods (login, from_at, until_at, note, created_at) VALUES (?, ?, ?, ?, ?)", [
    login,
    from,
    until,
    oneLine(note, 200),
    now(),
  ]);
}

export async function clearAway(login: string): Promise<void> {
  const db = await database();
  await db.run("DELETE FROM away_periods WHERE LOWER(login) = ? AND until_at > ?", [key(login), now()]);
}

// --- Watching ---------------------------------------------------------------------------------------------------
export async function watching(login: string): Promise<Set<number>> {
  const db = await database();
  const rows = await db.all<{ issue_id: number }>("SELECT issue_id FROM watches WHERE LOWER(login) = ?", [key(login)]);
  return new Set(rows.map((r) => Number(r.issue_id)));
}

export async function setWatch(login: string, issueId: number, on: boolean): Promise<void> {
  needIssue(issueId);
  const db = await database();
  await db.run("DELETE FROM watches WHERE LOWER(login) = ? AND issue_id = ?", [key(login), issueId]);
  if (on) {
    if (!(await db.all("SELECT id FROM issues WHERE id = ?", [issueId])).length) throw new ActionError(404, "issue not found");
    try {
      await db.run("INSERT INTO watches (login, issue_id, created_at) VALUES (?, ?, ?)", [key(login), issueId, now()]);
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error; // a double click: already watching
    }
  }
}

// --- Recommendations -------------------------------------------------------------------------------------------------
/** Open issues you have not bid on, best match first, each with its reasons. Matching is on
 *  what ClaimBot knows: repositories you finished work in, how crowded the round is, how
 *  much time is left, and whether you have room to take it. */
export async function recommendations(login: string): Promise<T.Recommendation[]> {
  const db = await database();
  const at = now();
  const s = settings();
  const [cards, watched] = await Promise.all([listIssues(), watching(login)]);
  const mine = await db.all<{ issue_id: number; round: number }>("SELECT issue_id, round FROM bids WHERE LOWER(login) = ?", [key(login)]);
  const finishedIn = new Map<string, number>();
  for (const r of await db.all<{ repo: string; n: number }>(
    `SELECT i.repo AS repo, COUNT(*) AS n FROM assignments a JOIN issues i ON i.id = a.issue_id
     WHERE LOWER(a.login) = ? AND a.outcome IN ('on_time', 'late') GROUP BY i.repo`,
    [key(login)],
  )) {
    finishedIn.set(r.repo, Number(r.n));
  }
  const active = Number(
    (await db.all<{ n: number }>("SELECT COUNT(*) AS n FROM assignments WHERE LOWER(login) = ? AND ended_at IS NULL", [key(login)]))[0]
      ?.n ?? 0,
  );

  return cards
    .filter((c) => c.status === "bidding" && !mine.some((b) => Number(b.issue_id) === c.id && Number(b.round) === c.round))
    .map((c) => {
      const reasons: string[] = [];
      let points = 0;
      const done = finishedIn.get(c.repo) ?? 0;
      if (done) {
        points += 3 + Math.min(done, 3);
        reasons.push(`You finished ${done} issue${done === 1 ? "" : "s"} in ${c.repo}`);
      }
      if (c.offers === 0) {
        points += 3;
        reasons.push("No offers yet");
      } else if (c.offers <= 2) {
        points += 1;
        reasons.push(`Only ${c.offers} offer${c.offers === 1 ? "" : "s"} so far`);
      }
      if (c.bidding_closes_at) {
        const left = (new Date(c.bidding_closes_at).getTime() - at) / HOUR;
        if (left <= 12) {
          points += 1;
          reasons.push(`Closes in ${Math.max(1, Math.round(left))}h`);
        }
      }
      if (c.round > 1) reasons.push(`Round ${c.round}: it needs someone reliable`);
      if (active >= s.maxActiveIssues) reasons.push(`You hold ${active} issues already, so you cannot win until one is done`);
      return { issue: c, score: points, reasons, watching: watched.has(c.id) };
    })
    .sort((a, b) => b.score - a.score || a.issue.offers - b.issue.offers);
}

// --- Coaching and badges ------------------------------------------------------------------------------------------------
const MILESTONES = [0.6, 0.7, 0.8, 0.9];

export async function coaching(login: string): Promise<T.Coaching> {
  const s = settings();
  const c = await getContributor(login);
  const trust = c?.trust ?? TRUST_PRIOR;
  const alpha = s.trustAlpha;

  const next = MILESTONES.find((m) => m > trust + 1e-9) ?? null;
  // On time pulls trust towards 1: after n of them, 1 - (1 - t)(1 - alpha)^n.
  const steps = next === null ? null : Math.max(1, Math.ceil(Math.log((1 - next) / (1 - trust)) / Math.log(1 - alpha) - 1e-9));

  const outcomes = [Outcome.ON_TIME, Outcome.LATE, Outcome.WITHDREW, Outcome.ABANDONED];
  const nextOutcome = outcomes.map((o) => ({ outcome: o, after: updateTrust(trust, o, alpha) }));

  const history = c?.history ?? [];
  let streak = 0;
  for (let i = history.length - 1; i >= 0 && history[i].outcome === "on_time"; i--) streak++;

  const tips: string[] = [];
  if (!c) tips.push("Everyone starts at 0.50. Win a round and finish on time to build your record.");
  if (c && c.abandoned > 0) {
    const silence = updateTrust(trust, Outcome.ABANDONED, alpha);
    const handBack = updateTrust(trust, Outcome.WITHDREW, alpha);
    tips.push(
      `If you cannot finish, hand it back: that costs ${(trust - handBack).toFixed(2)}, while going quiet costs ${(trust - silence).toFixed(2)}.`,
    );
  }
  if (c && c.late > c.on_time)
    tips.push("Promise a little more time. A realistic promise that lands on time beats a fast one that lands late.");
  if (c && c.active >= s.maxActiveIssues) tips.push(`You hold ${c.active} issues, the most allowed. Finish one before your next win.`);
  const worst = [...history].sort((a, b) => a.after - a.before - (b.after - b.before))[0];
  if (worst && worst.after < worst.before) {
    tips.push(
      `Your biggest drop was ${(worst.before - worst.after).toFixed(2)} (${worst.outcome.replace("_", " ")}). One on time finish now adds ${(updateTrust(trust, Outcome.ON_TIME, alpha) - trust).toFixed(2)}.`,
    );
  }

  const finished = (c?.on_time ?? 0) + (c?.late ?? 0);
  const badges: T.Coaching["badges"] = [];
  if (streak >= 2)
    badges.push({ id: "streak", label: `${streak} on time in a row`, detail: "Your latest finishes were all on time", tone: "tone-green" });
  if (finished >= 1) badges.push({ id: "first", label: "First finish", detail: "Delivered a merged pull request", tone: "tone-blue" });
  if (finished >= 5) badges.push({ id: "five", label: "Five finished", detail: "Five issues merged", tone: "tone-purple" });
  if (trust >= 0.8) badges.push({ id: "trusted", label: "Highly trusted", detail: "Trust of 0.80 or more", tone: "tone-yellow" });
  if (finished >= 3 && (c?.abandoned ?? 0) === 0)
    badges.push({ id: "reliable", label: "Never went quiet", detail: "Three or more finishes and no silent releases", tone: "tone-teal" });
  if ((c?.withdrew ?? 0) > 0 && (c?.abandoned ?? 0) === 0)
    badges.push({ id: "honest", label: "Says when they cannot", detail: "Handed issues back instead of going quiet", tone: "tone-gray" });

  return { trust, next_milestone: next, on_time_to_milestone: steps, next_outcome: nextOutcome, tips, badges, streak };
}

// --- Calendar ---------------------------------------------------------------------------------------------------------------
type IssueRef = NonNullable<T.CalendarEvent["issue"]>;

export async function calendar(login: string): Promise<T.Calendar> {
  const s = settings();
  const db = await database();
  const at = now();
  const events: T.CalendarEvent[] = [];
  const push = (e: Omit<T.CalendarEvent, "past">) => events.push({ ...e, past: new Date(e.end ?? e.start).getTime() < at });

  const issues = new Map<number, IssueRef>();
  for (const r of await db.all<{ id: number; number: number; title: string; repo: string; status: T.Status }>(
    "SELECT id, number, title, repo, status FROM issues",
  )) {
    issues.set(Number(r.id), { id: Number(r.id), number: Number(r.number), title: r.title, repo: r.repo, status: r.status });
  }
  const ref = (id: number) => issues.get(id) ?? null;
  const every = s.checkinEveryHours * HOUR;
  const grace = s.replyGraceHours * HOUR;

  // Everything about issues you hold or held.
  for (const row of await db.all("SELECT * FROM assignments WHERE LOWER(login) = ? ORDER BY assigned_at", [key(login)])) {
    const a = fromRow(ASSIGNMENTS, row);
    const issue = ref(a.issueId);
    const label = issue ? `#${issue.number}` : "an issue";
    push({
      id: `won-${a.id}`,
      kind: "won",
      start: iso(a.assignedAt),
      end: null,
      title: a.adopted ? `Adopted ${label}` : `Won ${label}`,
      detail: `Promised ${humanizeHours(a.promisedHours)}. Deadline ${new Date(a.dueAt).toUTCString().slice(5, 22)} UTC.`,
      issue,
    });

    if (a.endedAt === null) {
      const paused = issue?.status === "in_review";
      push({
        id: `due-${a.id}`,
        kind: "deadline",
        start: iso(a.dueAt),
        end: null,
        title: `${label} due`,
        detail: paused
          ? "Your pull request is in review, so the clock is paused."
          : `Open a pull request that says “Fixes ${label}” by then${a.extensions < s.maxExtensions ? ", or ask for more time" : ""}.`,
        issue,
      });
      if (a.waitingSince !== null) {
        push({
          id: `asked-${a.id}`,
          kind: "asked",
          start: iso(a.waitingSince),
          end: null,
          title: `Agent asked about ${label}`,
          detail: "Waiting for your reply. One click on Your work answers it.",
          issue,
        });
        push({
          id: `stall-${a.id}`,
          kind: "stall",
          start: iso(a.waitingSince + grace),
          end: null,
          title: `${label} turns stalled`,
          detail: `If there is still no reply ${s.replyGraceHours} hours after the question.`,
          issue,
        });
        push({
          id: `release-${a.id}`,
          kind: "release",
          start: iso(a.waitingSince + 2 * grace),
          end: null,
          title: `Release from ${label}`,
          detail: "If you stay silent, the issue goes back on the board and your trust drops.",
          issue,
        });
      } else if (!paused && a.nextCheckinAt !== null) {
        // The scheduled check-ins, up to the deadline.
        for (let t = a.nextCheckinAt, n = 0; t < a.dueAt && n < 14; t += every, n++) {
          push({
            id: `checkin-${a.id}-${n}`,
            kind: "checkin",
            start: iso(t),
            end: null,
            title: `Check in on ${label}`,
            detail: "The agent will ask how it is going. A short reply is enough.",
            issue,
          });
        }
      }
    } else if (a.outcome && a.outcome !== Outcome.CANCELLED) {
      const good = a.outcome === Outcome.ON_TIME || a.outcome === Outcome.LATE;
      push({
        id: `end-${a.id}`,
        kind: good ? "finished" : "released",
        start: iso(a.endedAt),
        end: null,
        title: good ? `${label} merged${a.outcome === Outcome.LATE ? " late" : ""}` : `Released from ${label}`,
        detail:
          {
            on_time: "Merged on time. Trust went up.",
            late: "Merged after the deadline.",
            withdrew: "You handed it back.",
            abandoned: "Released after no reply.",
          }[a.outcome] ?? "",
        issue,
      });
    }
  }

  // Offers you made, and when their rounds close.
  for (const b of await db.all<{ id: number; issue_id: number; round: number; promised_hours: number; placed_at: number }>(
    "SELECT b.id, b.issue_id, b.round, b.promised_hours, b.placed_at FROM bids b WHERE LOWER(b.login) = ?",
    [key(login)],
  )) {
    const issue = ref(Number(b.issue_id));
    push({
      id: `bid-${b.id}`,
      kind: "bid_placed",
      start: iso(Number(b.placed_at)),
      end: null,
      title: `Offered ${humanizeHours(Number(b.promised_hours))} on #${issue?.number ?? "?"}`,
      detail: "Offers stay sealed until the round closes.",
      issue,
    });
  }
  const open = await db.all<{ id: number; bidding_closes_at: number; round: number }>(
    "SELECT id, bidding_closes_at, round FROM issues WHERE status = 'bidding' AND bidding_closes_at IS NOT NULL",
  );
  const bidOn = new Set(
    (await db.all<{ issue_id: number; round: number }>("SELECT issue_id, round FROM bids WHERE LOWER(login) = ?", [key(login)])).map(
      (b) => `${b.issue_id}:${b.round}`,
    ),
  );
  const watched = await watching(login);
  for (const i of open) {
    const issue = ref(Number(i.id));
    const mine = bidOn.has(`${i.id}:${i.round}`);
    if (!mine && !watched.has(Number(i.id))) continue;
    push({
      id: `closes-${i.id}-${i.round}`,
      kind: mine ? "bidding_closes" : "watch_closes",
      start: iso(Number(i.bidding_closes_at)),
      end: null,
      title: `Round closes on #${issue?.number ?? "?"}`,
      detail: mine
        ? "Your offer is in. The best score wins when the round closes."
        : "You are watching this issue. Bid before the round closes.",
      issue,
    });
  }

  // Announced breaks.
  for (const p of await db.all<{ id: number; from_at: number; until_at: number; note: string }>(
    "SELECT * FROM away_periods WHERE LOWER(login) = ?",
    [key(login)],
  )) {
    push({
      id: `away-${p.id}`,
      kind: "away",
      start: iso(Number(p.from_at)),
      end: iso(Number(p.until_at)),
      title: "Away",
      detail: p.note || "No wins and no check ins while you are away.",
      issue: null,
    });
  }

  events.sort((a, b) => a.start.localeCompare(b.start));
  return { now: iso(at), events, feed_path: `/api/calendar/${calendarToken(login)}` };
}

// --- Private calendar feed (iCalendar) ----------------------------------------------------------------------------------------
/** "login.signature": anyone with the link can read that person's calendar, nobody can
 *  guess another person's. Changing SESSION_SECRET changes every link. */
export function calendarToken(login: string): string {
  const sig = createHmac("sha256", `calendar:${settings().sessionSecret}`).update(key(login)).digest("base64url").slice(0, 32);
  return `${encodeURIComponent(key(login))}.${sig}`;
}

export function loginFromToken(token: string): string | null {
  const dot = token.lastIndexOf(".");
  if (dot < 1) return null;
  let login: string;
  try {
    login = decodeURIComponent(token.slice(0, dot));
  } catch {
    return null;
  }
  const expected = Buffer.from(calendarToken(login));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given) ? login : null;
}

const icsDate = (isoString: string) => isoString.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = (s: string) =>
  s
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/[,;]/g, (m) => `\\${m}`);

export async function calendarFeed(login: string): Promise<string> {
  const s = settings();
  const { events } = await calendar(login);
  const stamp = icsDate(new Date(now()).toISOString());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ClaimBot//Calendar//EN",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:ClaimBot (${login})`,
  ];
  for (const e of events.filter((x) => !x.past || x.kind !== "checkin")) {
    const end = e.end ?? new Date(new Date(e.start).getTime() + 30 * 60_000).toISOString();
    const url = e.issue ? `${s.appUrl}/issues/${e.issue.id}` : `${s.appUrl}/me`;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.id}@claimbot`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsDate(e.start)}`,
      `DTEND:${icsDate(end)}`,
      `SUMMARY:${icsText(e.issue ? `${e.title}: ${e.issue.title}` : e.title)}`,
      `DESCRIPTION:${icsText(`${e.detail}\n${url}`)}`,
      `URL:${url}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  // RFC 5545: lines end with CRLF and are folded at 75 octets.
  return lines.map((l) => (l.length > 75 ? l.match(/.{1,74}/g)!.join("\r\n ") : l)).join("\r\n") + "\r\n";
}
