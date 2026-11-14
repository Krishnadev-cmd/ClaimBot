// Who is signed in, and how ClaimBot gets its access to GitHub.
//
//   development  pick one of the test users (sim-cast.ts). No GitHub, no passwords.
//   production   "Sign in with GitHub" (an OAuth App). Two levels of consent:
//                  sign in   scope read:user                   everyone
//                  connect   scope repo, admin:repo_hook       admins only, once
//                The connected admin's token is what ClaimBot uses to comment, assign,
//                label and create webhooks, so no personal access token is needed.
//
// Sessions are a signed cookie (no session table): base64url(JSON) + "." + HMAC-SHA256.
// GitHub tokens never go into the cookie; they are stored encrypted (AES-256-GCM) in
// `accounts.repo_token`. Both keys are derived from SESSION_SECRET.
//
// Plain TypeScript with no Next.js imports, so `node --test` can run all of it.
// The cookie plumbing for pages and routes is in session.ts.

import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Settings } from "./config.ts";
import type { Sql } from "./db.ts";
import { DEV_USERS } from "./sim-cast.ts";

export type Role = "admin" | "member";

export type Session = {
  login: string;
  name: string;
  avatar: string | null; // GitHub avatar URL; test users have none
  role: Role;
  exp: number; // ms since 1970
};

export const SESSION_COOKIE = "claimbot_session";
export const OAUTH_COOKIE = "claimbot_oauth";
export const SESSION_DAYS = 7;

export const SIGN_IN_SCOPES = "read:user";
export const CONNECT_SCOPES = "repo admin:repo_hook read:user";

export class AuthError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// --- Keys --------------------------------------------------------------------------------
function key(secret: string, purpose: string): Buffer {
  if (!secret) throw new AuthError(500, "SESSION_SECRET is not set (required when APP_ENV=production)");
  return createHash("sha256").update(`${purpose}:${secret}`).digest();
}

const b64 = (b: Buffer) => b.toString("base64url");

// --- Session tokens ------------------------------------------------------------------------
export function signSession(secret: string, session: Session): string {
  const body = b64(Buffer.from(JSON.stringify(session)));
  const mac = b64(createHmac("sha256", key(secret, "session")).update(body).digest());
  return `${body}.${mac}`;
}

/** The session, or null if the token is missing, tampered with or expired. */
export function readSession(secret: string, token: string | undefined, now: number): Session | null {
  if (!token || !secret) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expected = Buffer.from(b64(createHmac("sha256", key(secret, "session")).update(body).digest()));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Session;
    return typeof s.login === "string" && typeof s.exp === "number" && s.exp > now ? s : null;
  } catch {
    return null;
  }
}

export function newSession(
  settings: Settings,
  user: { login: string; name?: string | null; avatar?: string | null },
  now: number,
): Session {
  return {
    login: user.login,
    name: user.name || user.login,
    avatar: user.avatar ?? null,
    role: roleOf(settings, user.login),
    exp: now + SESSION_DAYS * 86_400_000,
  };
}

export function roleOf(settings: Settings, login: string): Role {
  return settings.adminLogins.includes(login.toLowerCase()) ? "admin" : "member";
}

/** Re-check current permissions; a signed cookie must not preserve removed admin access. */
export function readCurrentSession(settings: Settings, token: string | undefined, now: number): Session | null {
  const session = readSession(settings.sessionSecret, token, now);
  return session ? { ...session, role: roleOf(settings, session.login) } : null;
}

// --- Stored GitHub tokens ---------------------------------------------------------------------
export function encrypt(secret: string, plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(secret, "token"), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map(b64).join(".");
}

