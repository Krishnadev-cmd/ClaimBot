// GET /api/contributors -> the leaderboard, most trusted first. Signed in, in production.
import { json, membersOnly } from "@/server/http";
import { listContributors } from "@/server/queries";

export function GET(request: Request) {
  return membersOnly(request, async () => json(await listContributors()));
}
