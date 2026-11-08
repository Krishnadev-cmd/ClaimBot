// POST /api/auth/dev { login } -> sign in as one of the test users. Development only.
import { NextResponse } from "next/server";
import { devUser, newSession } from "@/server/auth";
import { body, fail, handle, limited } from "@/server/http";
import { AUTH_LIMIT } from "@/server/ratelimit";
import { settings } from "@/server/runtime";
import { setSessionCookie } from "@/server/session";

export function POST(request: Request) {
  const tooMany = limited(request, "auth", AUTH_LIMIT);
  if (tooMany) return tooMany;
  return handle(async () => {
    const s = settings();
    if (s.appEnv !== "development") return fail(404, "test users exist only when APP_ENV=development");
    const { login } = await body<{ login?: string }>(request);
    const user = devUser(String(login ?? ""));
    if (!user) return fail(400, "unknown test user");
    const session = newSession(s, { login: user.login, name: user.name }, Date.now());
    return setSessionCookie(NextResponse.json({ ok: true, role: session.role }), session);
  });
}
