// DELETE /api/admin/connection -> forget the stored GitHub token (ClaimBot stops acting on GitHub).
import { dropConnection } from "@/server/auth";
import { adminOnly, json } from "@/server/http";
import { database } from "@/server/runtime";

export function DELETE(request: Request) {
  return adminOnly(request, async () => {
    await dropConnection(await database());
    return json({ ok: true });
  });
}
