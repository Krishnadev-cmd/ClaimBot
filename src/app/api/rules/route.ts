// GET /api/rules -> every rule of the board, with the values from .env. Signed in, in production.
import { json, membersOnly } from "@/server/http";
import { getRules } from "@/server/queries";

export function GET(request: Request) {
  return membersOnly(request, async () => json(getRules()));
}
