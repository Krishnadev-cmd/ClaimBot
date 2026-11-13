// The handful of things that live for the whole server process.
//
//     settings  read once from the environment (.env)
//     database  opened once; tables created on first use
//     clock     shared, so the simulator can move time for everyone
//     github    Live or Fake, decided by APP_ENV (or APP_MODE); live uses GITHUB_TOKEN or the
//               token an admin connected with GitHub OAuth (see auth.ts)
//     agent     one AI agent (or the keyword fallback)
//
// `run(fn)` is how every change to the board happens: webhooks, the simulator and the
// background tick all go through it.
//
// Why `globalThis`? Next.js may load this file more than once in the same process (the
// dev server reloads modules on every edit, and instrumentation.ts is bundled separately).
// Keeping the state on `globalThis` means there is still exactly one clock, one lock and
// one database connection.

import { CheckInAgent } from "./ai/agent.ts";
import { connection } from "./auth.ts";
import { loadSettings, productionProblems, type Settings } from "./config.ts";
import { openDatabase, type Database, type Sql } from "./db.ts";
import { FakeGitHub, LiveGitHub, type GitHubClient } from "./github/client.ts";
import { loadAway, saveNotices } from "./notices.ts";
import { acquireLease, lockDownPostgres, migrate } from "./schema.ts";
import { Bot } from "./services/bot.ts";
import * as checkins from "./services/checkins.ts";
import { SIM_OUTSIDER } from "./sim-cast.ts";
import { Store } from "./store.ts";
import type { GitHubCall } from "../lib/types.ts";

type State = {
  settings: Settings;
  database: Promise<Database> | null;
  clockOffsetMs: number;
  fakeCalls: GitHubCall[]; // what the fake GitHub was asked to do (simulate mode)
  outsiders: Set<string>; // simulated non-collaborators
  queue: Promise<unknown>; // the one-writer-at-a-time lock (see run())
  schedulerStarted: boolean;
};

const g = globalThis as unknown as { __claimbot?: State };

function state(): State {
  g.__claimbot ??= {
    settings: loadSettings(),
    database: null,
    clockOffsetMs: 0,
    fakeCalls: [],
    outsiders: new Set([SIM_OUTSIDER]),
    queue: Promise.resolve(),
    schedulerStarted: false,
  };
  return g.__claimbot;
}

export function settings(): Settings {
  return state().settings;
}

/** Change some settings for the rest of this process. Only the tests use this. */
export function overrideSettings(patch: Partial<Settings>): void {
  Object.assign(state().settings, patch);
}

// --- Clock ---------------------------------------------------------------------------
/** The only "what time is it" in the app. The simulator pushes it forward. */
export function now(): number {
  return Date.now() + state().clockOffsetMs;
}

export function clockOffsetHours(): number {
  return state().clockOffsetMs / 3_600_000;
}

export function advanceClock(hours: number): void {
  state().clockOffsetMs += hours * 3_600_000;
}

export function resetClock(): void {
  state().clockOffsetMs = 0;
}

// --- Shared objects ---------------------------------------------------------------------
export function database(): Promise<Database> {
  const s = state();
  s.database ??= (async () => {
    const db = await openDatabase(s.settings.databaseUrl, {
      caCert: s.settings.databaseCaCert || undefined,
      poolMax: s.settings.databasePoolMax,
    });
    try {
      const applied = await migrate(db);
      if (applied.length) console.log(`ClaimBot database: applied schema step(s) ${applied.join(", ")}`);
      await lockDownPostgres(db); // Supabase: RLS on, no access for the public API roles
      console.log(`ClaimBot database: ${db.dialect}${db.dialect === "sqlite" ? " (development; production uses Supabase)" : ""}`);
      return db;
    } catch (error) {
      await db.close().catch(() => undefined);
      throw error;
    }
  })().catch((error) => {
    // A cold-start timeout must not poison every later request on this instance.
    // Concurrent callers share this attempt; the next request can open a fresh pool.
    s.database = null;
    throw error;
  });
  return s.database;
}

/** The GitHub client, and the login it acts as (ClaimBot ignores that login's comments).
 *  Live: GITHUB_TOKEN if set, otherwise the token an admin connected on the admin page. */
