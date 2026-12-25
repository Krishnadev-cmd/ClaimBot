import { readFileSync } from "node:fs";

// All settings in one place.
//
// Every rule of the board is a setting, so a maintainer can tune it in `.env` without
// touching code. Next.js loads `.env` and `.env.local` into process.env for us; anything
// not set falls back to the defaults written here.

export type AppEnv = "development" | "production";

export type Settings = {
  // The one switch. development = fake GitHub, simulator, test users.
  //                production  = real GitHub, sign in with GitHub (OAuth).
  appEnv: AppEnv;
  appMode: "simulate" | "live"; // follows appEnv unless APP_MODE is set explicitly
  databaseUrl: string; // postgresql://... (Supabase) in production; empty = a local SQLite file
  databaseCaCert: string; // PEM of the database CA (Supabase), so TLS is verified, not only encrypted
  databasePoolMax: number;

  // Sign-in and sessions
  appUrl: string; // public address, for the OAuth callback and the webhook URL
  sessionSecret: string; // signs session cookies and encrypts stored GitHub tokens
  adminLogins: string[]; // GitHub logins (or test users in development) with the admin page
  githubClientId: string; // GitHub OAuth App (production)
  githubClientSecret: string;

  // GitHub (live mode)
  githubToken: string; // optional in production: a connected admin's OAuth token is used instead
  githubWebhookSecret: string;
  botLogin: string;
  adminToken: string;

  // The AI agent: OpenAI GPT-OSS hosted on Groq.
  llmEnabled: boolean;
  groqApiKey: string;
  groqModel: string;

  // Who may bid
  claimers: "anyone" | "collaborators";
  // Everyone who can sign in sees every issue on the board, so private repositories are
  // refused unless the maintainer says that is fine for this deployment.
  allowPrivateRepos: boolean;

  // Rules of the board
  triggerLabel: string;
  statusLabelPrefix: string;
  syncStatusLabels: boolean;
  biddingWindowHours: number;
  maxClaimDays: number;
  adoptDeadlineDays: number; // deadline for someone assigned before ClaimBot arrived
  checkinEveryHours: number;
  replyGraceHours: number;
  maxExtensions: number;
  maxActiveIssues: number;
  maxFailures: number;

  // Scoring
  trustAlpha: number;
  weightTrust: number;
  weightSpeed: number;
  weightLoad: number;
  speedReferenceHours: number;

  tickSeconds: number;
};

function text(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (Number.isNaN(value)) throw new Error(`${name} must be a number, got "${raw}"`);
  return value;
}

function bool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  return ["1", "true", "yes", "on"].includes(raw.trim().toLowerCase());
}

function oneOf<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
  const raw = (process.env[name] ?? fallback) as T;
  if (!allowed.includes(raw)) throw new Error(`${name} must be one of ${allowed.join(", ")}`);
  return raw;
}

/** "prod" and "production" mean production; anything else (or nothing) means development. */
function appEnv(): AppEnv {
  const raw = (process.env.APP_ENV ?? "").trim().toLowerCase();
  if (raw === "" || raw === "dev" || raw === "development") return "development";
  if (raw === "prod" || raw === "production") return "production";
  throw new Error(`APP_ENV must be development or production, got "${raw}"`);
}

/** DATABASE_CA_CERT may hold the PEM itself, or a path to the .crt file Supabase lets you download. */
function caCert(value: string): string {
  const v = value.trim();
  // A PEM pasted into one .env line usually has its line breaks written as "\n".
  if (!v || v.includes("-----BEGIN")) return v.replace(/\\n/g, "\n");
  try {
    return readFileSync(v, "utf8");
  } catch {
    throw new Error(`DATABASE_CA_CERT is neither a PEM certificate nor a readable file: ${v}`);
  }
}

/** Only used in development, so a fresh clone works with no .env at all. */
export const DEV_SESSION_SECRET = "claimbot-development-only-secret";

