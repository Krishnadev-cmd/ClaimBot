// The rows, as plain TypeScript objects, and how each maps to its table.
//
// In code we use camelCase and real booleans; in the database the columns are snake_case
// and booleans are 0/1. Each `Table` below says which property is which column, and the
// two helpers `fromRow` / `toRow` do the conversion for every table the same way.

export type Contributor = {
  login: string;
  trust: number;
  onTime: number;
  late: number;
  withdrew: number;
  abandoned: number;
  firstSeen: number;
};

export type Bid = {
  id: number; // 0 until saved
  issueId: number;
  round: number;
  login: string;
  promisedHours: number;
  pitch: string;
  placedAt: number;
  // Filled in when the round closes and then kept, so the dashboard can always show *why*.
  trust: number | null;
  speed: number | null;
  load: number | null;
  total: number | null;
  eligible: boolean | null;
  note: string;
  won: boolean;
};

/** One person holding one issue. The agent's bookkeeping lives here:
 *  nextCheckinAt  when to ask "how is it going?" next
 *  waitingSince   set while a question is unanswered; the clock that leads to
 *                 STALLED and then to release */
export type Assignment = {
  id: number;
  issueId: number;
  round: number;
  login: string;
  promisedHours: number;
  adopted: boolean; // assigned on GitHub before ClaimBot arrived
  assignedAt: number;
  dueAt: number;
  extensions: number;
  nextCheckinAt: number | null;
  waitingSince: number | null;
  lastReplyAt: number | null;
  lastVerdict: string | null;
  checkins: number;
  prNumber: number | null;
  handedInAt: number | null;
  endedAt: number | null;
  outcome: string | null;
};

export type Event = {
  id: number;
  issueId: number;
  at: number;
  kind: "bot" | "user" | "state";
  actor: string;
  body: string;
  tag: string; // e.g. "AI: needs time" on a holder's reply
};

export type TrustEvent = {
  id: number;
  login: string;
  issueId: number | null;
  outcome: string;
  before: number;
  after: number;
  at: number;
};

/** `round` goes up each time the issue goes back on the board. Bids belong to a round:
 *  that is what makes an offer "sealed" (one per person per round). */
export type Issue = {
  id: number;
  repo: string; // "owner/name"
  number: number;
  title: string;
  body: string;
  url: string;
  status: string; // "" only for a brand-new issue, before its first status
  round: number;
  firstRound: number; // re-labelling a finished issue is a fresh start
  createdAt: number;
  updatedAt: number;
  biddingClosesAt: number | null;
  // Loaded with the issue, oldest first.
  bids: Bid[];
  assignments: Assignment[];
  events: Event[];
};

// --- Table maps ------------------------------------------------------------------------
export type Table<T> = {
  name: string;
  key: keyof T & string; // primary key property
  autoId: boolean; // the database numbers new rows
  columns: Partial<Record<keyof T & string, string>>; // property -> column
  booleans?: (keyof T & string)[];
};

export const CONTRIBUTORS: Table<Contributor> = {
  name: "contributors",
  key: "login",
  autoId: false,
  columns: {
    login: "login",
    trust: "trust",
    onTime: "on_time",
    late: "late",
    withdrew: "withdrew",
    abandoned: "abandoned",
    firstSeen: "first_seen",
  },
};

export const ISSUES: Table<Issue> = {
  name: "issues",
  key: "id",
  autoId: true,
  columns: {
    id: "id",
    repo: "repo",
    number: "number",
    title: "title",
    body: "body",
    url: "url",
    status: "status",
    round: "round",
    firstRound: "first_round",
    createdAt: "created_at",
    updatedAt: "updated_at",
    biddingClosesAt: "bidding_closes_at",
  },
};

export const BIDS: Table<Bid> = {
  name: "bids",
  key: "id",
  autoId: true,
  columns: {
    id: "id",
    issueId: "issue_id",
    round: "round",
    login: "login",
    promisedHours: "promised_hours",
    pitch: "pitch",
    placedAt: "placed_at",
    trust: "trust",
    speed: "speed",
    load: "load_score",
    total: "total",
    eligible: "eligible",
    note: "note",
    won: "won",
  },
  booleans: ["eligible", "won"],
};

export const ASSIGNMENTS: Table<Assignment> = {
  name: "assignments",
  key: "id",
  autoId: true,
  columns: {
    id: "id",
    issueId: "issue_id",
    round: "round",
    login: "login",
    promisedHours: "promised_hours",
    adopted: "adopted",
    assignedAt: "assigned_at",
    dueAt: "due_at",
    extensions: "extensions",
    nextCheckinAt: "next_checkin_at",
    waitingSince: "waiting_since",
    lastReplyAt: "last_reply_at",
    lastVerdict: "last_verdict",
    checkins: "checkins",
    prNumber: "pr_number",
    handedInAt: "handed_in_at",
    endedAt: "ended_at",
    outcome: "outcome",
  },
  booleans: ["adopted"],
};

export const EVENTS: Table<Event> = {
  name: "events",
  key: "id",
  autoId: true,
  columns: { id: "id", issueId: "issue_id", at: "at", kind: "kind", actor: "actor", body: "body", tag: "tag" },
};

export const TRUST_EVENTS: Table<TrustEvent> = {
  name: "trust_events",
  key: "id",
  autoId: true,
  columns: {
    id: "id",
    login: "login",
    issueId: "issue_id",
    outcome: "outcome",
    before: "trust_before",
    after: "trust_after",
    at: "at",
  },
};

/** Database row -> object. Numbers come back as numbers; 0/1 become booleans. */
export function fromRow<T>(table: Table<T>, row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [prop, column] of Object.entries(table.columns) as [string, string][]) {
    let value = row[column];
    if (typeof value === "bigint") value = Number(value);
    if (table.booleans?.includes(prop as keyof T & string) && value !== null && value !== undefined) {
      value = Boolean(Number(value));
    }
    out[prop] = value ?? null;
  }
  return out as T;
}

/** Object -> { column: value } for every column (booleans become 0/1). */
export function toRow<T>(table: Table<T>, obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [prop, column] of Object.entries(table.columns) as [string, string][]) {
    const value = (obj as Record<string, unknown>)[prop];
    out[column] = typeof value === "boolean" ? Number(value) : (value ?? null);
  }
  return out;
}
