// POST /api/sim/story -> reset, then load the four demo issues.
import { json, simulateOnly } from "@/server/http";
import { story } from "@/server/sim";

export function POST() {
  return simulateOnly(async () => {
    await story();
    return json({ ok: true });
  });
}
