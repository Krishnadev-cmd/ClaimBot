// GET  /api/me/notifications             -> your latest notifications and the unread count
// POST /api/me/notifications { ids }     -> mark some read; { all: true } marks every one
import { after } from "next/server";
import { body, json, signedIn } from "@/server/http";
import { markRead, notifications } from "@/server/me";
import { nudge } from "@/server/runtime";

export function GET(request: Request) {
  return signedIn(request, async (login) => {
    after(nudge); // every open dashboard asks for this now and then
    return json(await notifications(login));
  });
}

export function POST(request: Request) {
  return signedIn(request, async (login) => {
    const b = await body<{ ids?: number[]; all?: boolean }>(request);
    await markRead(login, b.all ? "all" : (b.ids ?? []).map(Number).filter(Number.isInteger));
    return json({ ok: true });
  });
}
