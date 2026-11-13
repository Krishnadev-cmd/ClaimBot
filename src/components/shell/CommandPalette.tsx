"use client";

// GitHub's command palette: press / or Ctrl+K (⌘K) anywhere, type, pick with the arrows,
// Enter to go. Jumps to pages and issues, and runs actions (theme, simulator, sign out).
// The header shows it as GitHub's "Type / to search" box.

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Status } from "@/lib/api";
import { post } from "@/lib/api";
import { Icon, type IconName } from "../ui/Icon";
import { IssueIcon } from "../ui/primitives";
import { setTheme, toast } from "../ui/client";

type Item = { id: string; group: string; label: string; hint?: string; icon?: IconName; status?: Status; run: () => void | Promise<void> };
export type PaletteIssue = { id: number; number: number; title: string; status: Status; holder: string | null };

export function CommandPalette({ issues, admin, development }: { issues: PaletteIssue[]; admin: boolean; development: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName);
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        show();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** Open with an empty query and the first item selected. */
  function show() {
    setQ("");
    setSel(0);
    setOpen(true);
    requestAnimationFrame(() => input.current?.focus());
  }

  const go = (href: string) => () => router.push(href);
  const sim = (path: string, body: unknown, done: string) => async () => {
    await post(path, body);
    toast(done);
    router.refresh();
  };

  const items: Item[] = useMemo(() => {
    const pages: Item[] = [
      { id: "p-board", group: "Pages", label: "Board", icon: "board", run: go("/board") },
      { id: "p-me", group: "Pages", label: "Your work", icon: "person", run: go("/me") },
      { id: "p-calendar", group: "Pages", label: "Calendar", icon: "calendar", run: go("/calendar") },
      { id: "p-people", group: "Pages", label: "Contributors", icon: "people", run: go("/contributors") },
      { id: "p-rules", group: "Pages", label: "Rules", icon: "book", run: go("/rules") },
      ...(admin ? [{ id: "p-admin", group: "Pages", label: "Admin", icon: "shield" as const, run: go("/admin") }] : []),
      ...(development ? [{ id: "p-log", group: "Pages", label: "GitHub log", icon: "log" as const, run: go("/github-log") }] : []),
      { id: "p-home", group: "Pages", label: "Home page", icon: "home", run: go("/") },
    ];
    const iss: Item[] = issues.map((i) => ({
      id: `i-${i.id}`,
      group: "Issues",
      label: i.title,
      hint: `#${i.number}${i.holder ? ` · ${i.holder}` : ""}`,
      status: i.status,
      run: go(`/issues/${i.id}`),
    }));
    const actions: Item[] = [
      ...(development
        ? [
            {
              id: "a-day",
              group: "Simulator",
              label: "Advance the clock 1 day",
              icon: "clock" as const,
              run: sim("/api/sim/advance", { hours: 24 }, "Clock moved 1 day"),
            },
            {
              id: "a-hour",
              group: "Simulator",
              label: "Advance the clock 1 hour",
              icon: "clock" as const,
              run: sim("/api/sim/advance", { hours: 1 }, "Clock moved 1 hour"),
            },
            {
              id: "a-story",
              group: "Simulator",
              label: "Load the demo story",
              icon: "play" as const,
              run: sim("/api/sim/story", undefined, "Demo story loaded"),
            },
            {
              id: "a-reset",
              group: "Simulator",
              label: "Reset everything",
              icon: "reset" as const,
              run: sim("/api/sim/reset", undefined, "Simulator reset"),
            },
          ]
        : []),
      {
        id: "a-theme",
        group: "Actions",
        label: "Switch theme",
        icon: "sun",
        run: () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"),
      },
      {
        id: "a-out",
        group: "Actions",
        label: "Sign out",
        icon: "signout",
        run: async () => {
          await post("/api/auth/logout");
          router.push("/login");
        },
      },
    ];
    return [...pages, ...iss, ...actions];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- router functions are stable
  }, [issues, admin, development]);

  const shown = useMemo(() => {
    const words = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
    return items.filter((it) => words.every((w) => `${it.label} ${it.hint ?? ""} ${it.group}`.toLowerCase().includes(w))).slice(0, 40);
  }, [items, q]);

  useEffect(() => {
    list.current?.querySelector(`[data-index="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  function choose(it: Item | undefined) {
    if (!it) return;
    setOpen(false);
    void it.run();
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") return setOpen(false);
    if (e.key === "ArrowDown") setSel((s) => Math.min(shown.length - 1, s + 1));
    else if (e.key === "ArrowUp") setSel((s) => Math.max(0, s - 1));
    else if (e.key === "Enter") choose(shown[sel]);
    else return;
    e.preventDefault();
  }

  let lastGroup = "";
  return (
    <>
      <button
        type="button"
        onClick={show}
        className="hidden h-8 w-72 items-center gap-2 rounded-md border border-line bg-canvas px-2 text-sm text-muted transition-colors hover:border-muted md:flex"
      >
        <Icon name="search" />
        <span className="flex-1 text-left">
          Type <span className="kbd">/</span> to search
        </span>
      </button>
      <button type="button" onClick={show} className="btn btn-icon btn-invisible md:hidden" aria-label="Search">
        <Icon name="search" />
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[60] flex items-start justify-center bg-black/40 px-4 pt-[12vh] backdrop-blur-[2px] "
          onMouseDown={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-label="Command palette"
            className="overlay w-full max-w-xl overflow-hidden"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-line px-3">
              <Icon name="search" className="text-muted" />
              <input
                ref={input}
                value={q}
                onChange={(e) => (setQ(e.target.value), setSel(0))}
                onKeyDown={onKey}
                placeholder="Search issues, pages and actions"
                className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
                role="combobox"
                aria-expanded="true"
                aria-controls="palette-list"
                aria-activedescendant={shown[sel] ? `palette-${shown[sel].id}` : undefined}
              />
              <span className="kbd">esc</span>
            </div>
            <ul id="palette-list" ref={list} role="listbox" className="max-h-[50vh] overflow-y-auto p-2">
              {shown.length === 0 && <li className="px-3 py-8 text-center text-sm text-muted">Nothing matches “{q}”.</li>}
              {shown.map((it, i) => {
                const header = it.group !== lastGroup ? it.group : null;
                lastGroup = it.group;
                return (
                  <li key={it.id}>
                    {header && <p className="px-2 pt-2 pb-1 text-xs font-semibold text-muted">{header}</p>}
                    <button
                      type="button"
                      id={`palette-${it.id}`}
                      role="option"
                      aria-selected={i === sel}
                      data-index={i}
                      onMouseMove={() => setSel(i)}
                      onClick={() => choose(it)}
                      className={`relative flex w-full items-center gap-3 rounded-md px-2 py-2 text-left text-sm ${i === sel ? "bg-hover" : ""}`}
                    >
                      {i === sel && <span className="absolute top-1.5 bottom-1.5 left-0 w-1 rounded-full bg-accent-em" aria-hidden />}
                      {it.status ? <IssueIcon status={it.status} /> : <Icon name={it.icon ?? "chevron-right"} className="text-muted" />}
                      <span className="min-w-0 flex-1 truncate">{it.label}</span>
                      {it.hint && <span className="shrink-0 text-xs text-muted">{it.hint}</span>}
                      {i === sel && <Icon name="arrow-right" className="size-3.5 text-muted" />}
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="flex items-center gap-4 border-t border-line bg-subtle px-3 py-2 text-xs text-muted">
              <span>
                <span className="kbd">↑</span> <span className="kbd">↓</span> to move
              </span>
              <span>
                <span className="kbd">↵</span> to open
              </span>
              <span className="ml-auto">
                <span className="kbd">Ctrl</span> <span className="kbd">K</span> anywhere
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
