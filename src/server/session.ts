// Sessions for pages and route handlers: the Next.js half of auth.ts.
//
//   getSession()      who is signed in, or null
//   requireSession()  pages that need sign-in: redirects to /login otherwise
//   requireAdmin()    the admin page: members get a 404, so it does not advertise itself

import { cookies } from "next/headers";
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
