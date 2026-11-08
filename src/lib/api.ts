// What the browser needs to talk to ClaimBot.
//
// Server pages do not use this file for data: they call the functions in
// src/server/queries.ts directly. Client components (the simulator buttons) use `post()`
// to call the routes under /api on this same app, then refresh the page.

export type * from "./types";

/** POST to one of this app's API routes. Throws the server's error message. */
export async function post<T = unknown>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    throw new Error(detail?.detail ?? `POST ${path} failed with ${res.status}`);
  }
  return res.json() as Promise<T>;
}
