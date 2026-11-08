// POST /api/sim/reset -> delete everything and set the clock back to real time.
import { json, simulateOnly } from "@/server/http";
import { reset } from "@/server/sim";

export function POST() {
  return simulateOnly(async () => {
    await reset();
    return json({ ok: true });
  });
}
