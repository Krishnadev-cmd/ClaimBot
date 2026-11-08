// POST /api/sim/issues { title, body?, assignee? } -> label a new issue. Returns its id.
// With an assignee, ClaimBot adopts them (the issue was assigned before ClaimBot arrived).
import { body, json, simulateOnly } from "@/server/http";
import { newIssue } from "@/server/sim";

export function POST(request: Request) {
  return simulateOnly(async () => {
    const b = await body<{ title?: string; body?: string; assignee?: string | null }>(request);
    return json(await newIssue(String(b.title ?? ""), String(b.body ?? ""), b.assignee || undefined));
  });
}
