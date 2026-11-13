// Contributor features: bidding and replying from the dashboard, notifications, away mode,
// watching, coaching and the calendar.

import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { HOUR, advance, freshWorld, runtime, sim } from "./helpers.ts";

const me = await import("../src/server/me.ts");
const q = await import("../src/server/queries.ts");
const { score } = await import("../src/server/core/scoring.ts");

beforeEach(freshWorld);

const titles = async (login: string) => (await me.notifications(login)).items.map((n) => n.title);

// --- Bidding from the dashboard ------------------------------------------------------------------
test("the preview is the real score, and shorter promises are shown when they score higher", async () => {
  const id = await sim.newIssue("Fix the date picker");
  const p = await me.bidPreview("ann", id, 72);
  const s = runtime.settings();
  const expected = score(
    { login: "ann", promisedHours: 72, trust: 0.5, activeIssues: 0, placedAt: 0, failedBefore: false },
    {
      weightTrust: s.weightTrust,
      weightSpeed: s.weightSpeed,
      weightLoad: s.weightLoad,
      speedReferenceHours: s.speedReferenceHours,
      maxActiveIssues: s.maxActiveIssues,
      maxClaimHours: s.maxClaimDays * 24,
    },
  );
  assert.equal(p.total, expected.total);
  assert.ok(p.can_bid && !p.already_bid);
  assert.ok(p.alternatives.find((a) => a.hours === 24)!.total > p.total);
});

test("a dashboard bid becomes a real offer, with a quoted copy on GitHub", async () => {
  const id = await sim.newIssue("Fix the date picker");
  await me.placeBid("ann", id, 48, "I wrote the date utilities");

  const issue = await q.getIssue(id);
  assert.equal(issue!.bids.length, 1);
  assert.equal(issue!.bids[0].promised_hours, 48);
  assert.equal(issue!.bids[0].pitch, "I wrote the date utilities");

  const copy = runtime.fakeGitHub().calls.find((c) => c.body?.includes("replied from the ClaimBot dashboard"));
  assert.ok(copy, "a copy is posted to GitHub");
  assert.match(copy!.body!, /^> \/claim 48h/m); // quoted, so it can never be read back as a command
  assert.equal((await me.bidPreview("ann", id, 48)).already_bid, true);
  await assert.rejects(me.placeBid("ann", id, 24, ""), /already made an offer/);
});

test("dashboard bids are checked before anything is posted", async () => {
  const id = await sim.newIssue("Fix the date picker");
  await assert.rejects(me.placeBid("ann", id, 0, ""), /at least 1 hour/);
  await assert.rejects(me.placeBid("ann", id, 24 * 365, ""), /at most/);
  await assert.rejects(me.placeBid("ann", 9999, 24, ""), /not found/);
});

// --- One click replies -------------------------------------------------------------------------------
test("only the holder can answer, and 'need 2 more days' grants an extension", async () => {
  const id = await sim.newIssue("Fix the date picker", "", "ann"); // adopted by ann
  await assert.rejects(me.quickReply("ben", id, "working"), /only the holder/);

  const before = (await q.getIssue(id))!.holder_assignment!.due_at;
  await me.quickReply("ann", id, "more_time");
  const after = (await q.getIssue(id))!.holder_assignment!;
  assert.ok(new Date(after.due_at) > new Date(before));
  assert.equal(after.extensions, 1);
  assert.ok((await titles("ann")).some((t) => /Extension granted/.test(t)));
});

test("'hand it back' releases the holder and reopens the issue", async () => {
  const id = await sim.newIssue("Fix the date picker", "", "ann");
  await me.quickReply("ann", id, "hand_back");
  const issue = await q.getIssue(id);
  assert.equal(issue!.status, "bidding");
  assert.ok((await titles("ann")).some((t) => /released from/.test(t)));
});

// --- Notifications ------------------------------------------------------------------------------------
test("closing a round tells the winner and the others, once", async () => {
  const id = await sim.newIssue("Fix the date picker");
  await sim.comment(id, "ann", "/claim 2 days");
  await sim.comment(id, "ben", "/claim 9 days");
  await advance(49);
  await advance(1); // a later tick must not repeat them

  const ann = await titles("ann");
  assert.equal(ann.filter((t) => /^You won/.test(t)).length, 1);
  assert.ok((await titles("ben")).some((t) => /went to @ann/.test(t)));
});

test("the holder hears about check-ins and is told before the deadline", async () => {
  const id = await sim.newIssue("Fix the date picker");
  await sim.comment(id, "ann", "/claim 1 day");
  await advance(49); // won: 24h promise, first check-in at 12h
  await advance(13);
  assert.ok((await titles("ann")).some((t) => /asked how/.test(t)));
  await me.quickReply("ann", id, "working");
  await advance(1);
  assert.ok((await titles("ann")).some((t) => /due in under 12 hours/.test(t)));
});

