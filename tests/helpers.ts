// Shared test setup: in-memory SQLite, the fake GitHub, keyword rules instead of the AI.
//
// Environment variables are set BEFORE the server code is imported, so the tests never
// depend on your .env. Each test file runs in its own Node process (node --test), so every
// file gets a fresh in-memory database.
//
// `npm run test:postgres` sets TEST_DATABASE_URL and runs the same tests against real
// PostgreSQL (scripts/test-postgres.mjs), through the same driver production uses.

import { after } from "node:test";

process.env.APP_ENV = "development";
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || "sqlite::memory:";
process.env.APP_MODE = "simulate";
process.env.LLM_ENABLED = "false"; // never call Groq from the tests
process.env.CLAIMERS = "anyone";
process.env.TICK_SECONDS = "3600";

const { loadSettings } = await import("../src/server/config.ts");
const runtime = await import("../src/server/runtime.ts");
const sim = await import("../src/server/sim.ts");
const board = await import("../src/server/services/board.ts");

after(async () => { await (await runtime.database()).close(); });

export { board, runtime, sim };
export const REPO = "harborbooks/ledger";
export const HOUR = 3_600_000;

/** Every test starts with empty tables, real time, default settings and an empty GitHub log. */
export async function freshWorld(): Promise<void> {
  runtime.overrideSettings(loadSettings());
  await sim.reset();
  runtime.fakeGitHub().outsiders.clear();
}

/** Move time forward hour by hour, ticking after each hour (like the simulator). */
export const advance = (hours: number) => sim.advance(hours);

/** The issue as it is in the database right now (a fresh copy each call). */
export function issue(number = 1) {
  return runtime.run(async (bot) => (await bot.store.findIssue(REPO, number))!);
}

export function holder(i: Awaited<ReturnType<typeof issue>>) {
  return i.assignments.find((a) => a.endedAt === null) ?? null;
}

export function label(number = 1, assignees: string[] = []) {
  return runtime.run((bot) => board.issueLabeled(bot, REPO, number, `Issue ${number}`, "body", "", assignees));
}

export function say(login: string, text: string, number = 1) {
  return runtime.run((bot) => board.comment(bot, REPO, number, login, text));
}

export function setTrust(login: string, trust: number) {
  return runtime.run(async (bot) => {
    (await bot.contributor(login)).trust = trust;
  });
}

export function trustOf(login: string) {
  return runtime.run(async (bot) => (await bot.contributor(login)).trust);
}

/** Label an issue, let `winner` claim it, and close the round. */
export async function award(winner = "ann", hours = "3 days", number = 1) {
  await label(number);
  await say(winner, `/claim ${hours}`, number);
  await advance(48);
  const i = await issue(number);
  if (holder(i)?.login !== winner) throw new Error(`expected ${winner} to win`);
  return i;
}

export function comments(number?: number): string[] {
  return runtime
    .fakeGitHub()
    .calls.filter((c) => c.action === "comment" && (number === undefined || c.number === number))
    .map((c) => c.body!);
}

export function actions(name: string) {
  return runtime.fakeGitHub().calls.filter((c) => c.action === name);
}
