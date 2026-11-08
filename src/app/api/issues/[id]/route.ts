// GET /api/issues/:id -> one issue with its offers, holders and timeline. Signed in, in production.
import { fail, idFrom, json, membersOnly } from "@/server/http";
import { getIssue } from "@/server/queries";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return membersOnly(request, async () => {
    const issue = await getIssue(idFrom(id));
    return issue ? json(issue) : fail(404, "issue not found");
  });
}
