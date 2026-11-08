// GET /api/auth/github/callback?code&state -> GitHub sends the browser back here.
// This file checks the state cookie (it must match what /api/auth/github set) and the rate
// limit; completeSignIn() in src/server/auth.ts does the rest.
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { OAUTH_COOKIE, completeSignIn } from "@/server/auth";
import { limited } from "@/server/http";
import { AUTH_LIMIT } from "@/server/ratelimit";
import { database, settings } from "@/server/runtime";
import { setSessionCookie } from "@/server/session";

function back(request: Request, path: string, error?: string) {
  const url = new URL(path, settings().appUrl || request.url);
  if (error) url.searchParams.set("error", error);
  const res = NextResponse.redirect(url);
  res.cookies.set(OAUTH_COOKIE, "", { path: "/api/auth", maxAge: 0 });
  return res;
}

export async function GET(request: Request) {
  const tooMany = limited(request, "auth", AUTH_LIMIT);
  if (tooMany) return tooMany;

  const s = settings();
  const q = new URL(request.url).searchParams;
  const [intent, expected] = ((await cookies()).get(OAUTH_COOKIE)?.value ?? "").split(".");
  if (s.appEnv !== "production") return back(request, "/login");
  if (q.get("error")) return back(request, "/login", "GitHub sign-in was cancelled.");
  if (!expected || q.get("state") !== expected) return back(request, "/login", "The sign-in expired. Please try again.");

  const result = await completeSignIn(s, await database(), intent === "connect" ? "connect" : "signin", q.get("code") ?? "", Date.now());
  if (!result.ok) return back(request, result.redirect, result.error);
  return setSessionCookie(back(request, result.redirect), result.session);
}
