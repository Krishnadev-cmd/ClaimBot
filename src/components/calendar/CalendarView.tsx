"use client";

// A person's ClaimBot calendar: a month grid of everything dated about them, a hover card
// per event, the selected day's full list, what is coming up, and a private feed to
// subscribe to. Times are UTC, like everywhere else in ClaimBot.
//
// Motion: the hover card is a tooltip-sized popover, so it scales in from the corner nearest
// its chip in 150ms on the strong ease out, after a 120ms pause so sweeping the pointer
// across the grid does not flash cards. Keyboard focus opens it too. Touch has no hover;
// tapping a day lists its events in the side panel instead.

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Calendar, CalendarEvent, CalendarKind } from "@/lib/api";
import { STATUS, ago, until } from "@/lib/format";
import { CopyText } from "../me/MeActions";
import { Icon, type IconName } from "../ui/Icon";

type Group = "deadlines" | "checkins" | "rounds" | "history" | "away";

const KINDS: Record<CalendarKind, { label: string; tone: string; icon: IconName; group: Group }> = {
  deadline: { label: "Deadline", tone: "tone-red", icon: "clock", group: "deadlines" },
  stall: { label: "Turns stalled", tone: "tone-orange", icon: "alert", group: "deadlines" },
  release: { label: "Release", tone: "tone-red", icon: "signout", group: "deadlines" },
  checkin: { label: "Check in", tone: "tone-blue", icon: "comment", group: "checkins" },
  asked: { label: "Agent asked", tone: "tone-orange", icon: "comment", group: "checkins" },
  bidding_closes: { label: "Round closes", tone: "tone-green", icon: "hourglass", group: "rounds" },
  watch_closes: { label: "Watched round closes", tone: "tone-teal", icon: "sparkle", group: "rounds" },
  bid_placed: { label: "Offer placed", tone: "tone-gray", icon: "issue-open", group: "rounds" },
  won: { label: "Won", tone: "tone-purple", icon: "trophy", group: "history" },
  finished: { label: "Merged", tone: "tone-purple", icon: "merge", group: "history" },
  released: { label: "Released", tone: "tone-red", icon: "signout", group: "history" },
  away: { label: "Away", tone: "tone-gray", icon: "moon", group: "away" },
};

const GROUPS: { id: Group; label: string }[] = [
  { id: "deadlines", label: "Deadlines" },
  { id: "checkins", label: "Check ins" },
  { id: "rounds", label: "Rounds" },
  { id: "history", label: "History" },
  { id: "away", label: "Away" },
];

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY = 86_400_000;
const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** Every day an event covers: one for a moment, several for an away period. */
function daysOf(e: CalendarEvent): string[] {
  const start = new Date(e.start).getTime();
  if (!e.end) return [dayKey(start)];
  const out: string[] = [];
  for (
    let t = Date.UTC(new Date(start).getUTCFullYear(), new Date(start).getUTCMonth(), new Date(start).getUTCDate());
    t <= new Date(e.end).getTime();
    t += DAY
  ) {
    out.push(dayKey(t));
  }
  return out;
}

