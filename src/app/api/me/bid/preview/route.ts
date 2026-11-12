// GET /api/me/bid/preview?issue=12&hours=72 -> what this offer would score, before placing it.
import { json, signedIn } from "@/server/http";
import { bidPreview } from "@/server/me";

export function GET(request: Request) {
  return signedIn(request, async (login) => {
    const q = new URL(request.url).searchParams;
    return json(await bidPreview(login, Number(q.get("issue")), Number(q.get("hours"))));
  });
}
