// Sessions for pages and route handlers: the Next.js half of auth.ts.
//
//   getSession()      who is signed in, or null
//   requireSession()  pages that need sign-in: redirects to /login otherwise
//   requireAdmin()    the admin page: members get a 404, so it does not advertise itself

import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { NextResponse } from "next/server";
import { SESSION_COOKIE, SESSION_DAYS, readSession, signSession, type Session } from "./auth.ts";
import { settings } from "./runtime.ts";

export async function getSession(): Promise<Session | null> {
  const jar = await cookies();
  return readSession(settings().sessionSecret, jar.get(SESSION_COOKIE)?.value, Date.now());
}

export async function requireSession(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/login");
  return s;
}

export async function requireAdmin(): Promise<Session> {
  const s = await requireSession();
  if (s.role !== "admin") notFound();
  return s;
}

const secure = () => settings().appEnv === "production" && settings().appUrl.startsWith("https://");

export function setSessionCookie(res: NextResponse, session: Session): NextResponse {
  res.cookies.set(SESSION_COOKIE, signSession(settings().sessionSecret, session), {
    httpOnly: true,
    sameSite: "lax", // sent on the redirect back from GitHub, never on cross-site POSTs
    secure: secure(),
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
  return res;
}

export function clearSessionCookie(res: NextResponse): NextResponse {
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: secure(), path: "/", maxAge: 0 });
  return res;
}

export { secure as secureCookies };

/** This site's address as the visitor reached it, for links people copy (README badge,
 *  calendar feed). Production uses APP_URL, the address GitHub and everyone else are given;
 *  development uses the request's own host, whatever port it runs on. */
export async function siteOrigin(): Promise<string> {
  const s = settings();
  if (s.appEnv === "production") return s.appUrl;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}
