"use client";

// Small interactive pieces for "Your work" and the issue page:
//   CheckinReply   answer the agent in one click
//   WatchButton    hear when an issue opens for bids
//   AwayCard       announce a break
//   CopyText       a value with a copy button (badge markdown, calendar link)

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Away } from "@/lib/api";
import { useAction } from "@/lib/useAction";
import { CopyButton, toast } from "../ui/client";
import { Icon, type IconName } from "../ui/Icon";

// --- Check-in replies --------------------------------------------------------------------------
const REPLIES: { kind: string; label: string; icon: IconName; tone: string; done: string }[] = [
  {
    kind: "working",
    label: "Working on it",
    icon: "check-circle",
    tone: "hover:border-success hover:text-success",
    done: "Told the agent you are working on it",
  },
  {
    kind: "stuck",
    label: "I'm stuck",
    icon: "alert",
    tone: "hover:border-attention hover:text-attention",
    done: "Told the agent you are stuck",
  },
  {
    kind: "more_time",
    label: "Need 2 more days",
    icon: "hourglass",
    tone: "hover:border-accent hover:text-accent",
    done: "Asked for 2 more days",
  },
];

export function CheckinReply({ issueId, waiting }: { issueId: number; waiting: boolean }) {
  const { run, pending } = useAction();
  const [confirmHandBack, setConfirmHandBack] = useState(false);
  const [note, setNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const send = (kind: string, done: string) => run("/api/me/reply", { issueId, kind, note }, done).then(() => setNote(""));

  return (
    <div className={`rounded-md border p-3 ${waiting ? "tone-orange border-(--t-bd) bg-(--t-bg)" : "border-line bg-subtle"}`}>
      <p className="mb-2 flex items-center gap-2 text-xs font-semibold">
        <Icon name="comment" className={waiting ? "text-severe" : "text-muted"} />
        {waiting ? "The agent is waiting for your answer" : "Give the agent an update"}
      </p>
      <div className="flex flex-wrap gap-2">
        {REPLIES.map((r) => (
          <button
            key={r.kind}
            type="button"
            disabled={pending}
            onClick={() => send(r.kind, r.done)}
            className={`btn btn-sm bg-canvas ${r.tone}`}
          >
            <Icon name={r.icon} className="size-3" />
            {r.label}
          </button>
        ))}
        {confirmHandBack ? (
          <span className="inline-flex items-center gap-1">
            <button
              type="button"
              disabled={pending}
              onClick={() => run("/api/me/reply", { issueId, kind: "hand_back" }, "Handed back")}
              className="btn btn-sm btn-danger"
            >
              Yes, hand it back
            </button>
            <button type="button" onClick={() => setConfirmHandBack(false)} className="btn btn-sm btn-invisible">
              Cancel
            </button>
          </span>
        ) : (
          <button type="button" disabled={pending} onClick={() => setConfirmHandBack(true)} className="btn btn-sm btn-invisible">
            Hand it back
          </button>
        )}
      </div>
      {noteOpen ? (
        <input
          className="input mt-2 h-7 text-xs"
          maxLength={280}
          placeholder="Add a sentence (optional), for example: tests pass, PR tomorrow"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      ) : (
        <button type="button" onClick={() => setNoteOpen(true)} className="mt-2 text-xs text-muted hover:text-accent">
          Add a note
        </button>
      )}
    </div>
  );
}

// --- Watch --------------------------------------------------------------------------------------
export function WatchButton({ issueId, watching, size = "md" }: { issueId: number; watching: boolean; size?: "sm" | "md" }) {
  const { run, pending } = useAction();
  return (
    <button
      type="button"
      aria-pressed={watching}
      disabled={pending}
      onClick={(e) => {
        e.preventDefault();
        void run(
          "/api/me/watch",
          { issueId, on: !watching },
          watching ? "Stopped watching" : "Watching: you will hear when it opens for bids",
        );
      }}
      className={`btn ${size === "sm" ? "btn-sm" : ""} ${watching ? "text-accent" : ""}`}
      title={watching ? "Stop watching" : "Hear when this issue opens for bids"}
    >
      <Icon name="sparkle" className={size === "sm" ? "size-3" : ""} fill={watching} />
      {watching ? "Watching" : "Watch"}
    </button>
  );
}

// --- Away ----------------------------------------------------------------------------------------
const day = (iso: string) => iso.slice(0, 10);
const pretty = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function AwayCard({ periods, today }: { periods: Away[]; today: string }) {
  const { run, pending } = useAction();
  const router = useRouter();
  const [ending, startEnding] = useTransition();
  async function endBreak(active: boolean) {
    const res = await fetch("/api/me/away", { method: "DELETE" });
    toast(res.ok ? (active ? "Welcome back" : "Break cancelled") : "Could not end the break", res.ok ? "default" : "danger");
    startEnding(() => router.refresh());
  }
  const current = periods[0];
  const [from, setFrom] = useState(day(today));
  const [until, setUntil] = useState(day(new Date(new Date(today).getTime() + 7 * 86_400_000).toISOString()));
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);

  if (current && !editing) {
    return (
      <div className={`rounded-md border p-4 ${current.active ? "tone-blue border-(--t-bd) bg-(--t-bg)" : "border-line"}`}>
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Icon name="moon" className="text-accent" />
          {current.active ? "You are away" : "Break planned"}
        </p>
        <p className="mt-1 text-sm text-muted">
          {pretty(current.from)} to {pretty(current.until)}
          {current.note && ` · ${current.note}`}
        </p>
        <p className="mt-2 text-xs text-muted">No new wins and no check ins. Silence during the break costs no trust.</p>
        <div className="mt-3 flex gap-2">
          <button type="button" className="btn btn-sm" disabled={ending} onClick={() => endBreak(current.active)}>
            {current.active ? "I'm back" : "Cancel the break"}
          </button>
          <button type="button" className="btn btn-sm btn-invisible" onClick={() => setEditing(true)}>
            Change dates
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="rounded-md border border-line p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        // Whole days, in UTC like every other time in ClaimBot: from the start of the first
        // day to the end of the last.
        const ok = await run("/api/me/away", { from: `${from}T00:00:00Z`, until: `${until}T23:59:59Z`, note }, "Break saved");
        if (ok) setEditing(false);
      }}
    >
      <p className="flex items-center gap-2 text-sm font-semibold">
        <Icon name="moon" className="text-muted" /> Going away?
      </p>
      <p className="mt-1 text-xs text-muted">Announce it and nobody counts the silence: no new wins, no check ins, no lost trust.</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className="text-xs text-muted">
          From
          <input type="date" className="input mt-1" value={from} min={day(today)} onChange={(e) => setFrom(e.target.value)} required />
        </label>
        <label className="text-xs text-muted">
          Until
          <input type="date" className="input mt-1" value={until} min={from} onChange={(e) => setUntil(e.target.value)} required />
        </label>
      </div>
      <input
        className="input mt-2"
        placeholder="Note (optional), for example: holiday"
        maxLength={200}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="mt-3 flex gap-2">
        <button className="btn btn-sm btn-primary" disabled={pending || until < from}>
          Save break
        </button>
        {editing && (
          <button type="button" className="btn btn-sm btn-invisible" onClick={() => setEditing(false)}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

// --- Copyable text ------------------------------------------------------------------------------------
/** A value people copy: a full link or a line of markdown (built on the server, see siteOrigin). */
export function CopyText({ value, label }: { value: string; label: string }) {
  const shown = value;
  return (
    <div className="flex gap-2">
      <input readOnly value={shown} aria-label={label} className="input font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
      <CopyButton value={shown} label={label} />
    </div>
  );
}
