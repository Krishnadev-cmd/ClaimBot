// POST /api/admin/tick -> run the agent's routine once, right now.
// An admin's session, or the header X-Admin-Token: <ADMIN_TOKEN> (for schedulers).
// Open in development.
import { adminOnly, json } from "@/server/http";
import { tick } from "@/server/runtime";

export const maxDuration = 60;

export function POST(request: Request) {
  return adminOnly(request, async () => {
    await tick();
    return json({ ok: true });
  });
}
