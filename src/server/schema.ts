// The tables. Created on first use if they do not exist yet.
//
//   contributors        a GitHub user and their trust score
//   issues              one GitHub issue that ClaimBot manages
//   bids                a `/claim 3 days` offer, one per person per round
//   assignments         someone holding an issue; ends with exactly one outcome
//   events              the issue's timeline (bot said / person said / state changed)
//   trust_events        one line of a contributor's trust history
//   webhook_deliveries  GitHub's events: saved first, then handled, retried if that fails
//   github_outbox       calls to GitHub waiting to be sent (see github/outbox.ts)
//   accounts            people who signed in; an admin's encrypted GitHub token (production)
//   repositories        repositories an admin turned ClaimBot on for (webhook created by us)
//   locks               leases, so one server process runs the background routine
//   schema_migrations   which schema steps this database has run
//   notifications       the bell: you won, a check-in is waiting, a deadline is near ...
//   watches             issues someone wants to hear about when they open for bids
//   away_periods        "I am away 12 to 19 Nov": no wins, no check-ins, no penalty
//
// Notes:
// - Times are BIGINT milliseconds (UTC), see db.ts.
// - Scores use DOUBLE: MySQL's FLOAT is single precision, so 0.86 would read back as 0.8600000143.
// - Columns avoid MySQL reserved words: `load_score` (not load), `trust_before`/`trust_after`.
// - FOREIGN KEYs also give MySQL an index on each issue_id, which every page lookup uses.
//
// Migrations: the schema is a numbered list of steps (MIGRATIONS below). Each database
// remembers which steps it has run in `schema_migrations`, so a step runs exactly once, in
// order, on every database. To change the schema, ADD a new step with the next number;
// never edit a step that has shipped.

import { isDuplicateKeyError, type Database, type Sql } from "./db.ts";

const TABLES = [
  `CREATE TABLE IF NOT EXISTS contributors (
     login        VARCHAR(100) NOT NULL PRIMARY KEY,
     trust        DOUBLE NOT NULL,
     on_time      INT NOT NULL DEFAULT 0,
     late         INT NOT NULL DEFAULT 0,
     withdrew     INT NOT NULL DEFAULT 0,
     abandoned    INT NOT NULL DEFAULT 0,
     first_seen   BIGINT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS issues (
     id                 {pk},
     repo               VARCHAR(200) NOT NULL,
     number             INT NOT NULL,
     title              VARCHAR(500) NOT NULL DEFAULT '',
     body               TEXT NOT NULL,
     url                VARCHAR(500) NOT NULL DEFAULT '',
     status             VARCHAR(30) NOT NULL,
     round              INT NOT NULL DEFAULT 1,
     first_round        INT NOT NULL DEFAULT 1,
     created_at         BIGINT NOT NULL,
     updated_at         BIGINT NOT NULL,
     bidding_closes_at  BIGINT NULL,
     UNIQUE (repo, number)
   )`,
  `CREATE TABLE IF NOT EXISTS bids (
     id              {pk},
     issue_id        INT NOT NULL,
     round           INT NOT NULL,
     login           VARCHAR(100) NOT NULL,
     promised_hours  DOUBLE NOT NULL,
     pitch           VARCHAR(300) NOT NULL DEFAULT '',
     placed_at       BIGINT NOT NULL,
     trust           DOUBLE NULL,
     speed           DOUBLE NULL,
     load_score      DOUBLE NULL,
     total           DOUBLE NULL,
     eligible        TINYINT NULL,
     note            VARCHAR(200) NOT NULL DEFAULT '',
     won             TINYINT NOT NULL DEFAULT 0,
     FOREIGN KEY (issue_id) REFERENCES issues (id)
   )`,
  `CREATE TABLE IF NOT EXISTS assignments (
     id               {pk},
     issue_id         INT NOT NULL,
     round            INT NOT NULL,
     login            VARCHAR(100) NOT NULL,
     promised_hours   DOUBLE NOT NULL,
     adopted          TINYINT NOT NULL DEFAULT 0,
     assigned_at      BIGINT NOT NULL,
     due_at           BIGINT NOT NULL,
     extensions       INT NOT NULL DEFAULT 0,
     next_checkin_at  BIGINT NULL,
     waiting_since    BIGINT NULL,
     last_reply_at    BIGINT NULL,
     last_verdict     VARCHAR(20) NULL,
     checkins         INT NOT NULL DEFAULT 0,
     pr_number        INT NULL,
     handed_in_at     BIGINT NULL,
     ended_at         BIGINT NULL,
     outcome          VARCHAR(20) NULL,
     FOREIGN KEY (issue_id) REFERENCES issues (id)
   )`,
  `CREATE TABLE IF NOT EXISTS events (
     id        {pk},
     issue_id  INT NOT NULL,
     at        BIGINT NOT NULL,
     kind      VARCHAR(10) NOT NULL,
     actor     VARCHAR(100) NOT NULL,
     body      TEXT NOT NULL,
     tag       VARCHAR(60) NOT NULL DEFAULT '',
     FOREIGN KEY (issue_id) REFERENCES issues (id)
   )`,
  `CREATE TABLE IF NOT EXISTS trust_events (
     id            {pk},
     login         VARCHAR(100) NOT NULL,
     issue_id      INT NULL,
     outcome       VARCHAR(20) NOT NULL,
     trust_before  DOUBLE NOT NULL,
     trust_after   DOUBLE NOT NULL,
     at            BIGINT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS accounts (
     login         VARCHAR(100) NOT NULL PRIMARY KEY,
     name          VARCHAR(200) NULL,
     avatar_url    VARCHAR(500) NULL,
     repo_token    TEXT NULL,
     repo_scopes   VARCHAR(300) NULL,
     connected_at  BIGINT NULL,
     last_login    BIGINT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS repositories (
     full_name    VARCHAR(200) NOT NULL PRIMARY KEY,
     hook_id      BIGINT NULL,
     enabled_by   VARCHAR(100) NOT NULL,
     enabled_at   BIGINT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS webhook_deliveries (
     id           VARCHAR(100) NOT NULL PRIMARY KEY,
     event        VARCHAR(50) NOT NULL,
     received_at  BIGINT NOT NULL
   )`,
];

