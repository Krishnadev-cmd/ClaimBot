// Small building blocks used on every page: avatar, status label, issue state icon, logo,
// section heading. Server-safe (no hooks), so server pages render them directly.

import Link from "next/link";
import type { Status } from "@/lib/api";
import { FINISHED, STATUS } from "@/lib/format";
import { Icon } from "./Icon";

// --- Avatar ------------------------------------------------------------------------------------
const AVATAR_TONES = ["tone-purple", "tone-blue", "tone-green", "tone-yellow", "tone-red", "tone-teal", "tone-pink", "tone-orange"];
const AVATAR_SIZES = {
  xs: "size-4 text-xs",
  sm: "size-5 text-xs",
  md: "size-8 text-xs",
  lg: "size-10 text-sm",
  xl: "size-[180px] text-6xl",
  "2xl": "size-24 text-3xl",
};

function toneFor(login: string) {
  let hash = 0;
  for (const ch of login.toLowerCase()) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

/** A GitHub avatar when we have its URL (production), otherwise initials on a tone. */
export function Avatar({
  login,
  src,
  size = "md",
  className = "",
}: {
  login: string;
  src?: string | null;
  size?: keyof typeof AVATAR_SIZES;
  className?: string;
}) {
  const dims = AVATAR_SIZES[size];
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- small remote avatars need no optimisation
    return <img src={src} alt="" className={`${dims} shrink-0 rounded-full bg-subtle ring-1 ring-line ${className}`} />;
  }
  const bot = login === "claimbot" || login === "system";
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold uppercase ring-1 ring-line ${dims} ${
        bot ? "bg-fg text-canvas" : `${toneFor(login)} bg-(--t-bg) text-(--t-fg)`
      } ${className}`}
    >
      {bot ? <Icon name="bolt" className="size-[55%]" /> : login.slice(0, size === "xs" || size === "sm" ? 1 : 2)}
    </span>
  );
}

// --- Status ------------------------------------------------------------------------------------
export function StatusLabel({ status, size = "md" }: { status: Status; size?: "sm" | "md" }) {
  const s = STATUS[status] ?? STATUS.cancelled;
  return (
    <span title={s.hint} className={`label ${s.tone} ${size === "sm" ? "px-1 text-xs" : ""}`}>
      <span className="label-dot size-1.5" />
      {s.label}
    </span>
  );
}

/** GitHub's issue state icon: open (green circle), closed (purple check), not planned (grey). */
export function IssueIcon({ status, className = "size-4" }: { status: Status; className?: string }) {
  if (status === "done") return <Icon name="issue-closed" className={`${className} text-done`} />;
  if (status === "cancelled") return <Icon name="skip" className={`${className} text-muted`} />;
  if (status === "needs_maintainer") return <Icon name="alert" className={`${className} text-danger`} />;
  if (status === "in_review") return <Icon name="pr" className={`${className} text-success`} />;
  return <Icon name="issue-open" className={`${className} ${FINISHED.includes(status) ? "text-muted" : "text-success"}`} />;
}

/** The big GitHub state pill on the issue page: "Open" green, "Closed" purple. */
export function StatePill({ status }: { status: Status }) {
  const closed = FINISHED.includes(status);
  const cls = status === "done" ? "bg-[#8250df] dark:bg-[#8957e5]" : closed ? "bg-[#59636e] dark:bg-[#656c76]" : "bg-success-em";
  return (
    <span className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-sm font-medium text-white ${cls}`}>
      <Icon name={status === "done" ? "issue-closed" : closed ? "skip" : "issue-open"} />
      {status === "done" ? "Closed" : closed ? "Closed" : "Open"}
    </span>
  );
}

// --- Logo ----------------------------------------------------------------------------------------
/** The ClaimBot mark: a claimed slot, three rows with the middle one filled in green. */
export function LogoMark({ className = "size-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className}>
      <rect width="32" height="32" rx="8" className="fill-fg" />
      <rect x="7" y="8" width="18" height="3.5" rx="1.75" className="fill-canvas" opacity="0.45" />
      <rect x="7" y="14.25" width="18" height="3.5" rx="1.75" fill="#3fb950" />
      <rect x="7" y="20.5" width="11" height="3.5" rx="1.75" className="fill-canvas" opacity="0.45" />
    </svg>
  );
}

export function Logo({ href = "/", label = true }: { href?: string; label?: boolean }) {
  return (
    <Link href={href} aria-label="ClaimBot" className="group flex items-center gap-2 rounded-md">
      <LogoMark className="size-8 transition-transform duration-150 ease-(--ease-out) group-active:scale-95" />
      {label && <span className="text-sm font-semibold tracking-tight">ClaimBot</span>}
    </Link>
  );
}

// --- Layout helpers --------------------------------------------------------------------------------
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  i?: number;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Blankslate({
  icon,
  title,
  children,
  action,
}: {
  icon: Parameters<typeof Icon>[0]["name"];
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <span className="mb-4 inline-flex size-12 items-center justify-center rounded-full bg-subtle text-muted ring-1 ring-line">
        <Icon name={icon} className="size-6" />
      </span>
      <h3 className="text-base font-semibold">{title}</h3>
      {children && <p className="mt-1 max-w-sm text-sm text-pretty text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export const order = (i: number) => ({ "--i": i }) as React.CSSProperties;
