// Whole stories, driven through the same functions webhooks use.
//
// Default rules: 48h bidding window, check-in every 24h, 24h grace to reply, one
// extension, three failures before a maintainer is asked.

import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  HOUR,
  REPO,
  actions,
  advance,
  award,
  board,
  comments,
  freshWorld,
  holder,
  issue,
  label,
  runtime,
  say,
  setTrust,
  trustOf,
} from "./helpers.ts";

beforeEach(freshWorld);

// --- bidding ---------------------------------------------------------------------------------
test("labelling opens a round and sets the status label", async () => {
  await label();
  assert.equal((await issue()).status, "bidding");
  assert.match(comments(1)[0], /open for claims/);
  assert.ok(actions("add_label").some((c) => c.label === "claimbot: bidding"));
});

test("the round closes and the best offer wins", async () => {
  await setTrust("ann", 0.9);
  await setTrust("ben", 0.2);
  await label();
  await say("ben", "/claim 1 day");
  await say("ann", "/claim 3 days");
  await advance(47);
  assert.equal((await issue()).status, "bidding"); // window not over yet
  await advance(1);

  const i = await issue();
  assert.equal(i.status, "assigned");
  assert.equal(holder(i)?.login, "ann");
  assert.equal(actions("assign").at(-1)?.login, "ann");
  assert.match(comments(1).at(-1)!, /\*\*@ann\*\* gets this issue/);
  // The old status label is swapped for the new one.
  assert.equal(actions("remove_label").at(-1)?.label, "claimbot: bidding");
  assert.equal(actions("add_label").at(-1)?.label, "claimbot: assigned");
  // Every score is kept on the bid, so the dashboard can explain the decision.
  assert.ok(i.bids.every((b) => b.total !== null && b.eligible !== null));
});

test("one offer per person per round", async () => {
  await label();
  await say("ann", "/claim 3 days");
  await say("ann", "/claim 1 day");
  assert.equal((await issue()).bids.length, 1);
  assert.match(comments(1).at(-1)!, /already have an offer/);
});

test("only collaborators can bid when configured", async () => {
  runtime.overrideSettings({ claimers: "collaborators" });
  runtime.fakeGitHub().outsiders.add("zed");
  await label();
  await say("zed", "/claim 1 day");
  await say("ann", "/claim 2 days");
  assert.deepEqual(
    (await issue()).bids.map((b) => b.login),
    ["ann"],
  );
  assert.match(comments(1).at(-2)!, /only collaborators/);
});

test("no offers keeps the round open", async () => {
  await label();
  await advance(48);
  assert.equal((await issue()).status, "bidding");
  assert.match(comments(1).at(-1)!, /Nobody could take this issue/);
});

test("removing the label cancels an open round", async () => {
  await label();
  await runtime.run((bot) => board.issueUnlabeled(bot, REPO, 1));
  assert.equal((await issue()).status, "cancelled");
});

test("an /unclaim during bidding withdraws the offer", async () => {
  await label();
  await say("ann", "/claim 2 days");
  await say("ann", "/unclaim");
  assert.equal((await issue()).bids.length, 0);
});

// --- the original problem: an assignee who goes quiet -------------------------------------------
test("an existing assignee is adopted, then released when silent", async () => {
  await label(1, ["cara"]);
  let i = await issue();
  assert.equal(i.status, "assigned");
  assert.ok(holder(i)?.adopted);
  assert.deepEqual(actions("assign"), []); // already assigned on GitHub

  await advance(24); // check-in
  assert.notEqual(holder(await issue())?.waitingSince, null);
  await advance(24); // no reply for 24h -> stalled
  assert.equal((await issue()).status, "stalled");
  assert.match(comments(1).at(-1)!, /I have not heard back/);
  await advance(24); // no reply for 48h -> released

  i = await issue();
  assert.equal(holder(i), null);
  assert.equal(i.assignments[0].outcome, "abandoned");
  assert.equal(actions("unassign").at(-1)?.login, "cara");
  assert.equal(i.status, "bidding");
  assert.equal(i.round, 2);
  assert.ok((await trustOf("cara")) < 0.5);
});

test("a reply brings a stalled issue back", async () => {
  await award();
  await advance(48); // asked at 24h, stalled at 48h
  assert.equal((await issue()).status, "stalled");
  await say("ann", "Sorry, was away. Working on it now, nearly there");
  const i = await issue();
  assert.equal(i.status, "in_progress");
  assert.equal(holder(i)?.waitingSince, null);
  const reply = i.events.filter((e) => e.kind === "user").at(-1)!;
  assert.equal(reply.tag, "rules: working"); // the reply is tagged with the verdict
});

// --- the agent understands replies --------------------------------------------------------------
test("a blocked reply sets blocked and checks in sooner", async () => {
  await award();
  await say("ann", "I'm stuck, the tests keep failing");
  const i = await issue();
  assert.equal(i.status, "blocked");
  const inHours = (holder(i)!.nextCheckinAt! - runtime.now()) / HOUR;
  assert.ok(Math.abs(inHours - 12) < 0.01);
});

