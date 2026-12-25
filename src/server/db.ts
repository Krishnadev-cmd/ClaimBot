// Database plumbing: one tiny interface over PostgreSQL, MySQL or SQLite.
//
//   DATABASE_URL=postgresql://...supabase.com:5432/postgres      -> Supabase (production)
//   DATABASE_URL=mysql://USER:PASSWORD@localhost:3306/claimbot   -> MySQL
//   DATABASE_URL=sqlite:claimbot.db  (or empty)                   -> a local SQLite file (development)
//   DATABASE_URL=sqlite::memory:                                  -> in memory (the tests)
//
// The rest of the code only uses `all()`, `run()` and `transaction()`, with `?` placeholders;
// the PostgreSQL adapter numbers them ($1, $2 ...). SQLite comes with Node itself
// (node:sqlite), so running locally or testing needs no database server at all.
//
// Times are stored as BIGINT milliseconds since 1970 (UTC). Every database treats that as a
// plain number, so there is no timezone conversion anywhere.

export type Row = Record<string, unknown>;
export type Dialect = "postgres" | "mysql" | "sqlite";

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

export type OpenOptions = {
  caCert?: string; // PEM of the server's CA (Supabase), so TLS is verified, not just encrypted
  poolMax?: number;
};

export function dialectOf(url: string): Dialect {
  if (/^postgres(ql)?:/.test(url)) return "postgres";
  if (url.startsWith("mysql")) return "mysql";
  return "sqlite";
}

export async function openDatabase(url: string, options: OpenOptions = {}): Promise<Database> {
  if (dialectOf(url) === "postgres") return openPostgres(url, options);
  if (url.startsWith("mysql")) return openMysql(url);
  // "sqlite:claimbot.db" -> "claimbot.db"; empty -> the default local file.
  const path = url.startsWith("sqlite:") ? url.slice("sqlite:".length) : url || "claimbot.db";
  return openSqlite(path);
}

/** True when an INSERT failed because the row already exists (a unique key). */
export function isDuplicateKeyError(error: unknown): boolean {
  const e = error as { code?: string; message?: string };
  return e?.code === "ER_DUP_ENTRY" || e?.code === "23505" || /UNIQUE constraint failed/i.test(e?.message ?? "");
}

// --- PostgreSQL (Supabase in production) ----------------------------------------------------------
// Supabase gives you a Postgres connection string (Project settings -> Database). Use the
// SESSION pooler (port 5432) or the direct connection: ClaimBot is one long-running server
// with its own small pool. The transaction pooler (6543) also works.
//
//   SSL        always on for a remote host. With DATABASE_CA_CERT (Supabase's CA, from the
//              same settings page) the server's certificate is verified; without it the
//              connection is still encrypted, but not verified (start-up warns about it).
//   timeouts   15s per statement and 30s idle-in-transaction, so one stuck query can never
//              hold the writer queue or a connection forever.
//   types      BIGINT (our millisecond timestamps, COUNT(*)) comes back as a string from pg;
//              we parse it to a number, which is exact up to 2^53.
/** Where and how to connect. sslmode in the URL would override our ssl object (pg merges
 *  the URL last), so it is removed and decided here:
 *    local host          no TLS (development, tests)
 *    remote + CA cert    TLS, certificate verified (Supabase with its CA)
 *    remote, no CA       TLS, encrypted but not verified (start-up warns in production) */
export function postgresConnection(
  url: string,
  caCert?: string,
): { connectionString: string; ssl: false | { ca?: string; rejectUnauthorized: boolean } } {
  const u = new URL(url);
  const local = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(u.hostname);
  u.searchParams.delete("sslmode");
  u.searchParams.delete("sslrootcert");
  const ssl = local ? false : caCert ? { ca: caCert, rejectUnauthorized: true } : { rejectUnauthorized: false };
  return { connectionString: u.toString(), ssl };
}

async function openPostgres(url: string, options: OpenOptions): Promise<Database> {
  const { default: pg } = await import("pg");
  const onVercel = process.env.VERCEL === "1";
  const attachPool = onVercel ? (await import("@vercel/functions")).attachDatabasePool : undefined;
  pg.types.setTypeParser(20, (v: string) => Number(v)); // int8 / BIGINT
  pg.types.setTypeParser(1700, (v: string) => Number(v)); // numeric

  const { connectionString, ssl } = postgresConnection(url, options.caCert);

  const pool = new pg.Pool({
    connectionString,
    ssl,
    max: options.poolMax ?? 5,
    idleTimeoutMillis: onVercel ? 5_000 : 30_000,
    connectionTimeoutMillis: 10_000,
    keepAlive: true,
    application_name: "claimbot",
    statement_timeout: 15_000,
    idle_in_transaction_session_timeout: 30_000,
  });
  pool.on("error", (error) => console.error("postgres pool error:", error.message)); // a dropped idle connection must not crash the server
  // Fluid Compute may suspend the instance before idle timers run. Release idle
  // clients before suspension, rather than retaining stale sockets and pool slots.
  attachPool?.(pool);

  // node-postgres numbers its placeholders ($1, $2 ...); our SQL uses "?". Placeholders
  // inside quoted strings are left alone.
  const numbered = (text: string) => {
    let n = 0;
    let quoted = false;
    let out = "";
    for (const ch of text) {
      if (ch === "'") quoted = !quoted;
      out += ch === "?" && !quoted ? "$" + ++n : ch;
    }
    return out;
  };
  // Booleans go into SMALLINT columns as 0/1, like the other databases. PostgreSQL refuses
  // the NUL character in text, so one typed into a comment or an address is dropped.
  const clean = (params: unknown[]) =>
    params.map((p) => (typeof p === "string" ? p.replaceAll("\0", "") : typeof p === "boolean" ? Number(p) : p === undefined ? null : p));

  type Q = { query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number | null }> };
  const wrap = (q: Q): Sql => ({
    dialect: "postgres",
    async all<T>(text: string, params: unknown[] = []) {
      return (await q.query(numbered(text), clean(params))).rows as T[];
    },
    async run(text: string, params: unknown[] = []) {
      // INSERT ... RETURNING * gives us the new row's id, like insertId elsewhere.
      const insert = /^\s*insert\b/i.test(text) && !/\breturning\b/i.test(text);
      const r = await q.query(numbered(insert ? `${text} RETURNING *` : text), clean(params));
      const first = r.rows[0] as { id?: number } | undefined;
      return { insertId: Number(first?.id ?? 0), changes: Number(r.rowCount ?? 0) };
    },
  });

  return {
    ...wrap(pool as unknown as Q),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn(wrap(client as unknown as Q));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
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
