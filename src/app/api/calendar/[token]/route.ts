// GET /api/calendar/<private token> -> your ClaimBot calendar as an iCalendar feed.
// Subscribe in Google Calendar, Outlook or Apple Calendar. No session: the token in the
// address is the secret, signed with SESSION_SECRET (see calendarToken in me.ts).
import { fail, handle, limited } from "@/server/http";
import { calendarFeed, loginFromToken } from "@/server/me";

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const tooMany = limited(request, "calendar", { max: 60, windowMs: 60_000 });
  if (tooMany) return tooMany;
  const { token } = await params;
  return handle(async () => {
    const login = loginFromToken(decodeURIComponent(token).replace(/\.ics$/, ""));
    if (!login) return fail(404, "calendar not found");
    return new Response(await calendarFeed(login), {
      headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=300" },
    });
  });
}
