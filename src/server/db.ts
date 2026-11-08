// Database plumbing: one tiny interface over MySQL or SQLite.
//
//   DATABASE_URL=mysql://USER:PASSWORD@localhost:3306/claimbot   -> MySQL (production)
//   DATABASE_URL=sqlite:claimbot.db  (or empty)                   -> a local SQLite file
//   DATABASE_URL=sqlite::memory:                                  -> in memory (the tests)
//
// The rest of the code only uses `all()`, `run()` and `transaction()`, with `?` placeholders,
// which both databases understand. SQLite comes with Node itself (node:sqlite), so running
// locally or testing needs no database server at all.
//
// Times are stored as BIGINT milliseconds since 1970 (UTC). Both databases treat that as a
// plain number, so there is no timezone conversion anywhere.

export type Row = Record<string, unknown>;
export type Dialect = "mysql" | "sqlite";

/** What the queries and the store need: read rows, write rows. */
export interface Sql {
  dialect: Dialect;
  all<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  run(sql: string, params?: unknown[]): Promise<{ insertId: number; changes: number }>;
}

/** Plus transactions and shutdown, for the connection as a whole. */
export interface Database extends Sql {
  /** Everything inside `fn` commits together, or rolls back together if it throws. */
  transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function openDatabase(url: string): Promise<Database> {
  if (url.startsWith("mysql")) return openMysql(url);
  // "sqlite:claimbot.db" -> "claimbot.db"; empty -> the default local file.
  const path = url.startsWith("sqlite:") ? url.slice("sqlite:".length) : url || "claimbot.db";
  return openSqlite(path);
}

/** True when an INSERT failed because the row already exists (a unique key). */
export function isDuplicateKeyError(error: unknown): boolean {
  const e = error as { code?: string; message?: string };
  return e?.code === "ER_DUP_ENTRY" || /UNIQUE constraint failed/i.test(e?.message ?? "");
}

// --- MySQL -------------------------------------------------------------------------------
async function openMysql(url: string): Promise<Database> {
  // Imported only when needed, so SQLite runs (and the tests) never load the driver.
  const mysql = await import("mysql2/promise");

  // Accept the old Python-style URL too: "mysql+pymysql://..." -> "mysql://...".
  const u = new URL(url.replace(/^mysql\+\w+:/, "mysql:"));
  const pool = mysql.createPool({
    host: u.hostname,
    port: Number(u.port || 3306),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ""),
    charset: "utf8mb4", // every character, including emoji, survives
    connectionLimit: 5,
    enableKeepAlive: true, // MySQL closes idle connections after wait_timeout
  });

  type Q = { query: (sql: string, params?: unknown[]) => Promise<[unknown, unknown]> };
  const wrap = (q: Q): Sql => ({
    dialect: "mysql",
    async all<T>(sql: string, params: unknown[] = []) {
      const [rows] = await q.query(sql, params);
      return rows as T[];
    },
    async run(sql: string, params: unknown[] = []) {
      const [result] = await q.query(sql, params);
      const r = result as { insertId?: number; affectedRows?: number };
      return { insertId: Number(r.insertId ?? 0), changes: Number(r.affectedRows ?? 0) };
    },
  });

  return {
    ...wrap(pool as unknown as Q),
    async transaction(fn) {
      // A transaction must run on ONE connection, so borrow one from the pool.
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const result = await fn(wrap(conn as unknown as Q));
        await conn.commit();
        return result;
      } catch (error) {
        await conn.rollback();
        throw error;
      } finally {
        conn.release();
      }
    },
    close: () => pool.end(),
  };
}

// --- SQLite ------------------------------------------------------------------------------
async function openSqlite(path: string): Promise<Database> {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path === ":memory:" ? ":memory:" : path);
  if (path !== ":memory:") db.exec("PRAGMA journal_mode = WAL"); // readers do not block the writer

  // node:sqlite only accepts numbers, strings, null and buffers: turn booleans into 0/1.
  const clean = (params: unknown[]) => params.map((p) => (typeof p === "boolean" ? Number(p) : p === undefined ? null : p)) as never[];

  const sql: Sql = {
    dialect: "sqlite",
    async all<T>(text: string, params: unknown[] = []) {
      return db.prepare(text).all(...clean(params)) as T[];
    },
    async run(text: string, params: unknown[] = []) {
      const r = db.prepare(text).run(...clean(params));
      return { insertId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
  };

  return {
    ...sql,
    async transaction(fn) {
      // One connection and one writer at a time (runtime.ts makes sure of that).
      db.exec("BEGIN");
      try {
        const result = await fn(sql);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    async close() {
      db.close();
    },
  };
}