export function decrypt(secret: string, sealed: string): string {
  const [iv, tag, data] = sealed.split(".").map((p) => Buffer.from(p, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", key(secret, "token"), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

// --- Development sign-in -------------------------------------------------------------------------
export function devUser(login: string) {
  return DEV_USERS.find((u) => u.login === login.toLowerCase()) ?? null;
}

// --- GitHub OAuth (production) ----------------------------------------------------------------------
export type Intent = "signin" | "connect";

export function callbackUrl(settings: Settings): string {
  return `${settings.appUrl}/api/auth/github/callback`;
}

export function authorizeUrl(settings: Settings, intent: Intent, state: string): string {
  if (!settings.githubClientId || !settings.githubClientSecret) {
    throw new AuthError(500, "GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET must be set to sign in with GitHub");
  }
  const q = new URLSearchParams({
    client_id: settings.githubClientId,
    redirect_uri: callbackUrl(settings),
    scope: intent === "connect" ? CONNECT_SCOPES : SIGN_IN_SCOPES,
    state,
    allow_signup: "false",
  });
  return `https://github.com/login/oauth/authorize?${q}`;
}

export function newState(): string {
  return b64(randomBytes(24));
}

/** Trade the one-time code for a token. Returns the token and the scopes actually granted. */
export async function exchangeCode(settings: Settings, code: string): Promise<{ token: string; scopes: string }> {
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    cache: "no-store",
    headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": "ClaimBot" },
    body: JSON.stringify({
      client_id: settings.githubClientId,
      client_secret: settings.githubClientSecret,
      code,
      redirect_uri: callbackUrl(settings),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; scope?: string; error_description?: string };
  if (!data.access_token) throw new AuthError(401, data.error_description ?? "GitHub did not return a token");
  return { token: data.access_token, scopes: data.scope ?? "" };
}

export type GitHubUser = { login: string; name: string | null; avatar_url: string | null };

export async function fetchUser(token: string): Promise<GitHubUser> {
  const res = await fetch("https://api.github.com/user", {
    cache: "no-store",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "ClaimBot" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new AuthError(401, `GitHub /user answered ${res.status}`);
  return (await res.json()) as GitHubUser;
}

// --- Accounts ---------------------------------------------------------------------------------------------
export async function rememberAccount(sql: Sql, user: GitHubUser, now: number): Promise<void> {
  const found = await sql.all("SELECT login FROM accounts WHERE LOWER(login) = ?", [user.login.toLowerCase()]);
  if (found.length) {
    await sql.run("UPDATE accounts SET name = ?, avatar_url = ?, last_login = ? WHERE LOWER(login) = ?", [
      user.name,
      user.avatar_url,
      now,
      user.login.toLowerCase(),
    ]);
  } else {
    await sql.run("INSERT INTO accounts (login, name, avatar_url, last_login) VALUES (?, ?, ?, ?)", [
      user.login,
      user.name,
      user.avatar_url,
      now,
    ]);
  }
}

/** Store an admin's repo-scoped token. It becomes ClaimBot's connection to GitHub. */
export async function saveConnection(sql: Sql, secret: string, login: string, token: string, scopes: string, now: number) {
  await sql.run("UPDATE accounts SET repo_token = ?, repo_scopes = ?, connected_at = ? WHERE LOWER(login) = ?", [
    encrypt(secret, token),
    scopes,
    now,
    login.toLowerCase(),
  ]);
}

export async function dropConnection(sql: Sql) {
  await sql.run("UPDATE accounts SET repo_token = NULL, repo_scopes = NULL, connected_at = NULL");
}

export type Connection = { login: string; token: string; scopes: string; connectedAt: number };

/** The most recently connected admin's token, if any. */
export async function connection(sql: Sql, secret: string): Promise<Connection | null> {
  const row = (
    await sql.all<{ login: string; repo_token: string; repo_scopes: string | null; connected_at: number }>(
      "SELECT login, repo_token, repo_scopes, connected_at FROM accounts WHERE repo_token IS NOT NULL ORDER BY connected_at DESC LIMIT 1",
    )
  )[0];
  if (!row) return null;
  try {
    return {
      login: row.login,
      token: decrypt(secret, row.repo_token),
      scopes: row.repo_scopes ?? "",
      connectedAt: Number(row.connected_at),
    };
  } catch {
    return null; // SESSION_SECRET changed: the old token cannot be read; the admin connects again
  }
}

// --- Completing a GitHub sign-in --------------------------------------------------------------
export type SignInResult = { ok: true; session: Session; redirect: string } | { ok: false; redirect: string; error: string };

/** Everything after GitHub sends the browser back with a code (the route only checks the
 *  state cookie first): trade the code for a token, read the user, remember them, and for
 *  "connect" store the token as ClaimBot's GitHub access. Plain code, so the tests can drive
 *  the whole flow against a stand-in for GitHub. */
export async function completeSignIn(
  settings: Settings,
  sql: Sql | Promise<Sql>,
  intent: Intent,
  code: string,
  now: number,
  timing: (name: string, ms: number) => void = () => {},
): Promise<SignInResult> {
  if (!code) return { ok: false, redirect: "/login", error: "GitHub did not send a sign-in code. Please try again." };
  try {
    async function measure<T>(name: string, work: () => Promise<T>): Promise<T> {
      const start = performance.now();
      try { return await work(); }
      finally { timing(name, performance.now() - start); }
    }
    // Database cold starts and GitHub authentication are independent. Await both
    // together so login does not pay the sum of their network latencies.
    const [identity, db] = await Promise.all([
      (async () => {
        const exchanged = await measure("github_exchange", () => exchangeCode(settings, code));
        const user = await measure("github_user", () => fetchUser(exchanged.token));
        return { ...exchanged, user };
      })(),
      measure("database", () => Promise.resolve(sql)),
    ]);
    const { token, scopes, user } = identity;
    await measure("account_save", () => rememberAccount(db, user, now));
    const granted = scopes.split(/[ ,]+/).filter(Boolean);
    const repositoryAccess = granted.includes("repo") && granted.includes("admin:repo_hook");

    if (intent === "connect") {
      if (roleOf(settings, user.login) !== "admin") return { ok: false, redirect: "/admin", error: `${user.login} is not in ADMIN_LOGINS` };
      if (!granted.includes("repo")) return { ok: false, redirect: "/admin", error: "GitHub did not grant repository access" };
      if (!granted.includes("admin:repo_hook")) {
        return { ok: false, redirect: "/admin", error: "GitHub did not grant webhook access (admin:repo_hook)" };
      }
      await measure("connection_save", () => saveConnection(db, settings.sessionSecret, user.login, token, scopes, now));
    } else if (roleOf(settings, user.login) === "admin" && repositoryAccess) {
      // GitHub may issue a fresh repo-scoped token during ordinary sign-in. Keep
      // an existing connection for this same account current, even if its previous
      // token was revoked. Never connect a new account or replace another admin.
      const previous = await connection(db, settings.sessionSecret);
      if (previous?.login.toLowerCase() === user.login.toLowerCase()) {
        await measure("connection_save", () => saveConnection(db, settings.sessionSecret, user.login, token, scopes, now));
      }
    }
    return {
      ok: true,
      session: newSession(settings, { login: user.login, name: user.name, avatar: user.avatar_url }, now),
      redirect: intent === "connect" ? "/admin?connected=1" : "/board",
    };
  } catch (error) {
    console.error("GitHub sign-in failed:", error);
    return {
      ok: false,
      redirect: "/login",
      error: error instanceof AuthError ? error.message : "GitHub sign-in failed. Please try again.",
    };
  }
}
