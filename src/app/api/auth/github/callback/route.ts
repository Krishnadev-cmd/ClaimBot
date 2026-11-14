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
  if (!q.get("code")) return back(request, "/login", "GitHub did not send a sign-in code. Please try again.");

  const start = performance.now();
  const timings: string[] = [];
  const result = await completeSignIn(s, database(), intent === "connect" ? "connect" : "signin", q.get("code") ?? "", Date.now(), (name, ms) => {
    timings.push(`${name};dur=${ms.toFixed(1)}`);
  });
  timings.push(`total;dur=${(performance.now() - start).toFixed(1)}`);
  console.info("[github oauth]", { ok: result.ok, intent, timing: timings.join(", ") });
  const response = result.ok
    ? setSessionCookie(back(request, result.redirect), result.session)
    : back(request, result.redirect, result.error);
  response.headers.set("Server-Timing", timings.join(", "));
  response.headers.set("Cache-Control", "no-store");
  return response;
}
