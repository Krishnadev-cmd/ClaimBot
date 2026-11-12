"use client";

// The bell, like GitHub's inbox: a dot and count when something is unread, a short list on
// click. Opening an item marks it read and goes to the issue. The list arrives from the
// server with every layout refresh (AutoRefresh, every 20s), so the bell needs no polling.
// The popover scales from its corner (occasional use); Escape or a click outside closes it.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import type { Notification } from "@/lib/api";
import { ago } from "@/lib/format";
import { Icon, type IconName } from "../ui/Icon";

const KIND: Record<string, { icon: IconName; tone: string }> = {
  won: { icon: "trophy", tone: "tone-green" },
  lost: { icon: "x", tone: "tone-gray" },
  checkin: { icon: "comment", tone: "tone-blue" },
  due_soon: { icon: "clock", tone: "tone-yellow" },
  deadline: { icon: "alert", tone: "tone-orange" },
  stalled: { icon: "alert", tone: "tone-orange" },
  released: { icon: "signout", tone: "tone-red" },
  extension: { icon: "hourglass", tone: "tone-blue" },
  finished: { icon: "merge", tone: "tone-purple" },
  open: { icon: "issue-open", tone: "tone-green" },
};

export function NotificationBell({ items, unread, now }: { items: Notification[]; unread: number; now: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const [, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function markRead(body: { ids?: number[]; all?: boolean }) {
    await fetch("/api/me/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    startTransition(() => router.refresh());
  }

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        className="btn btn-icon btn-invisible relative"
      >
        <Icon name="bell" />
        {unread > 0 && (
          <span className="absolute top-1 right-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-em px-1 text-xs font-semibold text-white tabular-nums ring-2 ring-header">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="popover overlay absolute top-12 right-0 z-50 w-96 max-w-[calc(100vw-2rem)] overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="text-sm font-semibold">Notifications</p>
            {unread > 0 && (
              <button type="button" className="text-xs text-accent hover:underline" onClick={() => markRead({ all: true })}>
                Mark all as read
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <Icon name="bell" className="mx-auto size-6 text-muted" />
              <p className="mt-2 text-sm font-semibold">You are all caught up</p>
              <p className="text-xs text-muted">Wins, check ins and deadlines show up here.</p>
            </div>
          ) : (
            <ul className="max-h-96 overflow-y-auto">
              {items.map((n) => {
                const k = KIND[n.kind] ?? { icon: "dot-fill" as const, tone: "tone-gray" };
                const href = n.issue_id ? `/issues/${n.issue_id}` : "/me";
                return (
                  <li key={n.id} className="border-b border-line-muted last:border-0">
                    <Link
                      href={href}
                      onClick={() => {
                        setOpen(false);
                        if (!n.read) void markRead({ ids: [n.id] });
                      }}
                      className={`flex gap-3 px-4 py-3 transition-colors hover:bg-hover ${n.read ? "" : "bg-accent-muted/40"}`}
                    >
                      <span
                        className={`${k.tone} mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-(--t-bg) text-(--t-fg)`}
                      >
                        <Icon name={k.icon} className="size-3" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block text-sm ${n.read ? "" : "font-semibold"}`}>{n.title}</span>
                        {n.body && <span className="block truncate text-xs text-muted">{n.body}</span>}
                        <span className="text-xs text-muted">{ago(n.created_at, now)}</span>
                      </span>
                      {!n.read && <span className="mt-2 size-2 shrink-0 rounded-full bg-accent-em" aria-label="unread" />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
