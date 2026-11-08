// POST /api/auth/logout -> forget the session.
import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/server/session";

export function POST() {
  return clearSessionCookie(NextResponse.json({ ok: true }));
}
