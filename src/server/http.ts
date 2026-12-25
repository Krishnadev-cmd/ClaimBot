// Small helpers shared by the route files in src/app/api/.
//
// Errors always come back as { "detail": "..." }, which is what the dashboard's post()
// shows the user. In production an unexpected error never shows its message (it could hold
// SQL or internal paths): the client gets a generic sentence and a reference, the server log
// gets the full error under the same reference.

import { randomBytes, timingSafeEqual } from "node:crypto";
import { AuthError, SESSION_COOKIE, readCurrentSession, type Session } from "./auth.ts";
import { ActionError, isId } from "./me.ts";
import { WRITE_LIMIT, clientIp, hit, type Limit } from "./ratelimit.ts";
import { RepoError } from "./repos.ts";
import { settings } from "./runtime.ts";
import { SimError } from "./sim.ts";

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

export function fail(status: number, detail: string): Response {
  return json({ detail }, status);
}

/** Run a route's work; turn known errors into the right HTTP status, anything else into 500. */
export async function handle(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof SimError || error instanceof AuthError || error instanceof RepoError || error instanceof ActionError) {
      return fail(error.status, error.message);
    }
    if (error instanceof URIError) return fail(400, "malformed address"); // "%zz" in a path
    const ref = randomBytes(4).toString("hex");
    console.error(`[error ${ref}]`, error);
    if (settings().appEnv === "production") {
      return fail(500, `Something went wrong on the server. Reference ${ref}.`);
    }
    return fail(500, error instanceof Error ? error.message : String(error));
  }
}

/** The signed-in person behind a request, read from the session cookie. */
export function sessionOf(request: Request): Session | null {
  const cookie = request.headers.get("cookie") ?? "";
  const raw = cookie.split(/;\s*/).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  try {
    return readCurrentSession(settings(), raw ? decodeURIComponent(raw.slice(SESSION_COOKIE.length + 1)) : undefined, Date.now());
  } catch {
    return null; // Malformed cookie encoding is an invalid session, not a server error.
  }
}

/** Constant-time string comparison, so the response time says nothing about the secret. */
export function sameSecret(given: string | null, expected: string): boolean {
  if (!given || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Admin routes: an admin's session, or (for scripts and schedulers) X-Admin-Token. */
export function adminOnly(request: Request, work: (who: string) => Promise<Response>): Promise<Response> {
  const s = settings();
  const session = sessionOf(request);
  if (session?.role === "admin") return handle(() => work(session.login));
  if (sameSecret(request.headers.get("x-admin-token"), s.adminToken)) return handle(() => work("admin-token"));
  // Development runs on a fake GitHub with test users, so its admin routes stay open (scripts, tests).
  if (s.appEnv === "development") return handle(() => work(session?.login ?? "development"));
  return Promise.resolve(fail(403, "admins only"));
}

/** Routes about the person themselves (/api/me/...): a session is required in every mode. */
export function signedIn(request: Request, work: (login: string) => Promise<Response>): Promise<Response> {
  const session = sessionOf(request);
  if (!session) return Promise.resolve(fail(401, "sign in first"));
  const tooMany = request.method === "GET" ? null : over(`write:${session.login.toLowerCase()}`, WRITE_LIMIT);
  if (tooMany) return Promise.resolve(tooMany);
  return handle(() => work(session.login));
}

/** Read routes (/api/issues, /api/contributors, /api/rules): in production only for people
 *  who are signed in, like the dashboard itself. Open in development. */
export function membersOnly(request: Request, work: () => Promise<Response>): Promise<Response> {
  if (settings().appEnv === "production" && !sessionOf(request)) return Promise.resolve(fail(401, "sign in first"));
  return handle(work);
}

/** The simulator routes exist only in development, in simulate mode. Otherwise they answer 404. */
export function simulateOnly(work: () => Promise<Response>): Promise<Response> {
  const s = settings();
  if (s.appEnv !== "development" || s.appMode !== "simulate") return Promise.resolve(fail(404, "the simulator is off"));
  return handle(work);
}

/** 429 with Retry-After when this client has used up `limit` for `bucket`, else null. */
export function limited(request: Request, bucket: string, limit: Limit): Response | null {
  return over(`${bucket}:${clientIp(request)}`, limit);
}

function over(key: string, limit: Limit): Response | null {
  const wait = hit(key, limit);
  if (!wait) return null;
  return Response.json(
    { detail: "Too many requests. Please wait and try again." },
    { status: 429, headers: { "Retry-After": String(wait) } },
  );
}

/** The JSON object in a request, or {} if there is none. */
export async function body<T = Record<string, unknown>>(request: Request): Promise<T> {
  const text = await request.text();
  if (!text) return {} as T;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new SimError(400, "body is not JSON");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new SimError(400, "body must be a JSON object");
  return value as T;
}

/** "/issues/12" -> 12, or a 404 for anything that is not a whole number. */
export function idFrom(raw: string): number {
  const id = Number(raw);
  if (!isId(id)) throw new SimError(404, "issue not found");
  return id;
}