export async function github(sql?: Sql): Promise<{ client: GitHubClient; actsAs: string }> {
  const s = state();
  if (s.settings.appMode !== "live") return { client: new FakeGitHub(s.fakeCalls, s.outsiders), actsAs: s.settings.botLogin };
  if (s.settings.githubToken) return { client: new LiveGitHub(s.settings.githubToken), actsAs: s.settings.botLogin };
  const conn = await connection(sql ?? (await database()), s.settings.sessionSecret);
  if (!conn) throw new Error("No GitHub access: sign in as an admin and press Connect GitHub on the admin page (or set GITHUB_TOKEN)");
  return { client: new LiveGitHub(conn.token), actsAs: conn.login };
}

/** The fake GitHub's call log and outsiders (simulate mode only). */
export function fakeGitHub(): { calls: GitHubCall[]; outsiders: Set<string> } {
  const s = state();
  return { calls: s.fakeCalls, outsiders: s.outsiders };
}

export function agent(): CheckInAgent {
  const s = settings();
  return new CheckInAgent(s.llmEnabled, {
    apiKey: s.groqApiKey,
    model: s.groqModel,
  });
}

// --- Changing the board ---------------------------------------------------------------------
/** Run `fn` with a Bot inside one database transaction, one call at a time.
 *
 *  One referee at a time: a webhook and the background tick could otherwise both decide to
 *  close the same round. Chaining every call on one promise queue is the simplest fix that
 *  is correct for a single server process. With several processes you would use row locks
 *  (SELECT ... FOR UPDATE) instead. */
export function run<T>(fn: (bot: Bot) => Promise<T>): Promise<T> {
  const s = state();
  const result = s.queue.then(async () => {
    const db = await database();
    return db.transaction(async (sql) => {
      const store = new Store(sql);
      const gh = await github(sql);
      // Comments posted with a connected admin's token appear under that admin's login, so
      // that is the login whose comments ClaimBot must not read back as commands.
      const bot = new Bot(store, gh.client, agent(), { ...s.settings, botLogin: gh.actsAs }, now);
      bot.away = await loadAway(sql, now());
      const value = await fn(bot);
      await store.flush(); // save every change before the transaction commits
      await saveNotices(sql, bot.notices, now()); // after the flush, so new issues have ids
      return value;
    });
  });
  s.queue = result.catch(() => undefined); // a failed call must not block the next one
  return result;
}

/** One pass of the agent's routine. Called by the scheduler and by POST /api/admin/tick. */
export async function tick(): Promise<void> {
  try {
    await run(checkins.tick);
  } catch (error) {
    console.error("tick failed:", error);
  }
}

/** This process's name in the scheduler lease. */
const PROCESS_ID = `${process.pid}-${Math.random().toString(36).slice(2, 10)}`;

/** The scheduler's tick: only the process that holds the "scheduler" lease runs the routine.
 *  ClaimBot is meant to run as one process; if a second one is started by mistake, it waits
 *  instead of posting every check-in twice. The lease lasts three ticks, so if the holder
 *  dies, another process takes over within three minutes (at the default 60s tick). */
async function scheduledTick(): Promise<void> {
  try {
    const s = state();
    const db = await database();
    const mine = await acquireLease(db, "scheduler", PROCESS_ID, s.settings.tickSeconds * 3000, Date.now());
    if (mine) await tick();
  } catch (error) {
    console.error("scheduled tick failed:", error);
  }
}

/** Start the background tick once per process (see instrumentation.ts). */
export function startScheduler(): void {
  const s = state();
  if (s.schedulerStarted) return;
  s.schedulerStarted = true;
  const every = s.settings.tickSeconds * 1000;
  console.log(
    `ClaimBot agent: env=${s.settings.appEnv}, mode=${s.settings.appMode}, ai=${s.settings.llmEnabled ? s.settings.groqModel : "keyword rules"}, tick every ${s.settings.tickSeconds}s`,
  );
  // A silent holder sends no webhooks. Without this timer, silence would never be noticed,
  // which is the exact problem ClaimBot solves.
  setInterval(() => void scheduledTick(), every).unref();
}

/** At start-up in production: print every settings problem, and stop the process if any is
 *  fatal. A server that starts but cannot sign anyone in is worse than one that refuses. */
export function checkProductionSettings(): void {
  const problems = productionProblems(settings());
  for (const p of problems) console[p.fatal ? "error" : "warn"](`${p.fatal ? "✖" : "!"} ${p.setting} ${p.problem}`);
  if (problems.some((p) => p.fatal)) {
    console.error("ClaimBot will not start in production until the settings above are fixed (see .env.example).");
    process.exit(1);
  }
}
