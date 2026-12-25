// The shapes the dashboard reads. The server builds them (src/server/views.ts) and both
// server pages and client components import them from here. Pure types, no code, so this
// file is safe to import anywhere, including from the server code that the tests run.

export type Status =
  | "bidding"
  | "assigned"
  | "in_progress"
  | "blocked"
  | "stalled"
  | "in_review"
  | "done"
  | "needs_maintainer"
  | "cancelled";

export type IssueCard = {
  id: number;
  repo: string;
  number: number;
  title: string;
  url: string;
  status: Status;
  round: number;
  offers: number;
  bidding_closes_at: string | null;
  holder: string | null;
  due_at: string | null;
  hours_left: number | null;
  waiting_for_reply: boolean;
  last_verdict: string | null;
  created_at: string;
  updated_at: string;
};

export type Bid = {
  id: number;
  round: number;
  login: string;
  promised_hours: number;
  pitch: string;
  placed_at: string;
  trust: number | null;
  speed: number | null;
  load: number | null;
  total: number | null;
  eligible: boolean | null;
  note: string;
  won: boolean;
};

export type Assignment = {
  id: number;
  round: number;
  login: string;
  promised_hours: number;
  adopted: boolean;
  assigned_at: string;
  due_at: string;
  hours_left: number;
  extensions: number;
  checkins: number;
  next_checkin_at: string | null;
  waiting_since: string | null;
  last_reply_at: string | null;
  last_verdict: string | null;
  pr_number: number | null;
  handed_in_at: string | null;
  ended_at: string | null;
  outcome: string | null;
};

export type TimelineEvent = {
  id: number;
  at: string;
  kind: "bot" | "user" | "state";
  actor: string;
  body: string;
  tag: string;
};

export type IssueDetail = IssueCard & {
  body: string;
  holder_assignment: Assignment | null;
  assignments: Assignment[];
  bids: Bid[];
  events: TimelineEvent[];
};

export type Contributor = {
  login: string;
  trust: number;
  on_time: number;
  late: number;
  withdrew: number;
  abandoned: number;
  active: number;
  first_seen: string;
};

export type ContributorDetail = Contributor & {
  history: { at: string; issue_id: number | null; outcome: string; before: number; after: number }[];
  assignments: {
    issue_id: number;
    repo: string;
    number: number;
    title: string;
    status: Status;
    assignment: Assignment;
  }[];
};

export type Health = {
  agent: "ok" | "late"; // has the agent's routine finished lately?
  status: string;
  mode: "simulate" | "live";
  ai_enabled: boolean;
  ai_model: string | null;
  database: "postgres" | "mysql" | "sqlite";
  now: string;
};

export type Rules = {
  trigger_label: string;
  status_label_prefix: string;
  claimers: "anyone" | "collaborators";
  bidding_window_hours: number;
  max_claim_days: number;
  adopt_deadline_days: number;
  checkin_every_hours: number;
  reply_grace_hours: number;
  max_extensions: number;
  max_active_issues: number;
  max_failures: number;
  trust_alpha: number;
  weight_trust: number;
  weight_speed: number;
  weight_load: number;
  speed_reference_hours: number;
};

export type GitHubCall = {
  action: string;
  repo: string;
  number: number;
  body?: string;
  login?: string;
  label?: string;
};

export type SimState = {
  now: string;
  offset_hours: number;
  repo: string;
  people: string[];
  github_log: GitHubCall[];
};

/** "Your work": one person's record, open offers and where they could bid next. */
export type MyWork = {
  login: string;
  record: ContributorDetail | null; // null until their first offer
  offers: { issue: IssueCard; bid: Bid }[]; // offers in rounds that are still open
  open_to_bid: IssueCard[]; // bidding issues they have not bid on yet
};

/** The admin page's view of the environment. Never contains a secret. */
export type AdminInfo = {
  /** Webhooks and GitHub calls not finished yet, given up on, and the latest reasons. */
  delivery: { pending: number; failed: number; problems: string[] };
  env: "development" | "production";
  mode: "simulate" | "live";
  app_url: string;
  webhook_url: string;
  webhook_secret_set: boolean;
  oauth_ready: boolean; // client id + secret + session secret present
  admins: string[];
  connection: { login: string; scopes: string; connected_at: string } | null;
  token_from_env: boolean; // GITHUB_TOKEN is set and wins over the connection
  repositories: { full_name: string; enabled_by: string; enabled_at: string }[];
  accounts: { login: string; name: string | null; avatar_url: string | null; last_login: string; admin: boolean }[];
};

// --- Contributor features ---------------------------------------------------------------------
export type BidPreview = {
  issue_id: number;
  hours: number;
  trust: number;
  speed: number;
  load: number;
  total: number;
  eligible: boolean;
  note: string;
  weights: { trust: number; speed: number; load: number };
  /** The same offer with other promises, so you can see what a shorter one buys. */
  alternatives: { hours: number; total: number }[];
  max_hours: number;
  already_bid: boolean;
  can_bid: boolean; // the round is open and you have not bid yet
};

export type Notification = {
  id: number;
  kind: string;
  title: string;
  body: string;
  issue_id: number | null;
  created_at: string;
  read: boolean;
};

export type Away = { id: number; from: string; until: string; note: string; active: boolean };

export type Recommendation = { issue: IssueCard; score: number; reasons: string[]; watching: boolean };

export type Coaching = {
  trust: number;
  next_milestone: number | null;
  on_time_to_milestone: number | null;
  /** What your trust would become after each kind of ending. */
  next_outcome: { outcome: string; after: number }[];
  tips: string[];
  badges: { id: string; label: string; detail: string; tone: string }[];
  streak: number;
};

export type CalendarKind =
  | "deadline"
  | "checkin"
  | "asked"
  | "stall"
  | "release"
  | "bidding_closes"
  | "watch_closes"
  | "bid_placed"
  | "won"
  | "finished"
  | "released"
  | "away";

export type CalendarEvent = {
  id: string;
  kind: CalendarKind;
  start: string;
  end: string | null; // away periods span days
  title: string;
  detail: string;
  issue: { id: number; number: number; title: string; repo: string; status: Status } | null;
  past: boolean;
};

export type Calendar = { now: string; events: CalendarEvent[]; feed_path: string };
