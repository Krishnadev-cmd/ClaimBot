// Bring the database (Supabase in production) up to the latest schema, then exit.
//
//   npm run migrate
//
// The server does the same on every start, so this is optional. Run it as a deploy step to
// apply schema changes BEFORE the new version starts serving, or to check a database:
// it prints every schema step and whether it has been applied, and re-applies the Supabase
// lock-down (row level security on, no access for the public API roles).
// Reads DATABASE_URL (and DATABASE_CA_CERT) from the environment or .env.

const { settings, database } = await import("../src/server/runtime.ts");
const { MIGRATIONS } = await import("../src/server/schema.ts");

const s = settings();
const target = s.databaseUrl ? s.databaseUrl.replace(/\/\/([^:@/]+):[^@]*@/, "//$1:***@") : "sqlite:claimbot.db (default)";
console.log(`Database: ${target}`);

try {
  const db = await database(); // opening it runs the migrations and the lock-down
  const done = new Map(
    (await db.all("SELECT version, applied_at FROM schema_migrations ORDER BY version")).map((r) => [
      Number(r.version),
      Number(r.applied_at),
    ]),
  );
  for (const m of MIGRATIONS) {
    const at = done.get(m.version);
    console.log(
      `  ${at ? "✔" : "✖"} ${String(m.version).padStart(3)}  ${m.name}${at ? `  (applied ${new Date(at).toISOString()})` : ""}`,
    );
  }
  console.log(
    `Schema version ${Math.max(0, ...done.keys())} of ${MIGRATIONS.length}${db.dialect === "postgres" ? "; Supabase lock-down applied" : ""}.`,
  );
  await db.close();
  process.exit(done.size === MIGRATIONS.length ? 0 : 1);
} catch (error) {
  console.error("Migration failed:", error instanceof Error ? error.message : error);
  process.exit(1);
}
