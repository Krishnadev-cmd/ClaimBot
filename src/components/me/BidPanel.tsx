"use client";

// "Claim this issue" from the dashboard: pick how long you need, add a pitch, see what the
// offer would score before you send it. The preview is the real scoring code on the server,
// so what you see is what the round will compute (unless your trust or load changes first).

import { useEffect, useState } from "react";
import type { BidPreview } from "@/lib/api";
import { useAction } from "@/lib/useAction";
import { Icon } from "../ui/Icon";

const PRESETS = [
  { hours: 24, label: "1 day" },
  { hours: 48, label: "2 days" },
  { hours: 72, label: "3 days" },
  { hours: 168, label: "1 week" },
];

const fmt = (h: number) => (h < 24 ? `${h}h` : h % 24 === 0 ? `${h / 24}d` : `${Math.round((h / 24) * 10) / 10}d`);

export function BidPanel({ issueId, maxHours }: { issueId: number; maxHours: number }) {
  const { run, pending } = useAction();
  const [hours, setHours] = useState(72);
  const [custom, setCustom] = useState(false);
  const [pitch, setPitch] = useState("");
  const [preview, setPreview] = useState<BidPreview | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Ask the server what this offer scores. A short pause first, so typing a custom number
  // does not send a request per keystroke.
  useEffect(() => {
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/me/bid/preview?issue=${issueId}&hours=${hours}`, { signal: ctl.signal });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail ?? "preview failed");
        setPreview(data);
        setError(null);
      } catch (e) {
        if (!ctl.signal.aborted) setError(e instanceof Error ? e.message : String(e));
      }
    }, 150);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [issueId, hours]);

  if (preview?.already_bid) {
    return (
      <p className="flex items-center gap-2 text-sm text-success">
        <Icon name="check-circle" /> Your offer is in. It stays sealed until the round closes.
      </p>
    );
  }

  const invalid = !Number.isFinite(hours) || hours < 1 || hours > maxHours;

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (invalid) return;
        void run("/api/me/bid", { issueId, hours, pitch }, `Offer placed: ${fmt(hours)}`).then(
          (ok) => ok && setPreview((p) => p && { ...p, already_bid: true, can_bid: false }),
        );
      }}
    >
      <fieldset>
        <legend className="mb-2 text-xs text-muted">How long do you need for a pull request?</legend>
        <div className="grid grid-cols-4 gap-1">
          {PRESETS.map((p) => (
            <button
              key={p.hours}
              type="button"
              aria-pressed={!custom && hours === p.hours}
              onClick={() => (setCustom(false), setHours(p.hours))}
              className={`h-8 rounded-md border text-xs font-semibold transition-colors duration-150 ${
                !custom && hours === p.hours ? "border-accent-em bg-accent-muted text-accent" : "border-line hover:bg-hover"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <label className="mt-2 flex items-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={custom} onChange={(e) => setCustom(e.target.checked)} className="accent-[var(--bg-accent-em)]" />
          Another amount
        </label>
        {custom && (
          <div className="mt-2 flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={maxHours}
              className="input w-24"
              value={Number.isFinite(hours) ? hours : ""}
              onChange={(e) => setHours(Number(e.target.value))}
              aria-label="Hours"
            />
            <span className="text-xs text-muted">hours, at most {maxHours}</span>
          </div>
        )}
      </fieldset>

      <label className="block">
        <span className="mb-1 block text-xs text-muted">Pitch (optional)</span>
        <textarea
          className="input min-h-16 resize-y text-sm"
          maxLength={280}
          placeholder="Why you? For example: I wrote the date utilities"
          value={pitch}
          onChange={(e) => setPitch(e.target.value)}
        />
      </label>

      {/* Score preview */}
      <div className="rounded-md border border-line bg-subtle p-3" aria-live="polite">
        {preview ? (
          <>
            <p className="flex items-baseline justify-between text-xs text-muted">
              Your offer would score
              <span className={`font-mono text-lg font-semibold ${preview.eligible ? "text-fg" : "text-danger"}`}>
                {preview.total.toFixed(2)}
              </span>
            </p>
            <span className="mt-2 flex h-2 overflow-hidden rounded-full bg-neutral" aria-hidden>
              <span
                className="h-full bg-success transition-[width] duration-200 ease-(--ease-out)"
                style={{ width: `${preview.trust * preview.weights.trust * 100}%` }}
              />
              <span
                className="h-full bg-accent transition-[width] duration-200 ease-(--ease-out)"
                style={{ width: `${preview.speed * preview.weights.speed * 100}%` }}
              />
              <span
                className="h-full bg-done transition-[width] duration-200 ease-(--ease-out)"
                style={{ width: `${preview.load * preview.weights.load * 100}%` }}
              />
            </span>
            <dl className="mt-2 grid grid-cols-3 text-xs">
              {[
                ["Trust", preview.trust, "bg-success"],
                ["Speed", preview.speed, "bg-accent"],
                ["Load", preview.load, "bg-done"],
              ].map(([k, v, c]) => (
                <div key={String(k)}>
                  <dt className="flex items-center gap-1 text-muted">
                    <span className={`size-2 rounded-full ${c}`} />
                    {k}
                  </dt>
                  <dd className="font-mono">{Number(v).toFixed(2)}</dd>
                </div>
              ))}
            </dl>
            {!preview.eligible && <p className="mt-2 text-xs text-danger">Not eligible: {preview.note}.</p>}
            {preview.eligible && preview.alternatives.some((a) => a.total > preview.total) && (
              <p className="mt-2 text-xs text-muted">
                A shorter promise scores higher:{" "}
                {preview.alternatives
                  .filter((a) => a.total > preview.total)
                  .slice(0, 2)
                  .map((a) => `${fmt(a.hours)} scores ${a.total.toFixed(2)}`)
                  .join(", ")}
                . Only promise what you can keep.
              </p>
            )}
          </>
        ) : (
          <div className="space-y-2" aria-label="Loading the preview">
            <span className="skeleton block h-4 w-40" />
            <span className="skeleton block h-2 w-full" />
          </div>
        )}
        {error && <p className="mt-2 text-xs text-danger">{error}</p>}
      </div>

      <button className="btn btn-primary w-full" disabled={pending || invalid || (preview !== null && !preview.can_bid)}>
        <Icon name="trophy" />
        {pending ? "Placing your offer…" : `Claim for ${fmt(hours)}`}
      </button>
      <p className="text-xs text-muted">Posted to GitHub for you. Offers stay sealed until the round closes.</p>
    </form>
  );
}
