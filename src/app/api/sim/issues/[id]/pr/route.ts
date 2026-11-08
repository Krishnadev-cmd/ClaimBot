// POST /api/sim/issues/:id/pr { action } -> act as the holder on their pull request.
// action: open | draft | request_changes | push | merge | close
import { body, idFrom, json, simulateOnly } from "@/server/http";
import { pullRequest, type PrAction } from "@/server/sim";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return simulateOnly(async () => {
    const { action } = await body<{ action?: PrAction }>(request);
    return json({ result: await pullRequest(idFrom(id), action as PrAction) });
  });
}
