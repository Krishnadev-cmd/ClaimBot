// The door GitHub knocks on (POST /api/webhooks/github), without the HTTP plumbing.
// The route file only reads the request and calls this, so the tests can call it too.
//
// GitHub gives up after 10 seconds and never sends a failed delivery again by itself. So an
// event is saved first (webhook_deliveries), then handled. If handling fails, the agent's
// routine picks it up later (drainInbox).

import { isDuplicateKeyError } from "../db.ts";
import { database, now, run, settings, write } from "../runtime.ts";
import { retryDelay } from "./outbox.ts";
import { dispatch, essentials, verifySignature, type Payload } from "./webhooks.ts";

export type Delivery = {
  event: string; // X-GitHub-Event
  deliveryId: string; // X-GitHub-Delivery
  signature: string | null; // X-Hub-Signature-256
  rawBody: string; // the exact bytes GitHub signed
};
export type Answer = { status: number; body: Record<string, unknown> };

const CLAIM_MS = 60_000; // while one process handles a delivery, others leave it alone
const MAX_ATTEMPTS = 12;

/** Check and save one delivery, then handle it. With `later`, handling is handed over (the
 *  route runs it after the response), so GitHub always gets its answer quickly. */
export async function receiveWebhook(d: Delivery, later?: (work: () => Promise<unknown>) => void): Promise<Answer> {
  // The signature covers the RAW body, so check it before parsing anything.
  const s = settings();
  // Without a secret anyone could post fake events, so production refuses to run that way.
  if (s.appEnv === "production" && !s.githubWebhookSecret) {
    return { status: 503, body: { detail: "GITHUB_WEBHOOK_SECRET must be set in production" } };
  }
  if (!verifySignature(s.githubWebhookSecret, d.rawBody, d.signature)) {
    return { status: 401, body: { detail: "bad signature" } };
  }
  if (d.event === "ping") return { status: 200, body: { ok: true, result: "pong" } };
  if (!d.deliveryId.trim() || d.deliveryId.length > 100) return { status: 400, body: { detail: "X-GitHub-Delivery is required" } };

  let payload: Payload;
  try {
    payload = JSON.parse(d.rawBody || "{}") as Payload;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return { status: 400, body: { detail: "body must be a JSON object" } };
    }
  } catch {
    return { status: 400, body: { detail: "body is not JSON" } };
  }

  // The delivery id is the primary key, so a repeated delivery stops right here.
  try {
    await write((sql) =>
      sql.run(
        "INSERT INTO webhook_deliveries (id, event, received_at, state, payload, attempts, next_attempt_at) VALUES (?, ?, ?, 'pending', ?, 1, ?)",
        [d.deliveryId, d.event.slice(0, 50), now(), JSON.stringify(essentials(payload)), now() + CLAIM_MS],
      ),
    );
  } catch (error) {
    if (isDuplicateKeyError(error)) return { status: 200, body: { ok: true, result: "duplicate delivery, ignored" } };
    throw error;
  }

  if (later) {
    later(() => processDelivery(d.deliveryId, 1));
    return { status: 202, body: { ok: true, result: "accepted" } };
  }
  const result = await processDelivery(d.deliveryId, 1);
  return result === null
    ? { status: 202, body: { ok: true, result: "saved, will be retried" } }
    : { status: 200, body: { ok: true, result } };
}

/** Handle one saved delivery. The board change and "done" commit together, so it counts
 *  exactly once. Returns what happened, or null if it failed and stays saved. */
async function processDelivery(id: string, attempts: number): Promise<string | null> {
  try {
    const result = await run(async (bot) => {
      const sql = bot.store.sql;
      const row = (
        await sql.all<{ event: string; payload: string }>("SELECT event, payload FROM webhook_deliveries WHERE id = ? AND state = 'pending'", [id])
      )[0];
      if (!row) return "already handled";
      const outcome = await dispatch(bot, row.event, JSON.parse(row.payload) as Payload);
      await sql.run("UPDATE webhook_deliveries SET state = 'done', payload = NULL, last_error = NULL WHERE id = ?", [id]);
      return `${row.event} -> ${outcome}`;
    });
    console.log(`webhook ${result}`);
    return result.replace(/^\S+ -> /, "");
  } catch (error) {
    const failed = attempts >= MAX_ATTEMPTS;
    console.error(`webhook ${id} ${failed ? "failed for good" : `failed, attempt ${attempts}`}:`, error);
    await write((sql) =>
      sql.run("UPDATE webhook_deliveries SET state = ?, next_attempt_at = ?, last_error = ? WHERE id = ? AND state = 'pending'", [
        failed ? "failed" : "pending",
        now() + retryDelay(attempts),
        String(error instanceof Error ? error.message : error).slice(0, 500),
        id,
      ]),
    ).catch((e) => console.error("could not record the webhook failure:", e)); // the claim runs out, so it is retried anyway
    return null;
  }
}

/** Handle saved deliveries that failed or were interrupted, oldest first. */
export async function drainInbox(stopAt: number): Promise<void> {
  const db = await database();
  const due = await db.all<{ id: string; attempts: number; next_attempt_at: number }>(
    "SELECT id, attempts, next_attempt_at FROM webhook_deliveries WHERE state = 'pending' AND next_attempt_at <= ? ORDER BY received_at, id LIMIT 100",
    [now()],
  );
  for (const d of due) {
    if (Date.now() >= stopAt) return;
    const attempts = Number(d.attempts) + 1;
    const { changes } = await write((sql) =>
      sql.run("UPDATE webhook_deliveries SET attempts = ?, next_attempt_at = ? WHERE id = ? AND state = 'pending' AND next_attempt_at = ?", [
        attempts,
        now() + CLAIM_MS,
        d.id,
        d.next_attempt_at,
      ]),
    );
    if (changes) await processDelivery(d.id, attempts);
  }
}
