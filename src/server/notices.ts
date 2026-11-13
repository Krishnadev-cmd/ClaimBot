// Notifications and away periods: read before a rule runs, written after it.
//
// Rules call bot.notify(...) as things happen (you won, a check-in is waiting, you were
// released). runtime.run() saves those after the store has flushed, inside the same
// transaction, so a notification never exists for a change that rolled back.

import type { Sql } from "./db.ts";
import type { AwayPeriod, Notice } from "./services/bot.ts";

/** Away periods that have not ended yet (the rules only ever ask about now and later). */
export async function loadAway(sql: Sql, now: number): Promise<AwayPeriod[]> {
  const rows = await sql.all<{ login: string; from_at: number; until_at: number }>(
    "SELECT login, from_at, until_at FROM away_periods WHERE until_at > ?",
    [now],
  );
  return rows.map((r) => ({ login: r.login, from: Number(r.from_at), until: Number(r.until_at) }));
}

/** "Insert, unless this dedupe key is already there". It must not raise an error: in
 *  PostgreSQL any error inside a transaction aborts the whole transaction, so catching a
 *  duplicate key would silently throw away the rest of the rule's work. */
function insertIgnoring(dialect: Sql["dialect"]): string {
  const cols = "notifications (login, kind, issue_id, title, body, dedupe_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)";
  if (dialect === "postgres") return `INSERT INTO ${cols} ON CONFLICT DO NOTHING`;
  if (dialect === "mysql") return `INSERT IGNORE INTO ${cols}`;
  return `INSERT OR IGNORE INTO ${cols}`;
}

export async function saveNotices(sql: Sql, notices: Notice[], now: number): Promise<void> {
  for (const n of notices) {
    await sql.run(insertIgnoring(sql.dialect), [
      n.login,
      n.kind,
      n.issue?.id || null,
      n.title.slice(0, 300),
      n.body.slice(0, 1000),
      n.key,
      now,
    ]);
  }
}
