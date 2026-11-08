// POST /api/sim/issues/:id/unlabel -> a maintainer removes the trigger label.
import { idFrom, json, simulateOnly } from "@/server/http";
import { unlabel } from "@/server/sim";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return simulateOnly(async () => json({ result: await unlabel(idFrom(id)) }));
}
