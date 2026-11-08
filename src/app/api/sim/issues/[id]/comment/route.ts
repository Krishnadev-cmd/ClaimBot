// POST /api/sim/issues/:id/comment { login, body } -> comment on the issue as that person.
import { body, idFrom, json, simulateOnly } from "@/server/http";
import { comment } from "@/server/sim";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return simulateOnly(async () => {
    const b = await body<{ login?: string; body?: string }>(request);
    return json({ result: await comment(idFrom(id), String(b.login ?? ""), String(b.body ?? "")) });
  });
}
