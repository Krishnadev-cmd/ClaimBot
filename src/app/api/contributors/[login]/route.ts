// GET /api/contributors/:login -> one person: trust history and every issue they held.
// Signed in, in production.
import { fail, json, membersOnly } from "@/server/http";
import { getContributor } from "@/server/queries";

export async function GET(request: Request, { params }: { params: Promise<{ login: string }> }) {
  const { login } = await params;
  return membersOnly(request, async () => {
    const person = await getContributor(decodeURIComponent(login));
    return person ? json(person) : fail(404, "contributor not found");
  });
}
