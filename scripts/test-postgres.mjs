// Run the whole test suite against real PostgreSQL, the database Supabase runs.
//
// PGlite is PostgreSQL compiled to WebAssembly (no install, no Docker). It is served on a
// local port with the normal Postgres wire protocol, so the tests connect through the same
// `pg` driver and the same SQL production uses on Supabase. Everything lives in memory and
// disappears when the run ends.
//
//   npm run test:postgres

import { spawn } from "node:child_process";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const port = Number(process.env.PGLITE_PORT ?? 55432);
const db = await PGlite.create();
const server = new PGLiteSocketServer({ db, port, host: "127.0.0.1", maxConnections: 20 });
await server.start();
const { rows } = await db.query("SHOW server_version");
console.log(`PostgreSQL ${rows[0].server_version} (PGlite) on 127.0.0.1:${port}`);

try {
  const child = spawn(process.execPath, [process.argv[2] ?? "scripts/test.mjs", ...process.argv.slice(3)], {
    stdio: "inherit",
    // PGlite has one session: a second connection would step into the first one's statements.
    // (One connection is also what each instance gets on Vercel.)
    env: { ...process.env, DATABASE_POOL_MAX: "1", TEST_DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres` },
  });
  const code = await new Promise((resolve, reject) => { child.on("exit", resolve); child.on("error", reject); });
  process.exitCode = code ?? 1;
} finally {
  await server.stop();
  await db.close();
}
