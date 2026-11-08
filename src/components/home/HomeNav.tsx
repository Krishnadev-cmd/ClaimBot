"use client";

// The home page's island nav: a floating glass pill, detached from the top edge.
// On phones the two burger lines rotate into an X (they never just disappear) and the menu
// opens as a full screen glass sheet whose links rise in one after another.

import Link from "next/link";
import { useEffect, useState } from "react";
import { LogoMark } from "../ui/primitives";

const LINKS = [
  { href: "#problem", label: "The problem" },
  { href: "#how", label: "How it works" },
  { href: "#proof", label: "Scoring" },
  { href: "#faq", label: "FAQ" },
];
const DELAYS = ["delay-100", "delay-150", "delay-200", "delay-300", "delay-500"];
const FLUID = "duration-700 ease-(--ease-drawer)";

export function HomeNav({ signedIn }: { signedIn: boolean }) {
  const [open, setOpen] = useState(false);

  // While the sheet is open: no page scroll behind it, and Escape closes it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.documentElement.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <nav
        aria-label="Main"
        className="fixed inset-x-0 top-0 z-50 mx-auto mt-6 flex w-max max-w-[calc(100%-2rem)] items-center gap-1 rounded-full border border-white/10 bg-[#0d1117]/70 p-2 pl-4 backdrop-blur-xl backdrop-saturate-150"
      >
        <Link href="/" className="mr-3 flex items-center gap-2 text-sm font-semibold" aria-label="ClaimBot home">
          <LogoMark className="size-6" />
          ClaimBot
        </Link>
        <ul className="hidden items-center md:flex">
          {LINKS.map((l) => (
            <li key={l.href}>
              <a href={l.href} className="rounded-full px-3 py-2 text-sm text-muted transition-colors duration-150 hover:text-fg">
                {l.label}
              </a>
            </li>
          ))}
        </ul>
        {!signedIn && (
          <Link href="/login" className="hidden rounded-full px-3 py-2 text-sm font-semibold text-fg md:inline-flex">
            Sign in
          </Link>
        )}
        <Link href="/board" className="btn btn-primary hidden rounded-full md:inline-flex">
          {signedIn ? "Open the dashboard" : "Try the demo"}
        </Link>

        <button
          type="button"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          aria-controls="home-menu"
          onClick={() => setOpen((o) => !o)}
          className="relative ml-1 inline-flex size-8 items-center justify-center rounded-full transition-colors hover:bg-hover md:hidden"
        >
          <span
            className={`absolute h-0.5 w-4 rounded-full bg-fg transition-transform ${FLUID} ${open ? "rotate-45" : "-translate-y-1"}`}
          />
          <span
            className={`absolute h-0.5 w-4 rounded-full bg-fg transition-transform ${FLUID} ${open ? "-rotate-45" : "translate-y-1"}`}
          />
        </button>
      </nav>

      <div
        id="home-menu"
        aria-hidden={!open}
        className={`fixed inset-0 z-40 bg-black/80 backdrop-blur-3xl transition-opacity ${FLUID} md:hidden ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
      >
        <ul className="flex h-full flex-col justify-center gap-2 px-8">
          {[...LINKS, { href: "/board", label: signedIn ? "Dashboard" : "Try the demo" }].map((l, i) => (
            <li key={l.href} className="overflow-hidden">
              <a
                href={l.href}
                tabIndex={open ? 0 : -1}
                onClick={() => setOpen(false)}
                className={`block py-2 text-4xl font-semibold transition-[transform,opacity] ${FLUID} ${DELAYS[i]} ${
                  open ? "translate-y-0 opacity-100" : "translate-y-12 opacity-0"
                }`}
              >
                {l.label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
