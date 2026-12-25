// Everything ClaimBot ever does to GitHub, behind one small interface.
//
//     LiveGitHub  real REST calls with the bot account's token
//     FakeGitHub  remembers every call in a list (simulate mode and the tests)
//
// The rules only know the interface, so they cannot tell which one they have.

import type { GitHubCall } from "../../lib/types.ts";

export interface GitHubClient {
  comment(repo: string, number: number, body: string): Promise<void>;
  assign(repo: string, number: number, login: string): Promise<void>;
  unassign(repo: string, number: number, login: string): Promise<void>;
  addLabel(repo: string, number: number, label: string): Promise<void>;
  removeLabel(repo: string, number: number, label: string): Promise<void>;
  isCollaborator(repo: string, login: string): Promise<boolean>;
}

/** GitHub did not do what we asked. `permanent`: trying again cannot help. */
export class GitHubError extends Error {
  permanent: boolean;
  retryAfterMs: number;
  constructor(message: string, permanent: boolean, retryAfterMs = 0) {
    super(message);
    this.permanent = permanent;
    this.retryAfterMs = retryAfterMs;
  }
}

/** Is this answer worth another try? Rate limits (which GitHub sends as 403 or 429), a token
 *  the admin can renew (401) and GitHub's own trouble (5xx) are; a refusal (4xx) is not. */
async function errorFrom(res: Response): Promise<GitHubError> {
  const text = (await res.text().catch(() => "")).slice(0, 300);
  const limited = res.status === 429 || (res.status === 403 && (res.headers.has("retry-after") || res.headers.get("x-ratelimit-remaining") === "0" || /rate limit/i.test(text)));
  let wait = Number(res.headers.get("retry-after") ?? 0) * 1000;
  if (limited && !wait) wait = Number(res.headers.get("x-ratelimit-reset") ?? 0) * 1000 - Date.now();
  const retry = limited || res.status === 401 || res.status === 408 || res.status >= 500;
  return new GitHubError(`GitHub answered ${res.status}: ${text}`, !retry, Math.min(Math.max(wait || 0, 0), 3_600_000));
}

export class LiveGitHub implements GitHubClient {
  private token: string;
  private apiUrl: string;

  constructor(token: string, apiUrl = "https://api.github.com") {
    this.token = token;
    this.apiUrl = apiUrl;
  }

  private request(method: string, path: string, body?: unknown): Promise<Response> {
    return fetch(`${this.apiUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "ClaimBot",
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  }

  /** Throws a GitHubError when GitHub refuses. The outbox (outbox.ts) calls this after the
   *  board change is committed, and decides whether to try again. */
  private async call(method: string, path: string, body?: unknown): Promise<Response> {
    const res = await this.request(method, path, body);
    if (!res.ok && !(res.status === 404 && method === "DELETE")) throw await errorFrom(res); // already gone is fine
    return res;
  }

  async comment(repo: string, number: number, body: string) {
    await this.call("POST", `/repos/${repo}/issues/${number}/comments`, { body });
  }
  /** GitHub answers 201 even when it ignores someone who may not be assigned, so look. */
  async assign(repo: string, number: number, login: string) {
    const res = await this.call("POST", `/repos/${repo}/issues/${number}/assignees`, { assignees: [login] });
    const { assignees } = (await res.json().catch(() => ({}))) as { assignees?: { login: string }[] };
    if (Array.isArray(assignees) && !assignees.some((a) => a.login.toLowerCase() === login.toLowerCase())) {
      throw new GitHubError(`GitHub did not assign @${login}: they must have commented on the issue or have access to the repository`, true);
    }
  }
  async unassign(repo: string, number: number, login: string) {
    await this.call("DELETE", `/repos/${repo}/issues/${number}/assignees`, { assignees: [login] });
  }
  async addLabel(repo: string, number: number, label: string) {
    await this.call("POST", `/repos/${repo}/issues/${number}/labels`, { labels: [label] });
  }
  async removeLabel(repo: string, number: number, label: string) {
    // Labels like "claimbot: in progress" contain spaces, so encode them for the URL.
    await this.call("DELETE", `/repos/${repo}/issues/${number}/labels/${encodeURIComponent(label)}`);
  }

  /** GitHub answers 204 for a collaborator and 404 for anyone else. Any other answer throws:
   *  an outage must not turn a collaborator away. */
  async isCollaborator(repo: string, login: string): Promise<boolean> {
    const res = await this.request("GET", `/repos/${repo}/collaborators/${encodeURIComponent(login)}`);
    if (res.status === 204) return true;
    if (res.status === 404) return false;
    throw await errorFrom(res);
  }
}

/** Remembers what it was asked to do; the GitHub log page shows the list.
 *  `outsiders` lets the simulator pretend some people are not collaborators. */
export class FakeGitHub implements GitHubClient {
  calls: GitHubCall[];
  outsiders: Set<string>;

  constructor(calls: GitHubCall[] = [], outsiders = new Set<string>()) {
    this.calls = calls;
    this.outsiders = outsiders;
  }

  private record(call: GitHubCall): Promise<void> {
    this.calls.push(call);
    return Promise.resolve();
  }

  comment(repo: string, number: number, body: string) {
    return this.record({ action: "comment", repo, number, body });
  }
  assign(repo: string, number: number, login: string) {
    return this.record({ action: "assign", repo, number, login });
  }
  unassign(repo: string, number: number, login: string) {
    return this.record({ action: "unassign", repo, number, login });
  }
  addLabel(repo: string, number: number, label: string) {
    return this.record({ action: "add_label", repo, number, label });
  }
  removeLabel(repo: string, number: number, label: string) {
    return this.record({ action: "remove_label", repo, number, label });
  }
  async isCollaborator(_repo: string, login: string) {
    return !this.outsiders.has(login.toLowerCase());
  }
}
