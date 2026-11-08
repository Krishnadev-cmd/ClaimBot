// GET  /api/admin/repos                         -> repositories the connected account administers
// POST /api/admin/repos { repo, enabled }       -> create or delete ClaimBot's webhook there
import { adminOnly, body, json } from "@/server/http";
import { disableRepo, enableRepo, listRepos } from "@/server/repos";
import { database, settings } from "@/server/runtime";

export function GET(request: Request) {
  return adminOnly(request, async () => json(await listRepos(await database(), settings())));
}

export function POST(request: Request) {
  return adminOnly(request, async (who) => {
    const { repo, enabled } = await body<{ repo?: string; enabled?: boolean }>(request);
    const db = await database();
    if (enabled) await enableRepo(db, settings(), String(repo ?? ""), who, Date.now());
    else await disableRepo(db, settings(), String(repo ?? ""));
    return json({ ok: true });
  });
}
