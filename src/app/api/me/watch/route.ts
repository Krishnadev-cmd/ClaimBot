// POST /api/me/watch { issueId, on } -> hear (or stop hearing) when this issue opens for bids.
import { body, json, signedIn } from "@/server/http";
import { setWatch } from "@/server/me";

export function POST(request: Request) {
  return signedIn(request, async (login) => {
    const b = await body<{ issueId?: number; on?: boolean }>(request);
    await setWatch(login, Number(b.issueId), Boolean(b.on));
    return json({ ok: true });
  });
}
