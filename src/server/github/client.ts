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
      signal: AbortSignal.timeout(20_000),
    });
  }

  /** Log failures instead of throwing.
   *  If a GitHub call threw, the whole database transaction would roll back and the next
   *  tick would post the same comment again: one broken permission would become a comment
   *  every minute. Logging keeps the board moving. */
  private async call(method: string, path: string, body?: unknown): Promise<void> {
    try {
      const res = await this.request(method, path, body);
      if (res.status === 404 && method === "DELETE") return; // already gone is fine
      if (!res.ok) console.error(`github ${method} ${path} failed: ${res.status} ${await res.text()}`);
    } catch (error) {
      console.error(`github ${method} ${path} failed:`, error);
    }
  }

  comment(repo: string, number: number, body: string) {
    return this.call("POST", `/repos/${repo}/issues/${number}/comments`, { body });
  }
  assign(repo: string, number: number, login: string) {
    return this.call("POST", `/repos/${repo}/issues/${number}/assignees`, { assignees: [login] });
  }
  unassign(repo: string, number: number, login: string) {
    return this.call("DELETE", `/repos/${repo}/issues/${number}/assignees`, { assignees: [login] });
  }
  addLabel(repo: string, number: number, label: string) {
    return this.call("POST", `/repos/${repo}/issues/${number}/labels`, { labels: [label] });
  }
  removeLabel(repo: string, number: number, label: string) {
    // Labels like "claimbot: in progress" contain spaces, so encode them for the URL.
    return this.call("DELETE", `/repos/${repo}/issues/${number}/labels/${encodeURIComponent(label)}`);
  }

  /** GitHub answers 204 for a collaborator and 404 for anyone else. */
  async isCollaborator(repo: string, login: string): Promise<boolean> {
    try {
      const res = await this.request("GET", `/repos/${repo}/collaborators/${encodeURIComponent(login)}`);
      return res.status === 204;
    } catch (error) {
      console.error("github collaborator check failed:", error);
      return false;
    }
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
