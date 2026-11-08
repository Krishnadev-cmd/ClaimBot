"use client";

// Development sign-in: one row per test user. The pressed row shows a spinner in place of
// its arrow, then you land on the admin page (admins) or your work (everyone else).

import { useRouter } from "next/navigation";
import { useState } from "react";
import { post } from "@/lib/api";
import { Icon } from "../ui/Icon";
import { Avatar } from "../ui/primitives";
import { toast } from "../ui/client";

export function TestUserPicker({
  users,
  current,
  admins,
}: {
  users: { login: string; name: string; blurb: string }[];
  current: string | null;
  admins: string[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  async function signIn(login: string) {
    setBusy(login);
    try {
      const { role } = await post<{ role: string }>("/api/auth/dev", { login });
      toast(`Signed in as ${login}`);
      router.push(role === "admin" ? "/admin" : "/board");
      router.refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "danger");
      setBusy(null);
    }
  }

  return (
    <ul className="-mx-2">
      {users.map((u) => (
        <li key={u.login}>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => signIn(u.login)}
            className="group flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-hover disabled:opacity-60"
          >
            <Avatar login={u.login} size="md" />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1 text-sm font-semibold">
                {u.login}
                {admins.includes(u.login) && <span className="label tone-purple px-1 text-xs">admin</span>}
                {current === u.login && <span className="label px-1 text-xs">signed in</span>}
              </span>
              <span className="block truncate text-xs text-muted">{u.blurb}</span>
            </span>
            {busy === u.login ? (
              <span className="text-xs text-muted" role="status">
                Signing in
              </span>
            ) : (
              <Icon
                name="chevron-right"
                className="text-muted transition-transform duration-200 ease-(--ease-out) group-hover:translate-x-0.5 group-hover:text-fg"
              />
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}
