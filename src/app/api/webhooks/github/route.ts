// POST /api/webhooks/github -> where GitHub sends issue, comment and pull request events.
// All the work is in src/server/github/receive.ts; this file only reads the request.
// Rate limited per sender address, so junk floods are cut off before any signature work.
import { after } from "next/server";
import { handle, json, limited } from "@/server/http";
import { receiveWebhook } from "@/server/github/receive";
import { WEBHOOK_LIMIT } from "@/server/ratelimit";
import { nudge } from "@/server/runtime";

export const maxDuration = 60;

export function POST(request: Request) {
  const tooMany = limited(request, "webhook", WEBHOOK_LIMIT);
  if (tooMany) return tooMany;
  return handle(async () => {
    const { status, body } = await receiveWebhook(
      {
        event: request.headers.get("x-github-event") ?? "",
        deliveryId: request.headers.get("x-github-delivery") ?? "",
        signature: request.headers.get("x-hub-signature-256"),
        rawBody: await request.text(), // the exact bytes, for the signature check
      },
      // Saved, so answer GitHub now and do the work after the response.
      (work) =>
        after(async () => {
          await work();
          await nudge();
        }),
    );
    return json(body, status);
  });
}
