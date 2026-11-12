// POST   /api/me/away { from, until, note } -> announce a break (ISO dates or milliseconds)
// DELETE /api/me/away                        -> I am back
import { body, json, signedIn } from "@/server/http";
import { clearAway, setAway } from "@/server/me";

export function POST(request: Request) {
  return signedIn(request, async (login) => {
    const b = await body<{ from?: string | number; until?: string | number; note?: string }>(request);
    await setAway(login, new Date(b.from ?? NaN).getTime(), new Date(b.until ?? NaN).getTime(), String(b.note ?? ""));
    return json({ ok: true });
  });
}

export function DELETE(request: Request) {
  return signedIn(request, async (login) => {
    await clearAway(login);
    return json({ ok: true });
  });
}
