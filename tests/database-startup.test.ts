import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// This file has its own process and runtime, so it can exercise first-use failure.
process.env.APP_ENV = "development";
process.env.APP_MODE = "simulate";
process.env.DATABASE_URL = "sqlite::memory:";
const { openDatabase } = await import("../src/server/db.ts");
const runtime = await import("../src/server/runtime.ts");

test("failed database initialization releases its pool and a later request can recover", async () => {
  const dir = await mkdtemp(join(tmpdir(), "claimbot-startup-"));
  try {
    const url = `sqlite:${join(dir, "broken.db")}`;
    const fixture = await openDatabase(url);
    await fixture.run("CREATE TABLE schema_migrations (wrong_column INT)");
    await fixture.close();

    runtime.overrideSettings({ databaseUrl: url });
    const first = runtime.database();
    assert.equal(runtime.database(), first, "concurrent callers share one initialization");
    await assert.rejects(first, /version/);

    runtime.overrideSettings({ databaseUrl: "sqlite::memory:" });
    const retry = runtime.database();
    assert.notEqual(retry, first, "failure is not cached for the lifetime of the instance");
    const db = await retry;
    assert.ok((await db.all("SELECT version FROM schema_migrations")).length > 0);
    assert.equal(runtime.database(), retry, "successful initialization stays cached");
    await db.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
