// GET /api/sim/state -> the simulated clock and the fake GitHub's call log.
import { json, simulateOnly } from "@/server/http";
import { getSimState } from "@/server/queries";

export function GET() {
  return simulateOnly(async () => json(getSimState()));
}
