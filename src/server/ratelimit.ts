// A small fixed-window rate limiter, kept in this process's memory.
//
// Enough for one ClaimBot server (the supported way to run it): it stops a single client
// hammering sign-in or flooding the webhook with junk. Behind several instances you would
// move the counters to a shared store such as Redis.

type Window = { start: number; count: number };

const g = globalThis as unknown as { __claimbotLimits?: Map<string, Window> };
const windows = (g.__claimbotLimits ??= new Map());

export type Limit = { max: number; windowMs: number };

/** Sign-in and OAuth callbacks: a person needs a handful, a script needs many. */
export const AUTH_LIMIT: Limit = { max: 20, windowMs: 60_000 };
/** GitHub delivers bursts (a PR merge sends several events), so this one is generous. */
export const WEBHOOK_LIMIT: Limit = { max: 300, windowMs: 60_000 };

/** Changes a signed-in person makes from the dashboard. Each may post on GitHub as the bot. */
export const WRITE_LIMIT: Limit = { max: 30, windowMs: 60_000 };

/** Count one request for `key`. Returns how many seconds to wait, or 0 if it is allowed. */
export function hit(key: string, limit: Limit, now = Date.now()): number {
  const w = windows.get(key);
  if (!w || now - w.start >= limit.windowMs) {
    windows.set(key, { start: now, count: 1 });
    if (windows.size > 10_000) sweep(now, limit.windowMs); // never grows without bound
    return 0;
  }
  w.count += 1;
  return w.count > limit.max ? Math.ceil((w.start + limit.windowMs - now) / 1000) : 0;
}

function sweep(now: number, windowMs: number) {
  for (const [k, w] of windows) if (now - w.start >= windowMs) windows.delete(k);
}

/** The client's address. Behind a proxy (App Service, nginx) the first X-Forwarded-For entry. */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}

/** Only the tests use this. */
export function resetLimits(): void {
  windows.clear();
}
