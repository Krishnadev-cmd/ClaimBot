// The door GitHub knocks on (POST /api/webhooks/github), without the HTTP plumbing.
// The route file only reads the request and calls this, so the tests can call it too.

import { isDuplicateKeyError } from "../db.ts";
import { run, settings } from "../runtime.ts";
import { dispatch, verifySignature, type Payload } from "./webhooks.ts";

export type Delivery = {
  event: string; // X-GitHub-Event
  deliveryId: string; // X-GitHub-Delivery
  signature: string | null; // X-Hub-Signature-256
  rawBody: string; // the exact bytes GitHub signed
};

class DuplicateDelivery extends Error {}

export async function receiveWebhook(d: Delivery): Promise<{ status: number; body: Record<string, unknown> }> {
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
  if (!d.deliveryId.trim()) return { status: 400, body: { detail: "X-GitHub-Delivery is required" } };

  let payload: Payload;
  try {
    payload = JSON.parse(d.rawBody || "{}") as Payload;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return { status: 400, body: { detail: "body must be a JSON object" } };
    }
  } catch {
    return { status: 400, body: { detail: "body is not JSON" } };
  }

  try {
    const result = await run(async (bot) => {
      if (d.deliveryId) {
        // Insert the delivery id first: a retried delivery fails right here, on the unique
        // key, before it can place the same bid twice. It is all one transaction.
        try {
          await bot.store.sql.run("INSERT INTO webhook_deliveries (id, event, received_at) VALUES (?, ?, ?)", [
            d.deliveryId,
            d.event,
            bot.now(),
          ]);
        } catch (error) {
          if (isDuplicateKeyError(error)) throw new DuplicateDelivery();
          throw error;
        }
      }
      return dispatch(bot, d.event, payload);
    });
    console.log(`webhook ${d.event}/${payload.action ?? ""} -> ${result}`);
    return { status: 200, body: { ok: true, result } };
  } catch (error) {
    if (error instanceof DuplicateDelivery) return { status: 200, body: { ok: true, result: "duplicate delivery, ignored" } };
    throw error;
  }
}