/** The board's tables, child tables first, so deleting everything never breaks a foreign key.
 *  accounts and repositories are not here: resetting the simulator must not sign anyone out. */
export const ALL_TABLES_CHILD_FIRST = [
  "github_outbox",
  "notifications",
  "watches",
  "away_periods",
  "events",
  "bids",
  "assignments",
  "trust_events",
  "webhook_deliveries",
  "issues",
  "contributors",
];

type Migration = { version: number; name: string; up: (sql: Sql, create: (ddl: string) => Promise<void>) => Promise<void> };

/** Every schema change, in order. Append only. */
export const MIGRATIONS: Migration[] = [
  {
    // The original tables. IF NOT EXISTS, so databases created before migrations existed
    // simply record this step as done.
    version: 1,
    name: "initial tables",
    up: async (_sql, create) => {
      for (const table of TABLES) await create(table);
    },
  },
  {
    // A lease row per background job, so only one server process runs the agent's routine
    // even if two instances are started by mistake (see runtime.ts).
    version: 2,
    name: "locks",
    up: async (_sql, create) => {
      await create(`CREATE TABLE IF NOT EXISTS locks (
        name        VARCHAR(50) NOT NULL PRIMARY KEY,
        owner       VARCHAR(64) NOT NULL,
        expires_at  BIGINT NOT NULL
      )`);
    },
  },
  {
    // Contributor features: notifications (the bell), watched issues, and away periods.
    version: 3,
    name: "notifications, watches, away",
    up: async (_sql, create) => {
      await create(`CREATE TABLE IF NOT EXISTS notifications (
        id          {pk},
        login       VARCHAR(100) NOT NULL,
        kind        VARCHAR(40) NOT NULL,
        issue_id    INT NULL,
        title       VARCHAR(300) NOT NULL,
        body        VARCHAR(1000) NOT NULL DEFAULT '',
        dedupe_key  VARCHAR(150) NULL UNIQUE,
        created_at  BIGINT NOT NULL,
        read_at     BIGINT NULL
      )`);
      await create(`CREATE TABLE IF NOT EXISTS watches (
        login       VARCHAR(100) NOT NULL,
        issue_id    INT NOT NULL,
        created_at  BIGINT NOT NULL,
        PRIMARY KEY (login, issue_id)
      )`);
      await create(`CREATE TABLE IF NOT EXISTS away_periods (
        id          {pk},
        login       VARCHAR(100) NOT NULL,
        from_at     BIGINT NOT NULL,
        until_at    BIGINT NOT NULL,
        note        VARCHAR(200) NOT NULL DEFAULT '',
        created_at  BIGINT NOT NULL
      )`);
    },
  },
  {
    // Nothing gets lost between GitHub and the board: saved webhooks and queued calls.
    version: 4,
    name: "webhook inbox, github outbox",
    up: async (sql, create) => {
      for (const column of [
        "state VARCHAR(10) NOT NULL DEFAULT 'done'",
        "payload TEXT NULL",
        "attempts INT NOT NULL DEFAULT 0",
        "next_attempt_at BIGINT NULL",
        "last_error VARCHAR(500) NULL",
      ]) {
        await sql.run(`ALTER TABLE webhook_deliveries ADD COLUMN ${column}`);
      }
      await create(`CREATE TABLE github_outbox (
        id               {pk},
        action           VARCHAR(20) NOT NULL,
        repo             VARCHAR(200) NOT NULL,
        number           INT NOT NULL,
        content          TEXT NOT NULL,
        state            VARCHAR(10) NOT NULL DEFAULT 'pending',
        attempts         INT NOT NULL DEFAULT 0,
        next_attempt_at  BIGINT NOT NULL,
        last_error       VARCHAR(500) NULL,
        created_at       BIGINT NOT NULL
      )`);
      await sql.run("CREATE INDEX webhook_deliveries_due ON webhook_deliveries (state, next_attempt_at)");
      await sql.run("CREATE INDEX github_outbox_due ON github_outbox (state, repo, number, id)");
    },
  },
  {
    // The board's two promises, kept by the database itself: one offer per person per round,
    // one holder per issue. Plus an index for each way pages and the routine look rows up
    // (PostgreSQL does not index foreign keys by itself).
    version: 5,
    name: "unique offers and holders, indexes",
    up: async (sql) => {
      // Repair duplicates an earlier version may have let in, or the indexes cannot be built.
      const seen = new Set<string>();
      for (const b of await sql.all<{ id: number; issue_id: number; round: number; login: string }>(
        "SELECT id, issue_id, round, login FROM bids ORDER BY won DESC, id",
      )) {
        const key = `${b.issue_id}:${b.round}:${b.login.toLowerCase()}`;
        if (seen.has(key)) await sql.run("DELETE FROM bids WHERE id = ?", [b.id]);
        seen.add(key);
      }
      const held = new Set<number>();
      for (const a of await sql.all<{ id: number; issue_id: number }>("SELECT id, issue_id FROM assignments WHERE ended_at IS NULL ORDER BY id")) {
        if (held.has(a.issue_id)) await sql.run("UPDATE assignments SET ended_at = ?, outcome = 'cancelled' WHERE id = ?", [Date.now(), a.id]);
        held.add(a.issue_id);
      }
      if (sql.dialect === "mysql") return; // no partial indexes there, and it is never production
      for (const index of [
        "UNIQUE INDEX bids_one_per_round ON bids (issue_id, round, LOWER(login))",
        "UNIQUE INDEX assignments_one_holder ON assignments (issue_id) WHERE ended_at IS NULL",
        "INDEX assignments_by_issue ON assignments (issue_id)",
        "INDEX assignments_by_login ON assignments (LOWER(login))",
        "INDEX bids_by_login ON bids (LOWER(login))",
        "INDEX events_by_issue ON events (issue_id)",
        "INDEX trust_events_by_login ON trust_events (LOWER(login))",
        "INDEX notifications_by_login ON notifications (LOWER(login), created_at)",
        "INDEX issues_by_status ON issues (status, bidding_closes_at)",
      ]) {
        await sql.run(`CREATE ${index}`);
      }
    },
  },
];

