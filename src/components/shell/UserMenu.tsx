"use client";

// The avatar menu, top right, like GitHub's. Escape or a click outside closes it.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { post } from "@/lib/api";
import { Icon, type IconName } from "../ui/Icon";
import { Avatar } from "../ui/primitives";

type Props = { login: string; name: string; avatar: string | null; admin: boolean; development: boolean };

export function UserMenu({ login, name, avatar, admin, development }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const router = useRouter();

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

  async function signOut() {
    await post("/api/auth/logout");
    router.push("/login");
    router.refresh();
  }

  const items: { href: string; icon: IconName; label: string }[] = [
    { href: "/me", icon: "person", label: "Your work" },
    { href: `/contributors/${login}`, icon: "trophy", label: "Your public record" },
    ...(admin ? [{ href: "/admin", icon: "shield" as const, label: "Admin" }] : []),
    { href: "/rules", icon: "book", label: "Rules" },
  ];

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex rounded-full transition-transform duration-150 active:scale-95"
      >
        <Avatar login={login} src={avatar} size="md" />
        <span className="sr-only">Open user menu</span>
      </button>
      {open && (
        <div role="menu" className="popover overlay absolute top-12 right-0 z-50 w-64 p-2">
          <div className="flex items-center gap-3 px-2 py-2">
            <Avatar login={login} src={avatar} size="md" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{login}</p>
              <p className="truncate text-xs text-muted">
                {name !== login && `${name} · `}
                {admin ? "Admin" : "Contributor"}
                {development && " · test user"}
              </p>
            </div>
          </div>
          <div className="my-1 border-t border-line" />
          {items.map((it) => (
            <Link key={it.href} href={it.href} role="menuitem" className="action-item" onClick={() => setOpen(false)}>
              <Icon name={it.icon} className="text-muted" />
              {it.label}
            </Link>
          ))}
          <div className="my-1 border-t border-line" />
          {development && (
            <Link href="/login" role="menuitem" className="action-item" onClick={() => setOpen(false)}>
              <Icon name="people" className="text-muted" /> Switch test user
            </Link>
          )}
          <button type="button" role="menuitem" className="action-item" onClick={signOut}>
            <Icon name="signout" className="text-muted" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
