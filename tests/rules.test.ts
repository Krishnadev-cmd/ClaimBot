// The pure parts: scoring, trust, comment parsing and the agent's keyword fallback.
// No database needed.

import assert from "node:assert/strict";
import { test } from "node:test";
import * as fallback from "../src/server/ai/fallback.ts";
import { parseDecision, stripFences } from "../src/server/ai/agent.ts";
import type { Situation } from "../src/server/ai/prompts.ts";
import { humanizeHours, linkedIssueNumbers, parseCommand } from "../src/server/core/commands.ts";
import { Outcome, Verdict } from "../src/server/core/enums.ts";
import { loadScore, pickWinner, rank, speedScore, updateTrust, type Offer, type Rules } from "../src/server/core/scoring.ts";

const RULES: Rules = {
  weightTrust: 0.6,
  weightSpeed: 0.25,
  weightLoad: 0.15,
  speedReferenceHours: 48,
  maxActiveIssues: 3,
  maxClaimHours: 720,
};
const T0 = Date.UTC(2026, 0, 1);

function offer(login: string, hours: number, o: { trust?: number; active?: number; minutes?: number; failed?: boolean } = {}): Offer {
  return {
    login,
    promisedHours: hours,
    trust: o.trust ?? 0.5,
    activeIssues: o.active ?? 0,
    placedAt: T0 + (o.minutes ?? 0) * 60_000,
    failedBefore: o.failed ?? false,
  };
}

// --- scoring -------------------------------------------------------------------------------
test("speed is a half at the reference", () => {
  assert.equal(speedScore(48, 48), 0.5);
  assert.equal(speedScore(0, 48), 1);
  assert.ok(speedScore(24, 48) > speedScore(72, 48));
});

test("load drops to zero at the limit", () => {
  assert.equal(loadScore(0, 3), 1);
  assert.equal(loadScore(3, 3), 0);
});

test("trust can beat a faster promise", () => {
  const ranked = rank([offer("fast", 24, { trust: 0.3 }), offer("reliable", 72, { trust: 0.9 })], RULES);
  assert.equal(pickWinner(ranked)?.login, "reliable");
});

test("an exact tie goes to the earlier offer", () => {
  const ranked = rank([offer("late", 48, { minutes: 5 }), offer("early", 48, { minutes: 1 })], RULES);
  assert.deepEqual(
    ranked.map((s) => s.login),
    ["early", "late"],
  );
});

test("people who failed or are busy cannot win", () => {
  const ranked = rank(
    [offer("failed", 24, { trust: 1, failed: true }), offer("busy", 24, { trust: 1, active: 3 }), offer("ok", 200, { trust: 0.2 })],
    RULES,
  );
  assert.equal(pickWinner(ranked)?.login, "ok");
  const notes = Object.fromEntries(ranked.map((s) => [s.login, s.note]));
  assert.equal(notes.failed, "already failed this issue");
  assert.match(notes.busy, /holds 3/);
});

test("trust moves towards the outcome", () => {
  assert.equal(updateTrust(0.5, Outcome.ON_TIME, 0.3), 0.65);
  assert.equal(updateTrust(0.5, Outcome.ABANDONED, 0.3), 0.35);
  assert.ok(updateTrust(0.5, Outcome.WITHDREW, 0.3) > updateTrust(0.5, Outcome.ABANDONED, 0.3));
  assert.equal(updateTrust(0.5, Outcome.CANCELLED, 0.3), 0.5);
});

// --- commands --------------------------------------------------------------------------------
test("claim parsing", () => {
  assert.deepEqual(parseCommand("/claim 3 days"), { name: "claim", hours: 72, pitch: "" });
  assert.equal((parseCommand("/claim 12h") as { hours: number }).hours, 12);
  assert.equal((parseCommand("/claim 1 week") as { hours: number }).hours, 168);
  assert.equal((parseCommand("/CLAIM 2d - I know this code") as { pitch: string }).pitch, "I know this code");
  assert.equal(parseCommand("I will /claim it later"), null);
  assert.equal(parseCommand("/claim soon"), null);
  assert.equal(parseCommand("/unclaim")?.name, "unclaim");
});

test("linked issues and humanize", () => {
  assert.deepEqual(linkedIssueNumbers("Fixes #12 and closes acme/web#7"), [12, 7]);
  assert.deepEqual(linkedIssueNumbers("see #12"), []);
  assert.equal(humanizeHours(6), "6 hours");
  assert.equal(humanizeHours(24), "1 day");
  assert.equal(humanizeHours(36), "1.5 days");
});

// --- the agent's keyword fallback and its JSON check -------------------------------------------
const situation = (hoursLeft = 24): Situation => ({
  issueTitle: "t",
  issueBody: "",
  holder: "ann",
  promisedHours: 72,
  hoursElapsed: 48,
  hoursLeft,
  extensionsUsed: 0,
  extensionsMax: 1,
  status: "assigned",
  conversation: [],
});

test("the fallback reads common replies", () => {
  const s = situation();
  assert.equal(fallback.judge(s, "Going well, PR tomorrow").verdict, Verdict.WORKING);
  assert.equal(fallback.judge(s, "I'm stuck on the failing test").verdict, Verdict.BLOCKED);
  assert.equal(fallback.judge(s, "Sorry, I can't do this anymore").verdict, Verdict.GIVING_UP);
  assert.equal(fallback.judge(s, "hmm").verdict, Verdict.UNCLEAR);
  const time = fallback.judge(s, "Could I get 2 more days?");
  assert.deepEqual([time.verdict, time.extraHours], [Verdict.NEEDS_TIME, 48]);
});

test("fallback words match whole words only", () => {
  // "pr" must not match inside "surprise".
  assert.equal(fallback.judge(situation(), "surprise").verdict, Verdict.UNCLEAR);
});

test("the model's JSON is checked before it is trusted", () => {
  assert.deepEqual(parseDecision('{"verdict":"needs_time","extra_hours":48,"reply":"Sure."}'), {
    verdict: "needs_time",
    extraHours: 48,
    reply: "Sure.",
  });
  assert.throws(() => parseDecision('{"verdict":"maybe","reply":"x"}'), /verdict must be one of/);
  assert.throws(() => parseDecision('{"verdict":"working","reply":""}'), /reply must be/);
  assert.throws(() => parseDecision('{"verdict":"working","extra_hours":9999,"reply":"x"}'), /extra_hours/);
  assert.equal(stripFences('```json\n{"a":1}\n```'), '{"a":1}');
  assert.equal(stripFences('{"a":1}'), '{"a":1}');
});