/** One CREATE TABLE, written once, adjusted for each database:
 *    id column   MySQL AUTO_INCREMENT, SQLite AUTOINCREMENT, Postgres an identity column
 *    DOUBLE      Postgres spells it DOUBLE PRECISION
 *    TINYINT     Postgres has SMALLINT (we store booleans as 0/1 everywhere)
 *    options     MySQL needs InnoDB and utf8mb4 so every character, emoji included, survives */
export function ddlFor(dialect: Sql["dialect"], ddl: string): string {
  if (dialect === "mysql") {
    return ddl.replace("{pk}", "INT AUTO_INCREMENT PRIMARY KEY") + " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci";
  }
  if (dialect === "postgres") {
    return ddl
      .replace("{pk}", "INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY")
      .replace(/\bDOUBLE\b(?! PRECISION)/g, "DOUBLE PRECISION")
      .replace(/\bTINYINT\b/g, "SMALLINT");
  }
  return ddl.replace("{pk}", "INTEGER PRIMARY KEY AUTOINCREMENT");
}

/** Every table ClaimBot owns, for the Supabase lock-down below. */
export const ALL_TABLES = [
  "schema_migrations",
  "locks",
  "accounts",
  "repositories",
  "notifications",
  "watches",
  "away_periods",
  ...ALL_TABLES_CHILD_FIRST.filter((t) => !["notifications", "watches", "away_periods"].includes(t)),
];

