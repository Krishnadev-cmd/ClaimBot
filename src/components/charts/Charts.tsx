// Small charts, all SVG and server-rendered. They are static: these pages are opened many
// times a day, so nothing draws itself on arrival.
//   TrustRing     trust as a ring (0.5, where everyone starts, is marked)
//   TrustLine     trust over time
//   DeadlineBar   how much of the holder's time is used

import type { ContributorDetail } from "@/lib/api";

const trustTone = (v: number) =>
  v >= 0.7 ? "var(--fg-success)" : v >= 0.45 ? "var(--fg-accent)" : v >= 0.3 ? "var(--fg-attention)" : "var(--fg-danger)";

export function TrustRing({ value, size = 128, label = "trust" }: { value: number; size?: number; label?: string }) {
  const r = 52;
  const len = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <figure className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120" className="size-full -rotate-90" role="img" aria-label={`${label} ${v.toFixed(2)} of 1`}>
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--bg-neutral)" strokeWidth="9" />
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          stroke={trustTone(v)}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={len}
          strokeDashoffset={len * (1 - v)}
        />
        {/* 0.5, where everyone starts: halfway round, which is the left in the rotated svg. */}
        <circle cx={60 - r} cy="60" r="2.2" fill="var(--fg-muted)" />
      </svg>
      {/* The text must fit inside the ring's hole (about 79% of the size), so it scales with
          the ring: 24px only on large rings, and the label hides on small ones. */}
      <figcaption className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={`font-semibold tabular-nums ${size >= 112 ? "text-2xl" : size >= 80 ? "text-xl" : "text-sm"}`}>
          {v.toFixed(2)}
        </span>
        {size >= 80 && <span className="text-xs text-muted">{label}</span>}
      </figcaption>
    </figure>
  );
}

export function TrustLine({ history, height = 80 }: { history: ContributorDetail["history"]; height?: number }) {
  const values = history.length ? [history[0].before, ...history.map((h) => h.after)] : [0.5, 0.5];
  const W = 300;
  const H = height;
  const pad = 6;
  const x = (i: number) => pad + (i * (W - 2 * pad)) / Math.max(1, values.length - 1);
  const y = (v: number) => H - pad - v * (H - 2 * pad);
  const d = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const last = values[values.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height }} role="img" aria-label="Trust over time">
      <defs>
        <linearGradient id="trust-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={trustTone(last)} stopOpacity="0.25" />
          <stop offset="1" stopColor={trustTone(last)} stopOpacity="0" />
        </linearGradient>
      </defs>
      <line x1={pad} x2={W - pad} y1={y(0.5)} y2={y(0.5)} stroke="var(--border-default)" strokeDasharray="3 4" />
      <path d={`${d} L${x(values.length - 1)},${H - pad} L${x(0)},${H - pad} Z`} fill="url(#trust-fill)" />
      <path d={d} fill="none" stroke={trustTone(last)} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" pathLength={1} />
      {values.map((v, i) => (
        <circle key={i} cx={x(i)} cy={y(v)} r="3" fill="var(--bg-default)" stroke={trustTone(v)} strokeWidth="1.5" />
      ))}
    </svg>
  );
}

export function DeadlineBar({ from, to, now }: { from: string; to: string; now: string }) {
  const start = new Date(from).getTime();
  const end = new Date(to).getTime();
  const used = Math.max(0, Math.min(1, (new Date(now).getTime() - start) / Math.max(1, end - start)));
  const color = used >= 1 ? "bg-danger" : used > 0.75 ? "bg-severe" : "bg-success";
  return (
    <span
      className="block h-1.5 overflow-hidden rounded-full bg-neutral"
      role="progressbar"
      aria-valuenow={Math.round(used * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label="Time used"
    >
      <span className={` block h-full rounded-full ${color}`} style={{ width: `${Math.max(3, used * 100)}%` }} />
    </span>
  );
}
