"use client";

// Development only: act on the issue as anyone, the way GitHub's comment box works.
// Pick who is speaking, write (or tap a suggestion), Comment. Pull request actions live in
// the sidebar's "Development" section (PrActions below). Every button becomes a
// webhook-shaped payload that goes through the real dispatcher.

import { useState } from "react";
import type { Status } from "@/lib/api";
import { useAction } from "@/lib/useAction";
import { Icon } from "../ui/Icon";
import { Avatar } from "../ui/primitives";

const REPLIES = [
  "Going well, should have a PR tomorrow",
  "I'm stuck, the integration tests keep failing",
  "Could I get 2 more days?",
  "Sorry, I can't finish this after all",
  "/unclaim",
];
const CLAIMS = ["/claim 1 day", "/claim 3 days I know this code", "/claim 1 week"];
const WATCHED: Status[] = ["assigned", "in_progress", "blocked", "stalled"];

export function Composer({
  issueId,
  status,
  holder,
  people,
}: {
  issueId: number;
  status: Status;
  holder: string | null;
  people: string[];
}) {
  const { run, pending } = useAction();
  const [who, setWho] = useState(holder ?? people[0]);
  const [text, setText] = useState("");
  const watched = WATCHED.includes(status);
  const suggestions = status === "bidding" ? CLAIMS : watched && who === holder ? REPLIES : [];

  async function send(body = text) {
    if (!body.trim()) return;
    if (await run(`/api/sim/issues/${issueId}/comment`, { login: who, body }, `Commented as ${who}`)) setText("");
  }

  return (
    <div className="flex gap-4">
      <span className="relative z-10 hidden md:block">
        <Avatar login={who} size="lg" />
      </span>
      <form
        onSubmit={(e) => (e.preventDefault(), send())}
        className="min-w-0 flex-1 rounded-md border border-line bg-canvas focus-within:border-accent-em focus-within:shadow-[0_0_0_1px_var(--bg-accent-em)]"
      >
        <div className="flex flex-wrap items-center gap-2 rounded-t-md border-b border-line bg-subtle px-3 py-2 text-sm">
          <span className="font-semibold">Add a comment</span>
          <label className="ml-auto flex items-center gap-2 text-xs text-muted">
            as
            <select className="input h-7 w-auto py-0 text-xs" value={who} onChange={(e) => setWho(e.target.value)}>
              {people.map((p) => (
                <option key={p} value={p}>
                  {p}
                  {p === holder ? " (holder)" : ""}
                </option>
              ))}
            </select>
          </label>
        </div>
        <textarea
          className="block min-h-24 w-full resize-y bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted"
          placeholder={
            status === "bidding"
              ? "/claim 2 days I wrote the date utils"
              : watched && who === holder
                ? "Write anything; the agent will read it…"
                : "Leave a comment"
          }
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && (e.preventDefault(), send())}
        />
        {suggestions.length > 0 && (
          <div className="flex flex-wrap gap-1 px-3 pb-2">
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                disabled={pending}
                onClick={() => send(s)}
                className="rounded-full border border-line px-2 py-0.5 text-xs text-muted transition-colors hover:border-accent-em hover:text-accent disabled:opacity-50"
              >
                {s}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2 border-t border-line px-3 py-2">
          <span className="hidden text-xs text-muted sm:inline">
            <Icon name="sparkle" className="mr-1 inline size-3 align-[-1px]" />
            {watched && who === holder ? "The agent reads the holder's replies" : "Sent as a GitHub webhook"}
          </span>
          {status === "bidding" && (
            <button
              type="button"
              className="ml-auto text-xs text-muted hover:text-danger"
              disabled={pending}
              onClick={() => run(`/api/sim/issues/${issueId}/unlabel`, undefined, "Label removed")}
            >
              Remove the label
            </button>
          )}
          <button className={`btn btn-primary ${status === "bidding" ? "" : "ml-auto"}`} disabled={pending || !text.trim()}>
            Comment
          </button>
        </div>
      </form>
    </div>
  );
}

/** The holder's pull request, in the sidebar. */
export function PrActions({
  issueId,
  status,
  holder,
  prNumber,
}: {
  issueId: number;
  status: Status;
  holder: string;
  prNumber: number | null;
}) {
  const { run, pending } = useAction();
  const pr = (action: string, done: string) => run(`/api/sim/issues/${issueId}/pr`, { action }, done);
  const b = "btn btn-sm w-full justify-start";
  return (
    <div className="flex flex-col gap-1">
      {!prNumber && (
        <>
          <button className={b} disabled={pending} onClick={() => pr("open", `${holder} opened a PR`)}>
            <Icon name="pr" className="text-success" /> Open PR “Fixes #”
          </button>
          <button className={b} disabled={pending} onClick={() => pr("draft", "Draft PR opened")}>
            <Icon name="issue-draft" className="text-muted" /> Open a draft PR
          </button>
        </>
      )}
      {prNumber && status === "in_review" && (
        <>
          <button className={`${b} btn-primary`} disabled={pending} onClick={() => pr("merge", "Pull request merged")}>
            <Icon name="merge" /> Merge pull request
          </button>
          <button className={b} disabled={pending} onClick={() => pr("request_changes", "Changes requested")}>
            <Icon name="comment" className="text-attention" /> Request changes
          </button>
          <button className={`${b} btn-danger`} disabled={pending} onClick={() => pr("close", "PR closed")}>
            <Icon name="x" /> Close without merging
          </button>
        </>
      )}
      {prNumber && status !== "in_review" && (
        <button className={b} disabled={pending} onClick={() => pr("push", "Commits pushed")}>
          <Icon name="arrow-right" className="text-muted" /> Push new commits
        </button>
      )}
    </div>
  );
}
