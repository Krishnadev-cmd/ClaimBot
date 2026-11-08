// Offers for the current round, ranked by score, with each part of the score drawn as a
// stacked bar (trust, speed, load), so the reason for the winner is visible at a glance.

import Link from "next/link";
import type { Bid } from "@/lib/api";
import { promise } from "@/lib/format";
import { Icon } from "../ui/Icon";
import { Avatar } from "../ui/primitives";

export function Offers({ bids, round, open, weights }: { bids: Bid[]; round: number; open: boolean; weights: [number, number, number] }) {
  const current = bids.filter((b) => b.round === round).sort((a, b) => (b.total ?? -1) - (a.total ?? -1));
  if (current.length === 0) {
    return (
      <p className="text-xs text-muted">{open ? "No offers yet. Comment /claim with how long you need." : "No offers in this round."}</p>
    );
  }
  const [wt, ws, wl] = weights;
  return (
    <ol className="space-y-2">
      {current.map((b) => (
        <li key={b.id}>
          <div className="flex items-center gap-2 text-sm">
            <Avatar login={b.login} size="sm" />
            <Link href={`/contributors/${b.login}`} className="font-semibold hover:text-accent">
              {b.login}
            </Link>
            {b.won && (
              <span className="label tone-green px-1 text-xs">
                <Icon name="trophy" className="size-3" />
                won
              </span>
            )}
            {b.eligible === false && (
              <span className="label tone-gray px-1 text-xs" title={b.note}>
                ineligible
              </span>
            )}
            <span className="ml-auto text-xs text-muted">{promise(b.promised_hours)}</span>
            <span className="w-9 text-right font-mono text-xs font-semibold tabular-nums">
              {b.total == null ? (open ? "sealed" : "–") : b.total.toFixed(2)}
            </span>
          </div>
          {b.total != null && b.trust != null && b.speed != null && b.load != null && (
            <span
              className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-neutral"
              title={`trust ${b.trust.toFixed(2)} · speed ${b.speed.toFixed(2)} · load ${b.load.toFixed(2)}`}
            >
              <span className="h-full bg-success" style={{ width: `${b.trust * wt * 100}%` }} />
              <span className="h-full bg-accent" style={{ width: `${b.speed * ws * 100}%` }} />
              <span className="h-full bg-done" style={{ width: `${b.load * wl * 100}%` }} />
            </span>
          )}
          {b.pitch && <p className="mt-1 line-clamp-2 text-xs text-muted">“{b.pitch}”</p>}
        </li>
      ))}
      {current.some((b) => b.total != null) && (
        <li className="flex gap-3 pt-1 text-xs text-muted">
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-success" />
            trust
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-accent" />
            speed
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-done" />
            load
          </span>
        </li>
      )}
    </ol>
  );
}
