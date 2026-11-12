// POST /api/me/bid { issueId, hours, pitch } -> place an offer from the dashboard.
// It goes through the same rules as "/claim 3 days" on GitHub, and a quoted copy is posted.
import { body, json, signedIn } from "@/server/http";
import { placeBid } from "@/server/me";

export function POST(request: Request) {
  return signedIn(request, async (login) => {
    const b = await body<{ issueId?: number; hours?: number; pitch?: string }>(request);
    const status = await placeBid(login, Number(b.issueId), Number(b.hours), String(b.pitch ?? ""));
    return json({ ok: true, status });
  });
}
