// The tables. Created on first use if they do not exist yet.
//
//   contributors        a GitHub user and their trust score
//   issues              one GitHub issue that ClaimBot manages
//   bids                a `/claim 3 days` offer, one per person per round
//   assignments         someone holding an issue; ends with exactly one outcome
//   events              the issue's timeline (bot said / person said / state changed)
//   trust_events        one line of a contributor's trust history
//   webhook_deliveries  GitHub deliveries already handled (GitHub retries slow ones)
//   accounts            people who signed in; an admin's encrypted GitHub token (production)
//   repositories        repositories an admin turned ClaimBot on for (webhook created by us)
//   locks               leases, so one server process runs the background routine
//   schema_migrations   which schema steps this database has run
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

import { isDuplicateKeyError, type Sql } from "./db.ts";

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
export const ALL_TABLES_CHILD_FIRST = ["events", "bids", "assignments", "trust_events", "webhook_deliveries", "issues", "contributors"];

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
];

/** Bring the database up to the latest schema. Safe to call on every start. */
export async function migrate(sql: Sql): Promise<number[]> {
  // The only two differences between the dialects that matter here.
  const pk = sql.dialect === "mysql" ? "INT AUTO_INCREMENT PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
  const options = sql.dialect === "mysql" ? " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci" : "";
  const create = async (ddl: string) => {
    await sql.run(ddl.replace("{pk}", pk) + options);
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
