// GET /api/health -> for uptime checks and load balancers. Always public.
// 200 when the server and the database answer, 503 when the database does not.
// Development adds the details the dashboard shows (mode, AI, database, simulated time);
// production keeps them to itself.
import { json } from "@/server/http";
import { getHealth } from "@/server/queries";
import { settings } from "@/server/runtime";

export async function GET() {
  try {
    const health = await getHealth();
    return json(settings().appEnv === "production" ? { status: "ok" } : health);
  } catch (error) {
    console.error("health check: database not reachable:", error);
    return json({ status: "database unreachable" }, 503);
  }
}
