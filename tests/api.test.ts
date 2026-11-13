// What the dashboard and GitHub call: the read queries, the simulator and the webhook door.
// (The route files under src/app/api only pass requests to these functions.)

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { beforeEach, test } from "node:test";
import { freshWorld, runtime, sim } from "./helpers.ts";

const q = await import("../src/server/queries.ts");
const { receiveWebhook } = await import("../src/server/github/receive.ts");

beforeEach(freshWorld);

test("health and rules", async () => {
  const health = await q.getHealth();
  assert.equal(health.mode, "simulate");
  assert.equal(health.database, process.env.TEST_DATABASE_URL ? "postgres" : "sqlite");
  assert.equal(q.getRules().trigger_label, "help wanted");
});

test("the story fills the board", async () => {
  await sim.story();
  const issues = await q.listIssues();
  const byNumber = Object.fromEntries(issues.map((i) => [i.number, i]));
  assert.equal(byNumber[101].status, "bidding");
  assert.equal(byNumber[101].offers, 3);
  assert.equal(byNumber[102].holder, "cara");
  assert.equal(byNumber[103].status, "in_progress");
  assert.equal(byNumber[104].status, "done");

  const detail = (await q.getIssue(byNumber[101].id))!;
  assert.equal(detail.bids.length, 3);
  assert.ok(detail.events.length > 0);

  const people = await q.listContributors();
  assert.equal(people[0].login, "ann");
  assert.equal((await q.getContributor("ANN"))?.login, "ann"); // logins are case-insensitive
  assert.equal(await q.getIssue(9999), null);
});

test("advancing time closes the round", async () => {
  await sim.story();
  await sim.advance(48);
  const i = (await q.listIssues()).find((x) => x.number === 101)!;
  assert.equal(i.holder, "ann");
  assert.equal(i.status, "assigned");
});

test("the simulated PR flow", async () => {
  const id = await sim.newIssue("Fix it");
  await sim.comment(id, "ann", "/claim 1 day");
  await sim.advance(48);
  await assert.rejects(sim.pullRequest(id, "merge"), /open a PR first/);
  await sim.pullRequest(id, "open");
  await sim.pullRequest(id, "merge");
  assert.equal((await q.getIssue(id))?.status, "done");
  assert.ok(q.getSimState().github_log.length > 0);
});

test("the webhook checks the signature and ignores retries", async () => {
  runtime.overrideSettings({ githubWebhookSecret: "s3cret" });
  const rawBody = JSON.stringify({
    action: "labeled",
    repository: { full_name: "harborbooks/ledger" },
    label: { name: "help wanted" },
    issue: { number: 7, title: "From GitHub", body: "", html_url: "", assignees: [] },
  });
  const signature = "sha256=" + createHmac("sha256", "s3cret").update(rawBody).digest("hex");
  const delivery = { event: "issues", deliveryId: "abc-1", signature, rawBody };

  assert.equal((await receiveWebhook({ ...delivery, signature: "sha256=nope" })).status, 401);
  assert.equal((await receiveWebhook(delivery)).body.result, "issue is on the board");
  assert.match(String((await receiveWebhook(delivery)).body.result), /duplicate/);
  assert.equal((await q.listIssues()).length, 1);
});
