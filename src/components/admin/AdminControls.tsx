"use client";

// The admin page's interactive pieces: run the routine, disconnect GitHub, the repository
// switches, and the settings-style side nav that follows your scroll.

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { post } from "@/lib/api";
import { useAction } from "@/lib/useAction";
import { Icon, type IconName } from "../ui/Icon";
import { toast } from "../ui/client";

export function RunTickButton() {
  const { run, pending } = useAction();
  return (
    <button
      type="button"
      className="btn btn-primary"
      disabled={pending}
      onClick={() => run("/api/admin/tick", undefined, "Agent routine ran")}
    >
      <Icon name="bolt" className={pending ? "animate-pulse" : ""} />
      {pending ? "Running…" : "Run agent routine"}
    </button>
  );
}

export function DisconnectButton() {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  async function go() {
    try {
      const res = await fetch("/api/admin/connection", { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.detail ?? `Disconnect failed (${res.status}). Please try again.`);
      }
      toast("GitHub disconnected");
      start(() => router.refresh());
      setConfirm(false);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Disconnect failed. Please try again.", "danger");
    }
  }
  return confirm ? (
    <span className="inline-flex items-center gap-2">
      <button type="button" className="btn btn-sm btn-danger" disabled={pending} onClick={go}>
        Yes, disconnect
      </button>
      <button type="button" className="btn btn-sm btn-invisible" onClick={() => setConfirm(false)}>
        Cancel
      </button>
    </span>
  ) : (
    <button type="button" className="btn btn-sm btn-danger" onClick={() => setConfirm(true)}>
      Disconnect
    </button>
  );
}

/** Settings side nav with scrollspy: the section in view gets the accent bar. */
export function SettingsNav({ items }: { items: { id: string; label: string; icon: IconName }[] }) {
  const [active, setActive] = useState(items[0]?.id);
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible) setActive(visible.target.id);
      },
      { rootMargin: "-120px 0px -60% 0px" },
    );
    items.forEach((it) => {
      const el = document.getElementById(it.id);
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, [items]);

  return (
    <nav aria-label="Admin sections" className="flex gap-1 overflow-x-auto md:sticky md:top-36 md:flex-col">
      {items.map((it) => (
        <a
          key={it.id}
          href={`#${it.id}`}
          aria-current={active === it.id ? "true" : undefined}
          className={`relative flex shrink-0 items-center gap-2 rounded-md px-2 py-1 text-sm transition-colors hover:bg-hover ${active === it.id ? "bg-hover font-semibold" : "text-fg"}`}
        >
          <span
            aria-hidden
            className={`absolute top-1.5 bottom-1.5 -left-2 hidden w-1 rounded-full bg-accent-em transition-opacity duration-200 md:block ${active === it.id ? "opacity-100" : "opacity-0"}`}
          />
          <Icon name={it.icon} className="text-muted" />
          {it.label}
        </a>
      ))}
    </nav>
  );
}

type Repo = { full_name: string; private: boolean; description: string | null; enabled: boolean; open_issues: number };

/** Production: repositories the connected account administers, each with a switch. */
export function RepoManager() {
  const router = useRouter();
  const [repos, setRepos] = useState<Repo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reconnect, setReconnect] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    fetch("/api/admin/repos")
      .then(async (res) => {
        if (res.ok) return setRepos(await res.json());
        setReconnect(res.status === 409); // no usable GitHub token: only connecting again helps
        setError((await res.json()).detail ?? `failed with ${res.status}`);
      })
      .catch((e) => setError(String(e)));
  }, []);

  async function toggle(r: Repo) {
    setBusy(r.full_name);
    try {
      await post("/api/admin/repos", { repo: r.full_name, enabled: !r.enabled });
      setRepos((list) => list?.map((x) => (x.full_name === r.full_name ? { ...x, enabled: !x.enabled } : x)) ?? null);
      toast(`ClaimBot ${r.enabled ? "turned off for" : "turned on for"} ${r.full_name}`);
      router.refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "danger");
    } finally {
      setBusy(null);
    }
  }

  const shown = (repos ?? []).filter((r) => r.full_name.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div>
      <div className="border-b border-line p-3">
        <label className="relative block">
          <Icon name="search" className="pointer-events-none absolute top-2 left-2.5 text-muted" />
          <input className="input pl-8" placeholder="Find a repository…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </label>
      </div>
      {error && (
        <div className="tone-red flex flex-wrap items-center gap-3 border-b border-line bg-(--t-bg) px-4 py-2 text-sm text-danger">
          <p className="min-w-0 flex-1 basis-64">{error}</p>
          {reconnect && (
            <a href="/api/auth/github?intent=connect" className="btn btn-sm">
              <Icon name="github" /> Reconnect GitHub
            </a>
          )}
        </div>
      )}
      {repos === null &&
        !error &&
        [0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3 border-b border-line-muted px-4 py-3 last:border-0">
            <span className="skeleton h-3.5 w-52" />
            <span className="skeleton ml-auto h-5 w-9 rounded-full" />
          </div>
        ))}
      <ul className="max-h-96 overflow-y-auto">
        {shown.map((r) => (
          <li key={r.full_name} className="flex items-center gap-3 border-b border-line-muted px-4 py-3 last:border-0">
            <Icon name={r.private ? "lock" : "repo"} className="text-muted" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold text-accent">{r.full_name}</p>
              {r.description && <p className="truncate text-xs text-muted">{r.description}</p>}
            </div>
            {r.enabled && <span className="label tone-green hidden sm:inline-flex">Active</span>}
            <Switch on={r.enabled} busy={busy === r.full_name} onClick={() => toggle(r)} label={`ClaimBot on ${r.full_name}`} />
          </li>
        ))}
        {repos !== null && shown.length === 0 && (
          <li className="px-4 py-6 text-center text-sm text-muted">No repositories where this account is an admin.</li>
        )}
      </ul>
    </div>
  );
}

export function Switch({ on, busy, onClick, label }: { on: boolean; busy?: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={busy}
      onClick={onClick}
      className={`relative h-5 w-9 shrink-0 rounded-full border transition-colors duration-200 disabled:opacity-60 ${on ? "border-transparent bg-success-em" : "border-line bg-neutral"}`}
    >
      <span
        className={`absolute top-[1px] left-[1px] size-4 rounded-full bg-white shadow transition-transform duration-200 ease-(--ease-out) ${on ? "translate-x-4" : ""} ${busy ? "animate-pulse" : ""}`}
      />
    </button>
  );
}
