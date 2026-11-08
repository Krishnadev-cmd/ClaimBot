// GET /api/auth/github?intent=signin|connect -> off to GitHub to approve. Production only.
//
//   signin   read:user, for everyone
//   connect  repo + admin:repo_hook, admins only: becomes ClaimBot's access to GitHub
//
// A random `state` goes into a short-lived cookie and to GitHub; the callback checks they
// match, so nobody can complete a sign-in that this browser did not start.
import { NextResponse } from "next/server";
import { OAUTH_COOKIE, authorizeUrl, newState } from "@/server/auth";
import { fail, handle, limited, sessionOf } from "@/server/http";
import { AUTH_LIMIT } from "@/server/ratelimit";
import { settings } from "@/server/runtime";
import { secureCookies } from "@/server/session";

export function GET(request: Request) {
  const tooMany = limited(request, "auth", AUTH_LIMIT);
  if (tooMany) return tooMany;
  return handle(async () => {
    const s = settings();
    if (s.appEnv !== "production") return NextResponse.redirect(new URL("/login", request.url));
    const intent = new URL(request.url).searchParams.get("intent") === "connect" ? "connect" : "signin";
    if (intent === "connect" && sessionOf(request)?.role !== "admin") return fail(403, "only admins can connect GitHub");
    const state = newState();
    const res = NextResponse.redirect(authorizeUrl(s, intent, state));
    res.cookies.set(OAUTH_COOKIE, `${intent}.${state}`, {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookies(),
      path: "/api/auth",
      maxAge: 600,
    });
    return res;
  });
}
