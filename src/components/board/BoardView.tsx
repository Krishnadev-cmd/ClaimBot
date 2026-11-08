"use client";

// The board, like a GitHub Project: one view bar (layout tabs, filter, quick filters) over
// either a Board (four columns, left to right) or a Table (one row per issue).
// Filtering happens in the browser on data the server already sent, so it is instant.
// The chosen layout is remembered in this browser.

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import type { IssueCard, Status } from "@/lib/api";
import { ATTENTION, COLUMNS, FINISHED, STATUS, duration, until } from "@/lib/format";
import { Icon } from "../ui/Icon";
import { Avatar, IssueIcon, StatusLabel } from "../ui/primitives";

type Quick = "all" | "mine" | "open" | "attention";
type Layout = "board" | "table";

// The chosen layout lives in localStorage; read it as an external store so the server
// render (always "board") and the browser agree, with no effect.
const layoutListeners = new Set<() => void>();
const subscribeLayout = (cb: () => void) => (layoutListeners.add(cb), () => void layoutListeners.delete(cb));
function readLayout(): Layout {
  try {
    return localStorage.getItem("claimbot-layout") === "table" ? "table" : "board";
  } catch {
    return "board";
  }
}

export function BoardView({ issues, now, me }: { issues: IssueCard[]; now: string; me: string }) {
  const [q, setQ] = useState("");
  const [quick, setQuick] = useState<Quick>("all");
  const layout = useSyncExternalStore(subscribeLayout, readLayout, () => "board" as Layout);
  function pick(l: Layout) {
    try {
      localStorage.setItem("claimbot-layout", l);
    } catch {}
    layoutListeners.forEach((cb) => cb());
  }

  const mine = (i: IssueCard) => i.holder?.toLowerCase() === me.toLowerCase();
  const tests: Record<Quick, (i: IssueCard) => boolean> = {
    all: () => true,
    mine,
    open: (i) => i.status === "bidding",
    attention: (i) => ATTENTION.includes(i.status),
  };

  const shown = useMemo(() => {
    const words = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
    return issues.filter(
      (i) =>
        tests[quick](i) &&
        words.every((w) => `${i.title} #${i.number} ${i.holder ?? ""} ${STATUS[i.status].label}`.toLowerCase().includes(w)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tests only depend on `me`
  }, [issues, q, quick, me]);

  const quicks: { key: Quick; label: string }[] = [
    { key: "all", label: "All" },
    { key: "open", label: "Open for bids" },
    { key: "mine", label: "Assigned to me" },
    { key: "attention", label: "Needs attention" },
  ];

  return (
    <div>
      {/* View bar */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Layout" className="flex rounded-md border border-line bg-subtle p-0.5">
          {(["board", "table"] as const).map((l) => (
            <button
              key={l}
              role="tab"
              aria-selected={layout === l}
              onClick={() => pick(l)}
              className={`flex h-7 items-center gap-1 rounded px-2 text-sm capitalize transition-[background-color,color,box-shadow] duration-150 ${
                layout === l ? "bg-canvas font-semibold text-fg shadow-[0_0_0_1px_var(--border-default)]" : "text-muted hover:text-fg"
              }`}
            >
              <Icon name={l} className="size-3.5" />
              {l}
            </button>
          ))}
        </div>
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">Filter</span>
          <Icon name="filter" className="pointer-events-none absolute top-2 left-2.5 text-muted" />
          <input
            className="input pl-8"
            placeholder="Filter by keyword, holder or status"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {q && (
            <button
              type="button"
              onClick={() => setQ("")}
              className="absolute top-1.5 right-1.5 rounded p-0.5 text-muted hover:bg-hover hover:text-fg"
              aria-label="Clear filter"
            >
              <Icon name="x" />
            </button>
          )}
        </label>
        <div className="flex flex-wrap gap-1">
          {quicks.map((f) => {
            const n = issues.filter(tests[f.key]).length;
            const on = quick === f.key;
            return (
              <button
                key={f.key}
                type="button"
                aria-pressed={on}
                onClick={() => setQuick(f.key)}
                className={`inline-flex h-7 items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors duration-150 ${
                  on ? "border-accent-em bg-accent-muted text-accent" : "border-line text-muted hover:border-muted hover:text-fg"
                }`}
              >
                {f.label}
                <span className="tabular-nums opacity-80">{n}</span>
              </button>
            );
          })}
        </div>
      </div>

      {layout === "board" ? (
        <Board issues={shown} now={now} me={me} key={`${quick}`} />
      ) : (
        <Table issues={shown} now={now} me={me} key={`t-${quick}`} />
      )}
      {shown.length === 0 && issues.length > 0 && (
        <p className="py-10 text-center text-sm text-muted">
          No issues match.{" "}
          <button className="link" onClick={() => (setQ(""), setQuick("all"))}>
            Clear filters
          </button>
        </p>
      )}
    </div>
  );
}

// --- Board layout -----------------------------------------------------------------------------
function Board({ issues, now, me }: { issues: IssueCard[]; now: string; me: string }) {
  return (
    <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0 xl:grid xl:grid-cols-4 xl:overflow-visible">
      {COLUMNS.map((col) => {
        const items = issues.filter((i) => col.statuses.includes(i.status));
        return (
          <section
            key={col.key}
            aria-label={col.title}
            className="flex w-[290px] shrink-0 snap-start flex-col rounded-lg border border-line bg-subtle xl:w-auto"
          >
            <header className="flex items-center gap-2 px-3 pt-3">
              <span className={`${col.tone} size-3.5 rounded-full border-2 border-(--t-fg) bg-(--t-bg)`} aria-hidden />
              <h2 className="text-sm font-semibold">{col.title}</h2>
              <span className="counter">{items.length}</span>
            </header>
            <p className="px-3 pt-0.5 pb-2 text-xs text-muted">{col.hint}</p>
            <ol className="flex min-h-32 flex-1 flex-col gap-2 px-2 pb-2">
              {items.map((issue) => (
                <li key={issue.id}>
                  <Card issue={issue} now={now} mine={issue.holder?.toLowerCase() === me.toLowerCase()} />
                </li>
              ))}
              {items.length === 0 && (
                <li className="flex flex-1 items-center justify-center rounded-md border border-dashed border-line py-8 text-xs text-muted">
                  No issues
                </li>
              )}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

function Card({ issue, now, mine }: { issue: IssueCard; now: string; mine: boolean }) {
  const overdue = issue.hours_left != null && issue.hours_left < 0;
  const closed = FINISHED.includes(issue.status);
  return (
    <Link
      href={`/issues/${issue.id}`}
      className={`lift group block rounded-md border border-line bg-canvas p-3 ${mine ? "shadow-[inset_2px_0_0_var(--fg-accent)]" : ""}`}
    >
      <p className="flex items-center gap-1 text-xs text-muted">
        <IssueIcon status={issue.status} className="size-3.5" />
        <span className="truncate">
          {issue.repo.split("/")[1]} #{issue.number}
        </span>
        {issue.round > 1 && <span className="ml-auto shrink-0">round {issue.round}</span>}
      </p>
      <h3 className="mt-1 text-sm font-semibold text-fg group-hover:text-accent">{issue.title}</h3>
      <div className="mt-2 flex flex-wrap gap-1">
        <StatusLabel status={issue.status} size="sm" />
        {issue.waiting_for_reply && (
          <span className="label tone-orange px-1 text-xs" title="The agent asked and is waiting for a reply">
            <span className="label-dot size-1.5" />
            awaiting reply
          </span>
        )}
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted">
        {issue.status === "bidding" ? (
          <>
            <span className="inline-flex items-center gap-1">
              <Icon name="comment" className="size-3.5" />
              {issue.offers} offer{issue.offers === 1 ? "" : "s"}
            </span>
            {issue.bidding_closes_at && (
              <span className="inline-flex items-center gap-1">
                <Icon name="clock" className="size-3.5" />
                {until(issue.bidding_closes_at, now)}
              </span>
            )}
          </>
        ) : issue.holder ? (
          <>
            <span className="inline-flex min-w-0 items-center gap-1">
              <Avatar login={issue.holder} size="sm" />
              <span className="truncate font-medium text-fg">{issue.holder}</span>
            </span>
            {issue.status === "in_review" ? (
              <span className="inline-flex items-center gap-1">
                <Icon name="pr" className="size-3.5" />
                paused
              </span>
            ) : (
              !closed &&
              issue.hours_left != null && (
                <span className={`inline-flex items-center gap-1 ${overdue ? "font-semibold text-danger" : ""}`}>
                  <Icon name="clock" className="size-3.5" />
                  {overdue ? `${duration(issue.hours_left)} late` : duration(issue.hours_left)}
                </span>
              )
            )}
          </>
        ) : (
          <span>{STATUS[issue.status].hint}</span>
        )}
      </div>
    </Link>
  );
}

// --- Table layout -----------------------------------------------------------------------------
type SortKey = "title" | "status" | "holder" | "due";
const STATUS_ORDER = Object.keys(STATUS) as Status[];

function Table({ issues, now, me }: { issues: IssueCard[]; now: string; me: string }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "status", dir: 1 });
  const sorted = [...issues].sort((a, b) => {
    const v = (i: IssueCard) =>
      sort.key === "title"
        ? i.title.toLowerCase()
        : sort.key === "status"
          ? STATUS_ORDER.indexOf(i.status)
          : sort.key === "holder"
            ? (i.holder ?? "~")
            : (i.hours_left ?? Number.POSITIVE_INFINITY);
    return v(a) < v(b) ? -sort.dir : v(a) > v(b) ? sort.dir : 0;
  });
  const th = (key: SortKey, label: string, cls = "") => (
    <th
      className={`px-3 py-2 text-left font-semibold ${cls}`}
      aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        className="inline-flex items-center gap-1 hover:text-fg"
        onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 }))}
      >
        {label}
        <Icon
          name="chevron-down"
          className={`size-3 transition-transform duration-200 ${sort.key === key ? "opacity-100" : "opacity-0"} ${sort.dir === -1 ? "rotate-180" : ""}`}
        />
      </button>
    </th>
  );

  return (
    <div className="box overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="border-b border-line bg-subtle text-xs text-muted">
          <tr>
            {th("title", "Title", "w-1/2")}
            {th("status", "Status")}
            {th("holder", "Holder")}
            {th("due", "Time left")}
            <th className="px-3 py-2 text-right font-semibold">Offers</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((i) => (
            <tr key={i.id} className="border-t border-line-muted transition-colors first:border-0 hover:bg-subtle">
              <td className="px-3 py-2">
                <Link href={`/issues/${i.id}`} className="group flex items-center gap-2">
                  <IssueIcon status={i.status} />
                  <span className="truncate font-semibold group-hover:text-accent">{i.title}</span>
                  <span className="shrink-0 text-muted">#{i.number}</span>
                </Link>
              </td>
              <td className="px-3 py-2">
                <StatusLabel status={i.status} size="sm" />
              </td>
              <td className="px-3 py-2">
                {i.holder ? (
                  <span className={`inline-flex items-center gap-1 ${i.holder.toLowerCase() === me.toLowerCase() ? "font-semibold" : ""}`}>
                    <Avatar login={i.holder} size="sm" />
                    {i.holder}
                  </span>
                ) : (
                  <span className="text-muted">—</span>
                )}
              </td>
              <td
                className={`px-3 py-2 tabular-nums ${i.hours_left != null && i.hours_left < 0 && !FINISHED.includes(i.status) ? "font-semibold text-danger" : "text-muted"}`}
              >
                {i.status === "bidding" && i.bidding_closes_at
                  ? `closes ${until(i.bidding_closes_at, now)}`
                  : i.status === "in_review"
                    ? "paused"
                    : FINISHED.includes(i.status) || i.hours_left == null
                      ? "—"
                      : i.hours_left < 0
                        ? `${duration(i.hours_left)} late`
                        : duration(i.hours_left)}
              </td>
              <td className="px-3 py-2 text-right tabular-nums text-muted">{i.status === "bidding" ? i.offers : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
