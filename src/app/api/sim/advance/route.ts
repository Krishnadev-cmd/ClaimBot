// POST /api/sim/advance { hours } -> move the clock forward, ticking after every hour.
import { body, json, simulateOnly } from "@/server/http";
import { getSimState } from "@/server/queries";
import { advance } from "@/server/sim";

export function POST(request: Request) {
  return simulateOnly(async () => {
    const { hours } = await body<{ hours?: number }>(request);
    await advance(Number(hours));
    return json(getSimState());
  });
}