export function CalendarView({ calendar }: { calendar: Calendar }) {
  const now = new Date(calendar.now);
  const today = dayKey(now.getTime());
  const [month, setMonth] = useState({ y: now.getUTCFullYear(), m: now.getUTCMonth() });
  const [selected, setSelected] = useState(today);
  const [hidden, setHidden] = useState<Set<Group>>(new Set());

  const visible = useMemo(() => calendar.events.filter((e) => !hidden.has(KINDS[e.kind].group)), [calendar.events, hidden]);
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const e of visible) for (const d of daysOf(e)) map.set(d, [...(map.get(d) ?? []), e]);
    return map;
  }, [visible]);

  // Six weeks starting on the Monday on or before the 1st.
  const first = Date.UTC(month.y, month.m, 1);
  const offset = (new Date(first).getUTCDay() + 6) % 7;
  const cells = Array.from({ length: 42 }, (_, i) => first + (i - offset) * DAY);
  const title = new Date(first).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const move = (delta: number) =>
    setMonth(({ y, m }) => ({ y: m + delta < 0 ? y - 1 : m + delta > 11 ? y + 1 : y, m: (m + delta + 12) % 12 }));

  const upcoming = visible.filter((e) => !e.past && e.kind !== "away").slice(0, 6);
  const dayEvents = byDay.get(selected) ?? [];
  const counts = (g: Group) => calendar.events.filter((e) => KINDS[e.kind].group === g).length;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      <section aria-label="Month" className="min-w-0">
        {/* Toolbar: month, navigation, filters */}
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <h2 className="mr-2 text-xl font-semibold">{title}</h2>
          <div className="flex overflow-hidden rounded-md border border-line">
            <button type="button" onClick={() => move(-1)} className="px-2 py-1 hover:bg-hover" aria-label="Previous month">
              <Icon name="chevron-right" className="rotate-180" />
            </button>
            <button
              type="button"
              onClick={() => (setMonth({ y: now.getUTCFullYear(), m: now.getUTCMonth() }), setSelected(today))}
              className="border-x border-line px-3 py-1 text-sm font-semibold hover:bg-hover"
            >
              Today
            </button>
            <button type="button" onClick={() => move(1)} className="px-2 py-1 hover:bg-hover" aria-label="Next month">
              <Icon name="chevron-right" />
            </button>
          </div>
          <div className="ml-auto flex flex-wrap gap-1" role="group" aria-label="Show">
            {GROUPS.map((g) => {
              const on = !hidden.has(g.id);
              return (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setHidden((h) => (h.has(g.id) ? new Set([...h].filter((x) => x !== g.id)) : new Set([...h, g.id])))}
                  className={`inline-flex h-7 items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors duration-150 ${
                    on ? "border-accent-em bg-accent-muted text-accent" : "border-line text-muted line-through hover:text-fg"
                  }`}
                >
                  {g.label}
                  <span className="tabular-nums opacity-80">{counts(g.id)}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* The grid */}
        <div className="rounded-lg border border-line">
          <div className="grid grid-cols-7 border-b border-line bg-subtle text-xs font-semibold text-muted">
            {WEEKDAYS.map((d) => (
              <div key={d} className="px-2 py-2">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {cells.map((t, i) => {
              const key = dayKey(t);
              const inMonth = new Date(t).getUTCMonth() === month.m;
              const events = byDay.get(key) ?? [];
              const isToday = key === today;
              const isSelected = key === selected;
              const col = i % 7;
              const row = Math.floor(i / 7);
              return (
                <div
                  key={key}
                  className={`relative min-h-24 border-line p-1 sm:min-h-28 ${col < 6 ? "border-r" : ""} ${row < 5 ? "border-b" : ""} ${
                    inMonth ? "" : "bg-subtle/60"
                  } ${isSelected ? "outline-2 -outline-offset-2 outline-accent-em" : ""}`}
                >
                  <button
                    type="button"
                    onClick={() => setSelected(key)}
                    aria-label={`${longDate(new Date(t).toISOString())}, ${events.length} event${events.length === 1 ? "" : "s"}`}
                    aria-pressed={isSelected}
                    className={`mb-1 inline-flex size-6 items-center justify-center rounded-full text-xs tabular-nums transition-colors hover:bg-hover ${
                      isToday ? "bg-accent-em font-semibold text-white hover:bg-accent-em" : inMonth ? "text-fg" : "text-muted"
                    }`}
                  >
                    {new Date(t).getUTCDate()}
                  </button>

                  {/* Phones: dots. Larger screens: chips with hover cards. */}
                  <div className="flex flex-wrap gap-1 px-1 sm:hidden">
                    {events.slice(0, 4).map((e) => (
                      <span key={e.id} className={`${KINDS[e.kind].tone} size-2 rounded-full bg-(--t-fg)`} />
                    ))}
                  </div>
                  <ul className="hidden space-y-1 sm:block">
                    {events.slice(0, 3).map((e) => (
                      <li key={e.id}>
                        <EventChip e={e} alignRight={col >= 4} above={row >= 4} nowIso={calendar.now} />
                      </li>
                    ))}
                    {events.length > 3 && (
                      <li>
                        <button type="button" onClick={() => setSelected(key)} className="px-1 text-xs text-muted hover:text-accent">
                          +{events.length - 3} more
                        </button>
                      </li>
                    )}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
        <p className="mt-2 text-xs text-muted">All times are UTC. Hover an event for details, or pick a day to list it.</p>
      </section>

      {/* Side panel: the chosen day, what is next, and the feed */}
      <aside className="space-y-6">
        <section aria-label="Selected day" className="rounded-lg border border-line">
          <h3 className="border-b border-line bg-subtle px-4 py-3 text-sm font-semibold">{longDate(`${selected}T12:00:00Z`)}</h3>
          {dayEvents.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-muted">Nothing on this day.</p>
          ) : (
            <ul>
              {dayEvents.map((e) => (
                <li key={e.id} className="border-t border-line-muted px-4 py-3 first:border-0">
                  <EventDetails e={e} nowIso={calendar.now} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="Coming up">
          <h3 className="mb-2 text-sm font-semibold">Coming up</h3>
          {upcoming.length === 0 ? (
            <p className="text-sm text-muted">Nothing scheduled. Bid on an issue to fill your calendar.</p>
          ) : (
            <ol className="space-y-2">
              {upcoming.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date(e.start);
                      setMonth({ y: d.getUTCFullYear(), m: d.getUTCMonth() });
                      setSelected(dayKey(d.getTime()));
                    }}
                    className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-hover"
                  >
                    <span
                      className={`${KINDS[e.kind].tone} inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-(--t-bg) text-(--t-fg)`}
                    >
                      <Icon name={KINDS[e.kind].icon} className="size-3" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{e.title}</span>
                      <span className="text-xs text-muted">{until(e.start, calendar.now)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section aria-label="Subscribe" className="rounded-lg border border-line p-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Icon name="calendar" className="text-muted" /> Add to your calendar
          </h3>
          <p className="mt-1 text-xs text-muted">
            Subscribe to this private link in Google Calendar, Outlook or Apple Calendar. Deadlines and check ins appear next to your other
            plans and update on their own. Keep the link to yourself.
          </p>
          <div className="mt-3">
            <CopyText value={calendar.feed_path} label="Calendar link" />
          </div>
        </section>
      </aside>
    </div>
  );
}

// Chips are narrow, so they lead with the issue number and use a word or two; the hover
// card carries the full sentence.
const CHIP: Record<CalendarKind, string> = {
  deadline: "due",
  stall: "stalls",
  release: "release",
  checkin: "check in",
  asked: "asked",
  bidding_closes: "closes",
  watch_closes: "closes",
  bid_placed: "offer",
  won: "won",
  finished: "merged",
  released: "released",
  away: "Away",
};
const chipLabel = (e: CalendarEvent) => (e.issue ? `#${e.issue.number} ${CHIP[e.kind]}` : e.kind === "away" ? "Away" : e.title);

/** A chip in a day cell, with its hover card. */
function EventChip({ e, alignRight, above, nowIso }: { e: CalendarEvent; alignRight: boolean; above: boolean; nowIso: string }) {
  const k = KINDS[e.kind];
  return (
    <div className="group relative">
      <button
        type="button"
        className={`${k.tone} flex w-full items-center gap-1 truncate rounded px-1 py-0.5 text-left text-xs transition-colors duration-150 ${
          e.kind === "away" ? "bg-(--t-bg) text-(--t-fg)" : "hover:bg-(--t-bg)"
        } ${e.past ? "opacity-60" : ""}`}
      >
        <span className="size-2 shrink-0 rounded-full bg-(--t-fg)" />
        {e.kind !== "away" && <span className="shrink-0 font-mono text-muted">{time(e.start)}</span>}
        <span className="truncate">{chipLabel(e)}</span>
      </button>
      <div
        role="tooltip"
        className={`pointer-events-none invisible absolute z-30 w-72 scale-95 opacity-0 transition-[opacity,transform,visibility] duration-150 ease-(--ease-out) group-focus-within:pointer-events-auto group-focus-within:visible group-focus-within:scale-100 group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:visible group-hover:scale-100 group-hover:opacity-100 group-hover:delay-[120ms] motion-reduce:scale-100 ${
          alignRight ? "right-0" : "left-0"
        } ${above ? "bottom-full mb-1" : "top-full mt-1"} ${above ? (alignRight ? "origin-bottom-right" : "origin-bottom-left") : alignRight ? "origin-top-right" : "origin-top-left"}`}
      >
        <div className="overlay p-4">
          <EventDetails e={e} nowIso={nowIso} />
        </div>
      </div>
    </div>
  );
}

/** Everything about one event: what, when, which issue, what to do. */
function EventDetails({ e, nowIso }: { e: CalendarEvent; nowIso: string }) {
  const k = KINDS[e.kind];
  return (
    <div className="text-sm">
      <p className="flex items-center gap-2">
        <span className={`label ${k.tone}`}>
          <Icon name={k.icon} className="size-3" />
          {k.label}
        </span>
        <span className="ml-auto text-xs text-muted">{e.past ? ago(e.start, nowIso) : until(e.start, nowIso)}</span>
      </p>
      <p className="mt-2 font-semibold">{e.title}</p>
      <p className="text-xs text-muted">
        {e.end ? (
          <>
            {longDate(e.start)} to {longDate(e.end)}
          </>
        ) : (
          <>
            {longDate(e.start)} at {time(e.start)} UTC
          </>
        )}
      </p>
      {e.issue && (
        <Link href={`/issues/${e.issue.id}`} className="mt-3 block rounded-md border border-line p-2 transition-colors hover:border-muted">
          <span className="flex items-center gap-2 text-xs text-muted">
            {e.issue.repo} #{e.issue.number}
            <span className={`label ml-auto h-5 px-2 ${STATUS[e.issue.status]?.tone ?? ""}`}>
              {STATUS[e.issue.status]?.label ?? e.issue.status}
            </span>
          </span>
          <span className="mt-1 block text-sm font-semibold text-accent">{e.issue.title}</span>
        </Link>
      )}
      <p className="mt-2 text-xs text-pretty text-muted">{e.detail}</p>
    </div>
  );
}
