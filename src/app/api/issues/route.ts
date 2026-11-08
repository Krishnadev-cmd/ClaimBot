// GET /api/issues            -> every issue on the board, most recently active first
// GET /api/issues?status=... -> only issues with that status
// Signed-in people only in production, like the dashboard.
import { json, membersOnly } from "@/server/http";
import { listIssues } from "@/server/queries";

export function GET(request: Request) {
  return membersOnly(request, async () => {
    const status = new URL(request.url).searchParams.get("status") ?? undefined;
    return json(await listIssues(status));
  });
}