test("one extension, then release", async () => {
  await award();
  const due = holder(await issue())!.dueAt;
  await say("ann", "Could I have 2 more days please?");
  assert.equal(holder(await issue())!.dueAt - due, 48 * HOUR);
  assert.match(comments(1).at(-1)!, /extended your deadline by 2 days/);

  await say("ann", "I need more time again, sorry");
  const i = await issue();
  assert.equal(holder(i), null);
  assert.equal(i.assignments[0].outcome, "withdrew");
  assert.equal(i.status, "bidding");
});

test("an extension is capped at the original promise", async () => {
  await award("ann", "1 day");
  const due = holder(await issue())!.dueAt;
  await say("ann", "need 2 more weeks");
  assert.equal(holder(await issue())!.dueAt - due, 24 * HOUR);
});

test("giving up and /unclaim hand the issue back", async () => {
  await award();
  await say("ann", "I can't do this, someone else should take it");
  assert.equal((await issue()).assignments[0].outcome, "withdrew");

  await award("ben", "3 days", 2);
  await say("ben", "/unclaim", 2);
  assert.equal((await issue(2)).assignments[0].outcome, "withdrew");
});

test("vague replies do not reset the silence clock", async () => {
  await award();
  await advance(24); // the agent asks
  const asked = holder(await issue())!.waitingSince;
  await say("ann", "hmm");
  assert.equal(holder(await issue())!.waitingSince, asked);
  await advance(24);
  assert.equal((await issue()).status, "stalled"); // warned 24h after the question
  await advance(24);
  assert.equal((await issue()).status, "bidding"); // released 48h after the question
});

test("'working' after the deadline counts as asking for time", async () => {
  await award("ann", "1 day");
  await advance(24); // deadline passes, the agent asks
  await say("ann", "still working on it");
  assert.equal(holder(await issue())!.extensions, 1);
});

// --- pull requests ------------------------------------------------------------------------------
test("pull request, review and merge", async () => {
  await award();
  await runtime.run((bot) => board.prOpened(bot, REPO, 50, "ann", "Fixes #1", false));
  assert.equal((await issue()).status, "in_review");
  await advance(24 * 10); // paused: no check-ins, no release
  assert.equal(holder(await issue())?.login, "ann");

  await runtime.run((bot) => board.prChangesRequested(bot, REPO, 50));
  assert.equal((await issue()).status, "in_progress");
  await runtime.run((bot) => board.prUpdated(bot, REPO, 50));
  assert.equal((await issue()).status, "in_review");

  await runtime.run((bot) => board.prClosed(bot, REPO, 50, true));
  const i = await issue();
  assert.equal(i.status, "done");
  assert.equal(i.assignments[0].outcome, "on_time");
  assert.ok((await trustOf("ann")) > 0.5);
});

test("a draft PR counts as progress but keeps the clock running", async () => {
  await award();
  await advance(24);
  await runtime.run((bot) => board.prOpened(bot, REPO, 50, "ann", "Fixes #1", true));
  const i = await issue();
  assert.equal(i.status, "in_progress");
  assert.equal(holder(i)?.waitingSince, null);
  assert.equal(holder(i)?.prNumber, null);
});

test("a PR from someone else is ignored", async () => {
  await award();
  await runtime.run((bot) => board.prOpened(bot, REPO, 51, "ben", "Fixes #1", false));
  assert.equal((await issue()).status, "assigned");
});

test("the issue closing before the merge event still credits the holder", async () => {
  await award();
  await runtime.run((bot) => board.prOpened(bot, REPO, 50, "ann", "Fixes #1", false));
  await runtime.run((bot) => board.issueClosed(bot, REPO, 1)); // GitHub can send this first
  assert.equal((await issue()).status, "in_review");
  await runtime.run((bot) => board.prClosed(bot, REPO, 50, true));
  assert.equal((await issue()).assignments[0].outcome, "on_time");
});

// --- after failures -------------------------------------------------------------------------------
test("someone who failed cannot win the next round", async () => {
  await award();
  await say("ann", "/unclaim");
  await say("ann", "/claim 1 day");
  await say("ben", "/claim 9 days");
  await advance(48);
  assert.equal(holder(await issue())?.login, "ben");
});

async function failThreeTimes() {
  await label();
  for (const login of ["ann", "ben", "cara"]) {
    await say(login, "/claim 2 days");
    await advance(48);
    await say(login, "/unclaim");
  }
}

test("too many failures asks a maintainer", async () => {
  await failThreeTimes();
  assert.equal((await issue()).status, "needs_maintainer");
  assert.equal(actions("add_label").at(-1)?.label, "claimbot: needs maintainer");
});

test("re-labelling after escalation is a fresh start", async () => {
  await failThreeTimes();
  await label(); // a maintainer splits the task and re-labels
  let i = await issue();
  assert.equal(i.status, "bidding");
  assert.equal(i.round, 4);
  await say("ann", "/claim 2 days");
  await advance(48);
  i = await issue();
  assert.equal(holder(i)?.login, "ann"); // earlier failures no longer count
});
