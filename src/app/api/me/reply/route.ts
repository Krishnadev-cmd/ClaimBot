// POST /api/me/reply { issueId, kind, note } -> answer a check-in in one click.
// kind: working | stuck | more_time | hand_back. Only the holder may answer.
import { body, json, signedIn } from "@/server/http";
import { quickReply, type ReplyKind } from "@/server/me";

export function POST(request: Request) {
  return signedIn(request, async (login) => {
    const b = await body<{ issueId?: number; kind?: ReplyKind; note?: string }>(request);
    const status = await quickReply(login, Number(b.issueId), b.kind as ReplyKind, String(b.note ?? ""));
    return json({ ok: true, status });
  });
}
