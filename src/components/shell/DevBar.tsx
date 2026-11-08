"use client";

// Development only: the simulated clock and the simulator's controls, in one thin strip
// under the header. Left: what time it is. Middle: move time. Right: new issue, reset, demo.

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { SimState } from "@/lib/api";
import { useAction } from "@/lib/useAction";
import { Icon } from "../ui/Icon";

const STEPS = [
  { hours: 1, label: "1h" },
  { hours: 6, label: "6h" },
  { hours: 24, label: "1d" },
  { hours: 48, label: "2d" },
];

function clock(at: string) {
  const d = new Date(at);
  return {
    date: d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }),
    time: d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }),
  };
}

export function DevBar({ state }: { state: SimState }) {
  const { run, pending } = useAction();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState("");
  const { date, time } = clock(state.now);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const id = await run<number>("/api/sim/issues", { title, body: "", assignee: assignee || null }, `Labelled “${title}”`);
    if (id) {
      setOpen(false);
      setTitle("");
      setAssignee("");
      router.push(`/issues/${id}`);
    }
  }

  return (
    <div className="relative border-b border-line bg-subtle">
      <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-1 text-xs sm:px-6 lg:px-8">
        <span className="label">
          <Icon name="hourglass" className="size-3 text-muted" />
          Development
        </span>
        <span key={state.now} className="font-mono text-fg tabular-nums">
          {date} · {time} UTC
        </span>
        {state.offset_hours > 0 && <span className="text-muted">+{state.offset_hours}h ahead of real time</span>}

        <div className="flex items-center gap-1">
          <span className="text-muted">Advance</span>
          <div role="group" aria-label="Advance the clock" className="flex overflow-hidden rounded-md border border-line bg-canvas">
            {STEPS.map((s, i) => (
              <button
                key={s.hours}
                type="button"
                disabled={pending}
                onClick={() => run("/api/sim/advance", { hours: s.hours }, `Clock moved ${s.label}`)}
                className={`px-2 py-0.5 font-mono text-xs transition-colors hover:bg-hover active:bg-neutral disabled:opacity-50 ${i ? "border-l border-line" : ""}`}
              >
                +{s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            className={`btn btn-sm btn-invisible ${open ? "bg-hover text-fg" : ""}`}
            disabled={pending}
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
          >
            <Icon name="plus" className={`size-3.5 transition-transform duration-200 ${open ? "rotate-45" : ""}`} />
            New issue
          </button>
          <button
            type="button"
            className="btn btn-sm btn-invisible"
            disabled={pending}
            onClick={() => run("/api/sim/reset", undefined, "Simulator reset")}
          >
            <Icon name="reset" className="size-3.5" />
            Reset
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={pending}
            onClick={() => run("/api/sim/story", undefined, "Demo story loaded").then(() => router.push("/board"))}
          >
            <Icon name="play" className="size-3.5" />
            Load demo story
          </button>
        </div>
      </div>

      {open && (
        <form onSubmit={create} className="mx-auto flex max-w-[1280px] flex-wrap gap-2 px-4 pb-2 sm:px-6 lg:px-8">
          <input
            className="input h-7 min-w-56 flex-[2]"
            placeholder="Issue title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            autoFocus
          />
          <select
            className="input h-7 w-auto flex-1 py-0"
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
            aria-label="Assigned already?"
          >
            <option value="">Open bidding</option>
            {state.people.map((p) => (
              <option key={p} value={p}>
                Already assigned to {p}
              </option>
            ))}
          </select>
          <button className="btn btn-sm btn-primary" disabled={pending || !title.trim()}>
            Add “help wanted”
          </button>
        </form>
      )}

      <span
        aria-hidden
        className={`pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden transition-opacity ${pending ? "opacity-100" : "opacity-0"}`}
      >
        <span className="progress block h-full w-1/3 bg-accent-em" />
      </span>
    </div>
  );
}
