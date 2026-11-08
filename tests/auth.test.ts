// Sign-in and the dev/prod switch: sessions, stored tokens, roles, and what production refuses.

import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { freshWorld, runtime } from "./helpers.ts";

const auth = await import("../src/server/auth.ts");
const { loadSettings } = await import("../src/server/config.ts");
const q = await import("../src/server/queries.ts");
const { receiveWebhook } = await import("../src/server/github/receive.ts");

beforeEach(freshWorld);
afterEach(() => {
  delete process.env.APP_ENV;
  delete process.env.ADMIN_LOGINS;
});

const SECRET = "test-secret";
const NOW = 1_800_000_000_000;

test("APP_ENV picks the mode: development simulates, production goes live", () => {
  delete process.env.APP_MODE; // helpers.ts sets it; APP_ENV must decide on its own
  try {
    assert.equal(loadSettings().appEnv, "development");
    assert.equal(loadSettings().appMode, "simulate");
    assert.deepEqual(loadSettings().adminLogins, ["maintainer"]);
    process.env.APP_ENV = "prod";
    const prod = loadSettings();
    assert.equal(prod.appEnv, "production");
    assert.equal(prod.appMode, "live");
    assert.equal(prod.sessionSecret, ""); // never the development default
    assert.deepEqual(prod.adminLogins, []);
    process.env.APP_ENV = "staging";
    assert.throws(() => loadSettings(), /APP_ENV/);
  } finally {
    process.env.APP_MODE = "simulate";
  }
});

test("a session survives a round trip, but not tampering, expiry or another secret", () => {
  const s = auth.newSession({ ...loadSettings(), adminLogins: ["ann"] }, { login: "Ann", name: "Ann A" }, NOW);
  assert.equal(s.role, "admin"); // logins are compared case-insensitively
  const token = auth.signSession(SECRET, s);

  assert.equal(auth.readSession(SECRET, token, NOW)?.login, "Ann");
  assert.equal(auth.readSession("other-secret", token, NOW), null);
  assert.equal(auth.readSession(SECRET, token, s.exp + 1), null);

  const [body, mac] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ ...s, role: "admin", login: "eve" })).toString("base64url");
  assert.equal(auth.readSession(SECRET, `${forged}.${mac}`, NOW), null);
  assert.equal(auth.readSession(SECRET, body, NOW), null);
  assert.equal(auth.readSession(SECRET, undefined, NOW), null);
});

test("stored GitHub tokens are encrypted and only readable with the same secret", () => {
  const sealed = auth.encrypt(SECRET, "gho_example");
  assert.ok(!sealed.includes("gho_example"));
  assert.notEqual(auth.encrypt(SECRET, "gho_example"), sealed); // a fresh IV every time
  assert.equal(auth.decrypt(SECRET, sealed), "gho_example");
  assert.throws(() => auth.decrypt("other-secret", sealed));
});

test("the connected admin's token becomes ClaimBot's GitHub access", async () => {
  const db = await runtime.database();
  await db.run("DELETE FROM accounts");
  assert.equal(await auth.connection(db, SECRET), null);

  await auth.rememberAccount(db, { login: "maint", name: "M", avatar_url: null }, NOW);
  await auth.saveConnection(db, SECRET, "maint", "gho_token", "repo,admin:repo_hook", NOW);
  const conn = await auth.connection(db, SECRET);
  assert.equal(conn?.login, "maint");
  assert.equal(conn?.token, "gho_token");
  assert.equal(await auth.connection(db, "rotated-secret"), null); // unreadable, so not used

  await auth.dropConnection(db);
  assert.equal(await auth.connection(db, SECRET), null);
});

test("test users exist only for development sign-in", () => {
  assert.equal(auth.devUser("Maintainer")?.login, "maintainer");
  assert.equal(auth.devUser("mallory"), null);
});

test("OAuth asks for read:user to sign in and repo access only to connect", () => {
  const s = { ...loadSettings(), githubClientId: "id", githubClientSecret: "secret", appUrl: "https://claimbot.example" };
  const signin = new URL(auth.authorizeUrl(s, "signin", "st"));
  assert.equal(signin.searchParams.get("scope"), "read:user");
  assert.equal(signin.searchParams.get("redirect_uri"), "https://claimbot.example/api/auth/github/callback");
  assert.equal(signin.searchParams.get("state"), "st");
  assert.match(new URL(auth.authorizeUrl(s, "connect", "st")).searchParams.get("scope") ?? "", /repo admin:repo_hook/);
  assert.throws(() => auth.authorizeUrl({ ...s, githubClientId: "" }, "signin", "st"), /GITHUB_CLIENT_ID/);
});

test("production refuses webhooks when no secret is configured", async () => {
  runtime.overrideSettings({ appEnv: "production", githubWebhookSecret: "" });
  const res = await receiveWebhook({ event: "ping", deliveryId: "d-prod", signature: null, rawBody: "{}" });
  assert.equal(res.status, 503);
});

test("your work: offers in open rounds and issues still open to bid", async () => {
  const { sim } = await import("./helpers.ts");
  const a = await sim.newIssue("One");
  await sim.newIssue("Two");
  await sim.comment(a, "ann", "/claim 2 days");

  const work = await q.getMyWork("ann");
  assert.deepEqual(
    work.offers.map((o) => o.issue.title),
    ["One"],
  );
  assert.deepEqual(
    work.open_to_bid.map((i) => i.title),
    ["Two"],
  );

  const stranger = await q.getMyWork("newcomer");
  assert.equal(stranger.record, null);
  assert.equal(stranger.open_to_bid.length, 2);
});

test("the admin view never contains a token or secret", async () => {
  runtime.overrideSettings({ githubWebhookSecret: "hook-secret", githubClientSecret: "client-secret" });
  const db = await runtime.database();
  await auth.rememberAccount(db, { login: "maint", name: null, avatar_url: null }, NOW);
  await auth.saveConnection(db, runtime.settings().sessionSecret, "maint", "gho_secret_token", "repo", NOW);

  const info = await q.getAdminInfo();
  const text = JSON.stringify(info);
  for (const secret of ["gho_secret_token", "hook-secret", "client-secret", runtime.settings().sessionSecret]) {
    assert.ok(!text.includes(secret), `admin view leaked ${secret}`);
  }
  assert.equal(info.connection?.login, "maint");
  assert.equal(info.webhook_secret_set, true);
});