test("marking notifications read", async () => {
  const id = await sim.newIssue("Fix the date picker");
  await sim.comment(id, "ann", "/claim 2 days");
  await advance(49);
  const { items, unread } = await me.notifications("ann");
  assert.ok(unread >= 1);
  await me.markRead("ann", [items[0].id]);
  assert.equal((await me.notifications("ann")).unread, unread - 1);
  await me.markRead("ann", "all");
  assert.equal((await me.notifications("ann")).unread, 0);
});

// --- Away mode ----------------------------------------------------------------------------------------------
test("someone away cannot win a round", async () => {
  const id = await sim.newIssue("Fix the date picker");
  await me.setAway("ann", runtime.now() - HOUR, runtime.now() + 5 * 24 * HOUR, "holiday");
  await sim.comment(id, "ann", "/claim 1 day");
  await sim.comment(id, "ben", "/claim 5 days");
  await advance(49);
  const issue = await q.getIssue(id);
  assert.equal(issue!.holder, "ben");
  assert.equal(issue!.bids.find((b) => b.login === "ann")!.note, "away");
});

test("a holder who is away is not checked in on, and their silence is not punished", async () => {
  const id = await sim.newIssue("Fix the date picker", "", "ann");
  await advance(25); // the first check-in is asked
  assert.ok((await q.getIssue(id))!.holder_assignment!.waiting_since);

  await me.setAway("ann", runtime.now(), runtime.now() + 4 * 24 * HOUR, "");
  await advance(4 * 24); // 96h of silence, far past the 48h release
  const during = await q.getIssue(id);
  assert.equal(during!.holder, "ann", "still holds it");
  assert.notEqual(during!.status, "stalled");

  await advance(1); // back: the clock starts again from zero
  assert.equal((await q.getIssue(id))!.holder, "ann");
});

test("an away period can be cleared and must make sense", async () => {
  await assert.rejects(me.setAway("ann", runtime.now() + HOUR, runtime.now(), ""), /after the start/);
  await me.setAway("ann", runtime.now(), runtime.now() + 24 * HOUR, "");
  assert.equal((await me.awayPeriods("ann"))[0].active, true);
  await me.clearAway("ann");
  assert.equal((await me.awayPeriods("ann")).length, 0);
});

// --- Watching and recommendations -----------------------------------------------------------------------------
test("watchers hear when an issue reopens for bids", async () => {
  const id = await sim.newIssue("Fix the date picker", "", "ann");
  await me.setWatch("ben", id, true);
  await me.quickReply("ann", id, "hand_back");
  assert.ok((await titles("ben")).some((t) => /is open for bids/.test(t)));
});

test("recommendations skip issues you bid on and explain themselves", async () => {
  const a = await sim.newIssue("One");
  await sim.newIssue("Two");
  await sim.comment(a, "ann", "/claim 2 days");
  const picks = await me.recommendations("ann");
  assert.deepEqual(
    picks.map((p) => p.issue.title),
    ["Two"],
  );
  assert.ok(picks[0].reasons.includes("No offers yet"));
});

// --- Coaching ---------------------------------------------------------------------------------------------------
test("coaching counts the on time finishes to the next milestone", async () => {
  const c = await me.coaching("newcomer");
  assert.equal(c.trust, 0.5);
  assert.equal(c.next_milestone, 0.6);
  // 0.5 -> 0.65 after one on time finish (alpha 0.3), so one is enough for 0.60.
  assert.equal(c.on_time_to_milestone, 1);
  assert.equal(c.next_outcome.find((o) => o.outcome === "on_time")!.after, 0.65);
  assert.equal(c.next_outcome.find((o) => o.outcome === "abandoned")!.after, 0.35);
});

// --- Calendar ---------------------------------------------------------------------------------------------------
test("the calendar shows the holder's deadline and scheduled check-ins", async () => {
  await sim.newIssue("Fix the date picker", "", "ann"); // adopted: 7 day deadline
  const cal = await me.calendar("ann");
  const kinds = cal.events.map((e) => e.kind);
  assert.ok(kinds.includes("won"));
  assert.ok(kinds.includes("deadline"));
  assert.ok(kinds.filter((k) => k === "checkin").length >= 6);
});

test("the private calendar link works only untouched", async () => {
  const token = me.calendarToken("ann");
  assert.equal(me.loginFromToken(token), "ann");
  assert.equal(me.loginFromToken(token.replace(/^ann/, "ben")), null);
  assert.equal(me.loginFromToken(`${token}x`), null);
  await sim.newIssue("Fix the date picker", "", "ann");
  const ics = await me.calendarFeed("ann");
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /BEGIN:VEVENT/);
  assert.match(ics, /SUMMARY:.*due/);
});
