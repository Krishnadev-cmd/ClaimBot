"use client";

// GitHub's underline nav (the repository tabs). The orange bar under the selected tab glides
// to the new tab on navigation; on first paint it is simply there.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";
import { Icon, type IconName } from "../ui/Icon";

export type Tab = { href: string; label: string; icon: IconName; count?: number; match?: string[] };

export function TabNav({ tabs }: { tabs: Tab[] }) {
  const path = usePathname();
  const active = tabs.findIndex((t) => [t.href, ...(t.match ?? [])].some((p) => path === p || path.startsWith(`${p}/`)));
  const refs = useRef<(HTMLAnchorElement | null)[]>([]);
  const [bar, setBar] = useState<{ x: number; w: number; animate: boolean } | null>(null);

  useLayoutEffect(() => {
    const el = refs.current[active];
    if (!el) return setBar(null);
    setBar((prev) => ({ x: el.offsetLeft + 8, w: el.offsetWidth - 16, animate: prev !== null }));
  }, [active, tabs.length]);

  return (
    <nav aria-label="Sections" className="relative -mb-px flex overflow-x-auto [scrollbar-width:none]">
      {tabs.map((t, i) => (
        <Link
          key={t.href}
          href={t.href}
          ref={(el) => {
            refs.current[i] = el;
          }}
          aria-current={i === active ? "page" : undefined}
          className={`group relative flex h-12 shrink-0 items-center px-0.5 text-sm outline-none ${i === active ? "font-semibold text-fg" : "text-fg"}`}
        >
          <span className="flex items-center gap-2 rounded-md px-2 py-1 transition-colors duration-150 group-hover:bg-hover group-focus-visible:outline-2 group-focus-visible:outline-accent">
            <Icon name={t.icon} className="size-4 text-muted" />
            {t.label}
            {t.count !== undefined && t.count > 0 && <span className="counter">{t.count}</span>}
          </span>
        </Link>
      ))}
      {bar && (
        <span
          aria-hidden
          className={`absolute bottom-0 left-0 h-0.5 rounded-full bg-[#fd8c73] ${bar.animate ? "transition-[transform,width] duration-300 ease-(--ease-out) motion-reduce:transition-none" : ""}`}
          style={{ width: bar.w, transform: `translateX(${bar.x}px)` }}
        />
      )}
    </nav>
  );
}
