// The store: load rows as plain objects, let the rules change them, save the changes.
//
// The rules of the board (services/) are written as if everything were in memory:
//
//     a.waitingSince = null;
//     issue.bids.push(newBid);
//
// The store remembers what each row looked like when it was loaded. `flush()` then writes
// only what changed: INSERT for new rows (id 0), UPDATE for changed ones. One store lives
// for exactly one transaction (see runtime.ts `run()`), so a failure rolls everything back.
//
// Rule of thumb: every method that asks the database a question flushes first, so the
// answer includes the changes made earlier in the same transaction.

import type { Sql } from "./db.ts";
import {
  ASSIGNMENTS,
  BIDS,
  CONTRIBUTORS,
  EVENTS,
  ISSUES,
  TRUST_EVENTS,
  fromRow,
  toRow,
  type Assignment,
  type Bid,
  type Contributor,
  type Issue,
  type Table,
  type TrustEvent,
} from "./models.ts";

export class Store {
  private issues: Issue[] = []; // every issue loaded or created in this transaction
  private people = new Map<string, Contributor>(); // by lower-case login
  private newPeople = new Set<Contributor>();
  private trustEvents: { event: TrustEvent; issue: Issue | null }[] = [];
  private deletedBids: number[] = [];
  // What each saved row looked like last time we read or wrote it.
  private snapshots = new WeakMap<object, string>();

  readonly sql: Sql;

  constructor(sql: Sql) {
    this.sql = sql;
  }

  // --- Issues ----------------------------------------------------------------------
  async findIssue(repo: string, number: number): Promise<Issue | null> {
    const known = this.issues.find((i) => i.repo === repo && i.number === number);
    if (known) return known;
    const rows = await this.sql.all("SELECT * FROM issues WHERE repo = ? AND number = ?", [repo, number]);
    return rows[0] ? this.loadIssue(rows[0]) : null;
  }

  async getIssue(id: number): Promise<Issue | null> {
    const known = this.issues.find((i) => i.id === id);
    if (known) return known;
    const rows = await this.sql.all("SELECT * FROM issues WHERE id = ?", [id]);
    return rows[0] ? this.loadIssue(rows[0]) : null;
  }

  async issuesWithStatus(statuses: readonly string[]): Promise<Issue[]> {
    await this.flush();
    const marks = statuses.map(() => "?").join(", ");
    const rows = await this.sql.all(`SELECT * FROM issues WHERE status IN (${marks}) ORDER BY id`, [...statuses]);
    return Promise.all(rows.map((row) => this.issues.find((i) => i.id === row.id) ?? this.loadIssue(row)));
  }

  /** A brand-new issue. It gets its id on the next flush. */
  addIssue(fields: Pick<Issue, "repo" | "number" | "title" | "body" | "url">, now: number): Issue {
    const issue: Issue = {
      id: 0,
      ...fields,
      status: "",
      round: 1,
      firstRound: 1,
      createdAt: now,
      updatedAt: now,
      biddingClosesAt: null,
      bids: [],
      assignments: [],
      events: [],
    };
    this.issues.push(issue);
    return issue;
  }

  /** The issue whose open assignment has this pull request. */
  async findByPr(repo: string, prNumber: number): Promise<[Issue, Assignment] | [null, null]> {
    await this.flush();
    const rows = await this.sql.all<{ issue_id: number }>(
      `SELECT a.issue_id FROM assignments a JOIN issues i ON i.id = a.issue_id
       WHERE i.repo = ? AND a.pr_number = ? AND a.ended_at IS NULL`,
      [repo, prNumber],
    );
    if (!rows[0]) return [null, null];
    const issue = (await this.getIssue(Number(rows[0].issue_id)))!;
    const a = issue.assignments.find((x) => x.prNumber === prNumber && x.endedAt === null)!;
    return [issue, a];
  }

  deleteBid(issue: Issue, bid: Bid): void {
    issue.bids = issue.bids.filter((b) => b !== bid);
    if (bid.id) this.deletedBids.push(bid.id);
  }

  private async loadIssue(row: Record<string, unknown>): Promise<Issue> {
    const issue = fromRow(ISSUES, row);
    const id = issue.id;
    issue.bids = (await this.sql.all("SELECT * FROM bids WHERE issue_id = ? ORDER BY id", [id])).map((r) =>
      this.remember(fromRow(BIDS, r)),
    );
    issue.assignments = (await this.sql.all("SELECT * FROM assignments WHERE issue_id = ? ORDER BY id", [id])).map((r) =>
      this.remember(fromRow(ASSIGNMENTS, r)),
    );
    issue.events = (await this.sql.all("SELECT * FROM events WHERE issue_id = ? ORDER BY id", [id])).map((r) =>
      this.remember(fromRow(EVENTS, r)),
    );
    this.remember(issue);
    this.issues.push(issue);
    return issue;
  }

