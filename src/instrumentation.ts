// Next.js calls `register()` once when the server starts (both `next dev` and `next start`).
//
// 1. In production, check the settings and refuse to start if something essential is
//    missing (checkProductionSettings in runtime.ts prints one line per problem).
// 2. Start the AI agent's heartbeat: the tick that notices silence, asks for updates and
//    closes bidding rounds, even when GitHub sends nothing.

export async function register() {
  // Only in the Node.js server, never in the Edge runtime, and never during `next build`.
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { checkProductionSettings, settings, startScheduler } = await import("./server/runtime");
  checkProductionSettings();
  if (process.env.VERCEL_ENV === "production" && settings().appEnv !== "production") {
    console.error("! This public deployment runs in DEVELOPMENT mode: anyone can sign in as the test admin. Set APP_ENV=production.");
  }
  startScheduler();
}
