// GET /api/health -> for uptime checks and load balancers. Always public.
// 200 when the server and the database answer, 503 when the database does not.
// `agent` is "late" when the agent's routine has not finished in the last 30 minutes: the
// site works, but nobody is checking in. Alert on it.
// Development adds the details the dashboard shows (mode, AI, database, simulated time);
// production keeps them to itself.
import { json } from "@/server/http";
import { getHealth } from "@/server/queries";
import { settings } from "@/server/runtime";

export async function GET() {
  try {
    const health = await getHealth();
    return json(settings().appEnv === "production" ? { status: "ok", agent: health.agent } : health);
  } catch (error) {
    console.error("health check: database not reachable:", error);
    return json({ status: "database unreachable" }, 503);
  }
}
