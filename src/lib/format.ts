// Small formatting helpers shared by every page.
// Times are measured against the app's clock (`now` from getHealth()), because in
// simulate mode that clock can be days ahead of your computer's.

import type { Status } from "./api";

export function hoursBetween(from: string | Date, to: string | Date): number {
  return (new Date(to).getTime() - new Date(from).getTime()) / 3_600_000;
}

/** 0.4 -> "24m", 5 -> "5h", 36 -> "1.5d" */
export function duration(hours: number): string {
  const h = Math.abs(hours);
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}m`;
  if (h < 48) return `${Math.round(h)}h`;
  return `${Math.round((h / 24) * 10) / 10}d`;
}

/** For sentences: 24 -> "24 hours", 72 -> "3 days". Short forms like "3d" read badly in prose. */
export function inWords(hours: number): string {
  if (hours < 72) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round((hours / 24) * 10) / 10;
  return `${days} days`;
}

export function ago(at: string, now: string): string {
  const h = hoursBetween(at, now);
  if (h < 1 / 60) return "just now";
  return `${duration(h)} ago`;
}

export function until(at: string, now: string): string {
  const h = hoursBetween(now, at);
  return h >= 0 ? `in ${duration(h)}` : `${duration(h)} ago`;
}

export function dateTime(at: string): string {
  return (
    new Date(at).toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }) + " UTC"
  );
}

export function promise(hours: number): string {
  if (hours < 24) return `${hours}h`;
  const days = Math.round((hours / 24) * 10) / 10;
  return `${days} day${days === 1 ? "" : "s"}`;
}

export const pct = (x: number | null | undefined) => (x == null ? "–" : x.toFixed(2));

/** How each status looks. Tones are Primer state colours (globals.css), and keep GitHub's
 *  meaning: open is green, merged purple, closed-not-planned grey, danger red. */
export const STATUS: Record<Status, { label: string; tone: string; hint: string }> = {
  bidding: { label: "Open for bids", tone: "tone-green", hint: "Collecting sealed /claim offers" },
  assigned: { label: "Assigned", tone: "tone-blue", hint: "Won the round; no progress report yet" },
  in_progress: { label: "In progress", tone: "tone-teal", hint: "The holder told the agent they are working" },
  blocked: { label: "Blocked", tone: "tone-yellow", hint: "The holder is stuck and needs help" },
  stalled: { label: "Stalled", tone: "tone-orange", hint: "No answer to the agent's question" },
  in_review: { label: "In review", tone: "tone-pink", hint: "PR open; the holder's clock is paused" },
  done: { label: "Done", tone: "tone-purple", hint: "PR merged" },
  needs_maintainer: { label: "Needs maintainer", tone: "tone-red", hint: "Too many people failed it" },
  cancelled: { label: "Cancelled", tone: "tone-gray", hint: "Label removed or issue closed" },
};

/** How an assignment ended, as a tone and a short phrase. */
export const OUTCOME: Record<string, { label: string; tone: string }> = {
  on_time: { label: "On time", tone: "tone-green" },
  late: { label: "Late", tone: "tone-yellow" },
  withdrew: { label: "Handed back", tone: "tone-gray" },
  abandoned: { label: "Went quiet", tone: "tone-red" },
  cancelled: { label: "Cancelled", tone: "tone-gray" },
  history: { label: "Earlier work", tone: "tone-gray" },
};

/** The board's four columns, left to right. Shared by the board and the admin overview. */
export const COLUMNS: { key: string; title: string; hint: string; tone: string; statuses: Status[] }[] = [
  { key: "open", title: "Open for bids", hint: "Collecting sealed /claim offers", tone: "tone-green", statuses: ["bidding"] },
  {
    key: "active",
    title: "In progress",
    hint: "The agent checks in with the holder",
    tone: "tone-blue",
    statuses: ["assigned", "in_progress", "blocked", "stalled"],
  },
  { key: "review", title: "In review", hint: "PR open, clock paused", tone: "tone-pink", statuses: ["in_review"] },
  {
    key: "closed",
    title: "Closed",
    hint: "Merged, escalated or cancelled",
    tone: "tone-purple",
    statuses: ["done", "needs_maintainer", "cancelled"],
  },
];

export const ATTENTION: Status[] = ["stalled", "blocked", "needs_maintainer"];
export const FINISHED: Status[] = ["done", "needs_maintainer", "cancelled"];