export function loadSettings(): Settings {
  const env = appEnv();
  const prod = env === "production";
  const list = (name: string, fallback: string) =>
    text(name, fallback)
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  return {
    appEnv: env,
    appMode: oneOf("APP_MODE", ["simulate", "live"] as const, prod ? "live" : "simulate"),

    appUrl: text("APP_URL", "http://localhost:3000").replace(/\/+$/, ""),
    sessionSecret: text("SESSION_SECRET", prod ? "" : DEV_SESSION_SECRET),
    adminLogins: list("ADMIN_LOGINS", prod ? "" : "maintainer"),
    githubClientId: text("GITHUB_CLIENT_ID", ""),
    githubClientSecret: text("GITHUB_CLIENT_SECRET", ""),

    databaseUrl: text("DATABASE_URL", ""),
    databaseCaCert: caCert(text("DATABASE_CA_CERT", "")),
    databasePoolMax: num("DATABASE_POOL_MAX", process.env.VERCEL === "1" ? 1 : 5),

    githubToken: text("GITHUB_TOKEN", ""),
    githubWebhookSecret: text("GITHUB_WEBHOOK_SECRET", ""),
    botLogin: text("BOT_LOGIN", "claimbot"),
    adminToken: text("ADMIN_TOKEN", ""),

    llmEnabled: bool("LLM_ENABLED", true),
    groqApiKey: text("GROQ_API_KEY", "").trim(),
    groqModel: text("GROQ_MODEL", "openai/gpt-oss-120b").trim() || "openai/gpt-oss-120b",

    claimers: oneOf("CLAIMERS", ["anyone", "collaborators"] as const, "anyone"),
    allowPrivateRepos: bool("ALLOW_PRIVATE_REPOS", false),

    triggerLabel: text("TRIGGER_LABEL", "help wanted"),
    statusLabelPrefix: text("STATUS_LABEL_PREFIX", "claimbot:"),
    syncStatusLabels: bool("SYNC_STATUS_LABELS", true),
    biddingWindowHours: num("BIDDING_WINDOW_HOURS", 48),
    maxClaimDays: num("MAX_CLAIM_DAYS", 30),
    adoptDeadlineDays: num("ADOPT_DEADLINE_DAYS", 7),
    checkinEveryHours: num("CHECKIN_EVERY_HOURS", 24),
    replyGraceHours: num("REPLY_GRACE_HOURS", 24),
    maxExtensions: num("MAX_EXTENSIONS", 1),
    maxActiveIssues: num("MAX_ACTIVE_ISSUES", 3),
    maxFailures: num("MAX_FAILURES", 3),

    trustAlpha: num("TRUST_ALPHA", 0.3),
    weightTrust: num("WEIGHT_TRUST", 0.6),
    weightSpeed: num("WEIGHT_SPEED", 0.25),
    weightLoad: num("WEIGHT_LOAD", 0.15),
    speedReferenceHours: num("SPEED_REFERENCE_HOURS", 48),

    tickSeconds: num("TICK_SECONDS", 60),
  };
}

// --- Production readiness ---------------------------------------------------------------------
export type ConfigProblem = { setting: string; problem: string; fatal: boolean };

/** Everything wrong with these settings for APP_ENV=production. Empty in development.
 *  Fatal problems stop the server at start-up (instrumentation.ts) instead of letting it run
 *  "healthy" while nobody can sign in, no webhook is accepted, or data goes to a temp file. */
export function productionProblems(s: Settings): ConfigProblem[] {
  if (s.appEnv !== "production") return [];
  const out: ConfigProblem[] = [];
  const need = (ok: boolean, setting: string, problem: string, fatal = true) => {
    if (!ok) out.push({ setting, problem, fatal });
  };

  need(
    s.sessionSecret.length >= 32 && s.sessionSecret !== DEV_SESSION_SECRET,
    "SESSION_SECRET",
    "must be a random string of at least 32 characters (it signs sessions and encrypts the GitHub token)",
  );
  need(s.adminLogins.length > 0, "ADMIN_LOGINS", "must name at least one GitHub login, or nobody can open the admin page");
  need(
    Boolean(s.githubClientId && s.githubClientSecret),
    "GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET",
    "must be set from your GitHub OAuth App, or nobody can sign in",
  );
  need(
    s.githubWebhookSecret.length >= 20,
    "GITHUB_WEBHOOK_SECRET",
    "must be a random string of at least 20 characters, or every GitHub event is refused",
  );
  const postgres = /^postgres(ql)?:\/\//.test(s.databaseUrl);
  need(postgres, "DATABASE_URL", "must be your Supabase connection string (postgresql://...). Production does not run on SQLite or MySQL");
  if (postgres) {
    let host = "";
    try {
      host = new URL(s.databaseUrl).hostname;
    } catch {
      need(false, "DATABASE_URL", "is not a valid connection string");
    }
    const local = ["localhost", "127.0.0.1", "::1"].includes(host);
    need(
      local || Boolean(s.databaseCaCert),
      "DATABASE_CA_CERT",
      "is empty, so the database connection is encrypted but its certificate is not checked. Download the CA from Supabase (Project settings, Database, SSL configuration) and set it",
      false,
    );
    need(
      process.env.VERCEL === "1" || !/:6543(\/|$)/.test(s.databaseUrl),
      "DATABASE_URL",
      "uses the transaction pooler (port 6543). It works, but the session pooler (5432) suits a long running server better",
      false,
    );
  }
  need(s.appMode === "live", "APP_MODE", "must not be simulate in production (it would open the simulator routes)");

  let url: URL | null = null;
  try {
    url = new URL(s.appUrl);
  } catch {
    need(false, "APP_URL", "must be a full address such as https://claimbot.example.com");
  }
  if (url) {
    const local = ["localhost", "127.0.0.1"].includes(url.hostname);
    need(
      url.protocol === "https:" || local,
      "APP_URL",
      "must use https, so session cookies are marked Secure and GitHub accepts the OAuth callback",
    );
    need(!local, "APP_URL", "points at localhost; GitHub cannot reach it for webhooks or the sign-in callback", false);
  }
  need(
    !s.llmEnabled || Boolean(s.groqApiKey),
    "GROQ_API_KEY",
    "is empty while LLM_ENABLED=true; the agent will use keyword rules only",
    false,
  );
  return out;
}