  // --- Contributors -------------------------------------------------------------------
  /** Find, or create with the given trust. Logins are case-insensitive on GitHub. */
  async contributor(login: string, startTrust: number, now: number): Promise<Contributor> {
    const key = login.toLowerCase();
    const known = this.people.get(key);
    if (known) return known;
    const rows = await this.sql.all("SELECT * FROM contributors WHERE LOWER(login) = ?", [key]);
    let c: Contributor;
    if (rows[0]) {
      c = this.remember(fromRow(CONTRIBUTORS, rows[0]));
    } else {
      c = { login, trust: startTrust, onTime: 0, late: 0, withdrew: 0, abandoned: 0, firstSeen: now };
      this.newPeople.add(c);
    }
    this.people.set(key, c);
    return c;
  }

  /** How many issues this person holds right now, across all repositories. */
  async activeCount(login: string): Promise<number> {
    await this.flush();
    const rows = await this.sql.all<{ n: number }>("SELECT COUNT(*) AS n FROM assignments WHERE LOWER(login) = ? AND ended_at IS NULL", [
      login.toLowerCase(),
    ]);
    return Number(rows[0]?.n ?? 0);
  }

  addTrustEvent(event: Omit<TrustEvent, "id" | "issueId">, issue: Issue | null): void {
    this.trustEvents.push({ event: { id: 0, issueId: null, ...event }, issue });
  }

  // --- Saving ----------------------------------------------------------------------------
  /** Write every new or changed row. Safe to call any number of times. */
  async flush(): Promise<void> {
    for (const c of this.people.values()) {
      if (this.newPeople.has(c)) {
        await this.insert(CONTRIBUTORS, c);
        this.newPeople.delete(c);
      } else {
        await this.saveIfChanged(CONTRIBUTORS, c);
      }
    }

    if (this.deletedBids.length) {
      const ids = this.deletedBids.splice(0);
      await this.sql.run(`DELETE FROM bids WHERE id IN (${ids.map(() => "?").join(", ")})`, ids);
    }

    for (const issue of this.issues) {
      await this.saveIfChanged(ISSUES, issue); // inserts it first if it is new
      // Children need the issue's id, which a new issue only has now.
      for (const b of issue.bids) await this.saveIfChanged(BIDS, Object.assign(b, { issueId: issue.id }));
      for (const a of issue.assignments) await this.saveIfChanged(ASSIGNMENTS, Object.assign(a, { issueId: issue.id }));
      for (const e of issue.events) await this.saveIfChanged(EVENTS, Object.assign(e, { issueId: issue.id }));
    }

    for (const { event, issue } of this.trustEvents.splice(0)) {
      await this.insert(TRUST_EVENTS, { ...event, issueId: issue ? issue.id : event.issueId });
    }
  }

  private async saveIfChanged<T extends object>(table: Table<T>, obj: T): Promise<void> {
    if (table.autoId && !(obj as Record<string, unknown>)[table.key]) {
      await this.insert(table, obj);
      return;
    }
    if (this.snapshots.get(obj) === this.snapshot(table, obj)) return; // nothing changed
    const row = toRow(table, obj);
    const keyColumn = table.columns[table.key]!;
    const sets = Object.keys(row).filter((col) => col !== keyColumn);
    await this.sql.run(`UPDATE ${table.name} SET ${sets.map((col) => `${col} = ?`).join(", ")} WHERE ${keyColumn} = ?`, [
      ...sets.map((col) => row[col]),
      row[keyColumn],
    ]);
    this.remember(obj, table);
  }

  private async insert<T extends object>(table: Table<T>, obj: T): Promise<void> {
    const row = toRow(table, obj);
    if (table.autoId) delete row[table.columns[table.key]!]; // let the database number it
    const cols = Object.keys(row);
    const { insertId } = await this.sql.run(
      `INSERT INTO ${table.name} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
      cols.map((col) => row[col]),
    );
    if (table.autoId) (obj as Record<string, unknown>)[table.key] = insertId;
    this.remember(obj, table);
  }

  private snapshot<T>(table: Table<T>, obj: T): string {
    return JSON.stringify(toRow(table, obj));
  }

  /** Note how a row looks now, so the next flush can tell whether it changed. */
  private remember<T extends object>(obj: T, table?: Table<T>): T {
    const t = table ?? tableFor(obj);
    if (t) this.snapshots.set(obj, this.snapshot(t, obj as never));
    return obj;
  }
}

/** Which table a freshly loaded object belongs to (only used right after loading). */
function tableFor(obj: object): Table<never> | null {
  if ("bids" in obj) return ISSUES as Table<never>;
  if ("placedAt" in obj) return BIDS as Table<never>;
  if ("assignedAt" in obj) return ASSIGNMENTS as Table<never>;
  if ("kind" in obj) return EVENTS as Table<never>;
  if ("firstSeen" in obj) return CONTRIBUTORS as Table<never>;
  return null;
}