/** Supabase publishes every table in the `public` schema through its REST API to anyone with
 *  the project's anon key. ClaimBot talks to Postgres directly and never uses that API, so:
 *    1. Row Level Security on every table, with no policies: the API's roles see nothing.
 *    2. No privileges at all for the API's roles (anon, authenticated) on our tables.
 *  ClaimBot's own connection owns the tables, and owners are not bound by RLS.
 *  Checked on every start, so tables added by later migrations are covered too. Only what
 *  is still open is changed: ALTER TABLE needs an exclusive lock, and taking that on every
 *  serverless cold start would stall everyone who is reading.
 *  On plain PostgreSQL without those roles, step 2 is skipped. */
export async function lockDownPostgres(sql: Sql): Promise<void> {
  if (sql.dialect !== "postgres") return;
  const marks = ALL_TABLES.map(() => "?").join(", ");
  const open = await sql.all<{ relname: string }>(
    `SELECT relname FROM pg_class WHERE relkind = 'r' AND NOT relrowsecurity AND relnamespace = current_schema()::regnamespace AND relname IN (${marks})`,
    ALL_TABLES,
  );
  for (const { relname } of open) await sql.run(`ALTER TABLE ${relname} ENABLE ROW LEVEL SECURITY`);
  const roles = (await sql.all<{ rolname: string }>("SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')")).map(
    (r) => r.rolname,
  );
  if (!roles.length) return;
  const who = roles.join(", ");
  // An access list that names one of these roles looks like {postgres=arwd/postgres,anon=r/postgres}.
  const granted = "relacl::text ~ '(anon|authenticated)='";
  const tables = await sql.all<{ relname: string }>(
    `SELECT relname FROM pg_class WHERE relkind = 'r' AND ${granted} AND relnamespace = current_schema()::regnamespace AND relname IN (${marks})`,
    ALL_TABLES,
  );
  for (const { relname } of tables) await sql.run(`REVOKE ALL ON TABLE ${relname} FROM ${who}`);
  // The identity columns' sequences too, so nobody can read or advance them through the API.
  // Found through the dependency catalog, so tables without an id column (and therefore no
  // sequence) are simply not listed. Identity columns depend with type 'i', serial with 'a'.
  const seqs = await sql.all<{ seq: string }>(
    `SELECT s.relname AS seq FROM pg_class s
       JOIN pg_depend d ON d.objid = s.oid AND d.deptype IN ('a', 'i')
       JOIN pg_class t ON t.oid = d.refobjid
     WHERE s.relkind = 'S' AND s.${granted} AND t.relname IN (${marks})`,
    ALL_TABLES,
  );
  for (const { seq } of seqs) await sql.run(`REVOKE ALL ON SEQUENCE ${seq} FROM ${who}`);
}

/** Migrations and lock-down, as one step: servers starting together take turns, and a step
 *  that fails half way leaves nothing behind. */
export async function prepareDatabase(db: Database): Promise<number[]> {
  if (db.dialect === "mysql") return migrate(db); // MySQL cannot roll back CREATE TABLE
  return db.transaction(async (sql) => {
    if (sql.dialect === "postgres") await sql.all("SELECT pg_advisory_xact_lock(727001)");
    const applied = await migrate(sql);
    await lockDownPostgres(sql);
    return applied;
  });
}

/** Bring the database up to the latest schema. Safe to call on every start. */
export async function migrate(sql: Sql): Promise<number[]> {
  const create = async (ddl: string) => {
    await sql.run(ddlFor(sql.dialect, ddl));
  };

  await create(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version     INT NOT NULL PRIMARY KEY,
    name        VARCHAR(100) NOT NULL,
    applied_at  BIGINT NOT NULL
  )`);
  const done = new Set((await sql.all<{ version: number }>("SELECT version FROM schema_migrations")).map((r) => Number(r.version)));

  const applied: number[] = [];
  for (const m of MIGRATIONS) {
    if (done.has(m.version)) continue;
    await m.up(sql, create);
    try {
      await sql.run("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)", [m.version, m.name, Date.now()]);
      applied.push(m.version);
    } catch (error) {
      // Another server process finished the same step at the same moment: that is fine.
      if (!isDuplicateKeyError(error)) throw error;
    }
  }
  return applied;
}

// --- Leases --------------------------------------------------------------------------------------
/** Take or renew the lease `name` for `owner` until now + ttl. True if this owner holds it.
 *  A lease held by someone else is only taken over once it has expired. */
export async function acquireLease(sql: Sql, name: string, owner: string, ttlMs: number, now: number): Promise<boolean> {
  try {
    await sql.run("INSERT INTO locks (name, owner, expires_at) VALUES (?, ?, ?)", [name, owner, now + ttlMs]);
    return true;
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
  }
  const { changes } = await sql.run("UPDATE locks SET owner = ?, expires_at = ? WHERE name = ? AND (owner = ? OR expires_at < ?)", [
    owner,
    now + ttlMs,
    name,
    owner,
    now,
  ]);
  return changes > 0;
}
