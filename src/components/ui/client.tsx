"use client";

// Small interactive pieces: a number that counts, the theme switch, scroll reveal,
// relative time that ticks, a copy button, and the toaster.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "./Icon";

// --- AnimatedNumber ----------------------------------------------------------------------------
/** Counts from the previous value (0 on first view) to `value` in 600ms. */
export function AnimatedNumber({ value, decimals = 0 }: { value: number; decimals?: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    const start = from.current;
    from.current = value;
    if (start === value || matchMedia("(prefers-reduced-motion: reduce)").matches) return setShown(value);
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 600);
      setShown(start + (value - start) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className="tabular-nums">{shown.toFixed(decimals)}</span>;
}

// --- Theme --------------------------------------------------------------------------------------
type Theme = "light" | "dark";
const themeListeners = new Set<() => void>();
function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

/** Change the theme everywhere: the page, the saved choice, and every toggle on screen.
 *  Colours cross-fade for 240ms (.theme-switching in globals.css). */
export function setTheme(next: Theme) {
  const root = document.documentElement;
  root.classList.add("theme-switching");
  root.dataset.theme = next;
  try {
    localStorage.setItem("claimbot-theme", next);
  } catch {}
  themeListeners.forEach((l) => l());
  setTimeout(() => root.classList.remove("theme-switching"), 260);
}

/** Sun/moon switch. The icon rotates out and the new one rotates in. */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const theme = useSyncExternalStore(
    (cb) => (themeListeners.add(cb), () => themeListeners.delete(cb)),
    currentTheme,
    () => "dark" as Theme,
  );
  const [pressed, setPressed] = useState(false); // animate the icon only after a press, never on load
  function toggle() {
    setPressed(true);
    setTheme(theme === "dark" ? "light" : "dark");
  }
  const dark = theme === "dark";
  return (
    <button
      type="button"
      onClick={toggle}
      className={`btn btn-icon btn-invisible relative overflow-hidden ${className}`}
      aria-label={`Switch to ${dark ? "light" : "dark"} theme`}
      title={`Switch to ${dark ? "light" : "dark"} theme`}
    >
      <Icon
        name="moon"
        className={`absolute size-4 ${pressed ? "transition-[transform,opacity] duration-300 ease-(--ease-out)" : ""} ${dark ? "" : "translate-y-3 rotate-90 opacity-0"}`}
      />
      <Icon
        name="sun"
        className={`absolute size-4 ${pressed ? "transition-[transform,opacity] duration-300 ease-(--ease-out)" : ""} ${dark ? "-translate-y-3 -rotate-90 opacity-0" : ""}`}
      />
    </button>
  );
}

// --- Reveal ---------------------------------------------------------------------------------------
/** Marks every [data-reveal] as shown when it scrolls into view (see globals.css). */
export function RevealObserver() {
  useEffect(() => {
    const items = document.querySelectorAll<HTMLElement>("[data-reveal]:not([data-shown])");
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.setAttribute("data-shown", "");
            io.unobserve(e.target);
          }
        }),
      { rootMargin: "0px 0px -10% 0px" },
    );
    items.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return null;
}

// --- Copy -----------------------------------------------------------------------------------------
export function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast(`${label} copied`);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  }
  return (
    <button type="button" onClick={copy} className="btn btn-icon relative" aria-label={`Copy ${label}`}>
      <Icon name="copy" className={`absolute transition-[transform,opacity] duration-200 ${copied ? "scale-50 opacity-0" : ""}`} />
      <Icon
        name="check"
        className={`absolute text-success transition-[transform,opacity] duration-200 ${copied ? "" : "scale-50 opacity-0"}`}
      />
    </button>
  );
}

// --- Toasts ---------------------------------------------------------------------------------------
// At most three. Each enters from below (.toast, a CSS transition), stays 3.2s, then gets
// [data-leaving] so it leaves the same way, and is removed once that 200ms exit is done.
type Toast = { id: number; text: string; tone: "default" | "danger"; leaving?: boolean };
let toasts: Toast[] = [];
const toastListeners = new Set<() => void>();
const emit = () => toastListeners.forEach((l) => l());

export function toast(text: string, tone: Toast["tone"] = "default") {
  const t: Toast = { id: Date.now() + Math.random(), text, tone };
  toasts = [...toasts.slice(-2), t];
  emit();
  setTimeout(() => {
    toasts = toasts.map((x) => (x.id === t.id ? { ...x, leaving: true } : x));
    emit();
    setTimeout(() => {
      toasts = toasts.filter((x) => x.id !== t.id);
      emit();
    }, 200);
  }, 3200);
}

export function Toaster() {
  const list = useSyncExternalStore(
    (cb) => (toastListeners.add(cb), () => toastListeners.delete(cb)),
    () => toasts,
    () => toasts,
  );
  return (
    <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-[70] flex flex-col items-end gap-2">
      {list.map((t) => (
        <div
          key={t.id}
          data-leaving={t.leaving ? "" : undefined}
          className="toast overlay pointer-events-auto flex items-center gap-2 px-4 py-3 text-sm"
          role={t.tone === "danger" ? "alert" : "status"}
        >
          <Icon
            name={t.tone === "danger" ? "alert-circle" : "check-circle"}
            className={t.tone === "danger" ? "text-danger" : "text-success"}
          />
          {t.text}
        </div>
      ))}
    </div>
  );
}
