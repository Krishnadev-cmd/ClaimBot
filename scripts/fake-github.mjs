// Loaded into the server under test (node --import). Answers for GitHub, so the production
// build can run in production mode without the internet. FAKE_GITHUB_DIR holds the switch
// ("down" exists = GitHub is out) and the log of what was asked.
import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const dir = process.env.FAKE_GITHUB_DIR;
const real = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (["127.0.0.1", "localhost"].includes(url.hostname)) return real(input, init);
  const body = init.body ? JSON.parse(String(init.body)) : {};
  if (url.hostname === "github.com") {
    const admin = body.code === "admin-code";
    return Response.json({ access_token: admin ? "admin-token" : "member-token", scope: admin ? "repo,admin:repo_hook,read:user" : "read:user" });
  }
  if (url.hostname !== "api.github.com") throw new Error(`unexpected request to ${url.hostname}`);
  if (url.pathname === "/user") {
    const admin = String(new Headers(init.headers).get("authorization")).includes("admin-token");
    return Response.json({ login: admin ? "boss" : "ann", name: admin ? "Boss" : "Ann", avatar_url: null });
  }
  if (existsSync(join(dir, "down"))) return new Response("down", { status: 503 });
  appendFileSync(join(dir, "log"), `${init.method ?? "GET"} ${url.pathname} ${JSON.stringify(body)}\n`);
  return Response.json(url.pathname.endsWith("/assignees") ? { assignees: (body.assignees ?? []).map((login) => ({ login })) } : { id: 1 });
};
