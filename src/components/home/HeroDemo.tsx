"use client";

// The hero visual: a GitHub issue that plays the whole ClaimBot story, one beat every 1.6s.
// Purpose: explanation (marketing only). Each new beat settles in (.beat-in, 400ms ease-out),
// the status label changes with it, and the thread follows the newest beat. It pauses while
// hovered or off screen, and reduced motion shows the finished story without playing it.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Status } from "@/lib/api";
import { STATUS } from "@/lib/format";
import { Icon, type IconName } from "../ui/Icon";
import { Avatar } from "../ui/primitives";

type Beat =
  | { kind: "comment"; who: string; bot?: boolean; text: React.ReactNode; tag?: string }
  | { kind: "event"; icon: IconName; tone: string; text: React.ReactNode }
  | { kind: "scores" };

const BEATS: { beat: Beat; status: Status }[] = [
  {
    status: "bidding",
    beat: {
      kind: "comment",
      who: "claimbot",
      bot: true,
      text: (
        <>
          Open for claims, round 1. Comment <code>/claim 3 days</code> with how long you need. Offers stay sealed for 48 hours.
        </>
      ),
    },
  },
  { status: "bidding", beat: { kind: "comment", who: "ben", text: <code>/claim 1 day</code> } },
  {
    status: "bidding",
    beat: {
      kind: "comment",
      who: "ann",
      text: (
        <>
          <code>/claim 3 days</code> I wrote the date utilities
        </>
      ),
    },
  },
  { status: "bidding", beat: { kind: "scores" } },
  {
    status: "assigned",
    beat: {
      kind: "event",
      icon: "person",
      tone: "tone-blue",
      text: (
        <>
          <b className="text-fg">ClaimBot</b> assigned <b className="text-fg">ann</b>
        </>
      ),
    },
  },
  {
    status: "assigned",
    beat: {
      kind: "comment",
      who: "claimbot",
      bot: true,
      text: (
        <>
          Hi <b>@ann</b>, how is it going? A short reply is enough.
        </>
      ),
      tag: "check in",
    },
  },
  {
    status: "stalled",
    beat: {
      kind: "event",
      icon: "alert",
      tone: "tone-orange",
      text: (
        <>
          No reply after 24 hours, marked <b className="text-fg">stalled</b>
        </>
      ),
    },
  },
  {
    status: "in_progress",
    beat: { kind: "comment", who: "ann", text: "Sorry, I was travelling. Could I get 2 more days?", tag: "AI: needs time" },
  },
  {
    status: "in_review",
    beat: {
      kind: "event",
      icon: "pr",
      tone: "tone-pink",
      text: (
        <>
          <b className="text-fg">ann</b> opened PR #142 “Fixes #101”, the clock pauses
        </>
      ),
    },
  },
  {
    status: "done",
    beat: {
      kind: "event",
      icon: "merge",
      tone: "tone-purple",
      text: (
        <>
          Merged on time, trust <b className="text-fg">0.86 → 0.90</b>
        </>
      ),
    },
  },
];

const REDUCED = "(prefers-reduced-motion: reduce)";
const subscribeReduced = (cb: () => void) => {
  const m = matchMedia(REDUCED);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};

export function HeroDemo() {
  const reduced = useSyncExternalStore(
    subscribeReduced,
    () => matchMedia(REDUCED).matches,
    () => false,
  );
  const [playing, setStep] = useState(0);
  const step = reduced ? BEATS.length - 1 : playing;
  const paused = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  const thread = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (reduced) return;
    let visible = true;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    if (box.current) io.observe(box.current);
    const id = setInterval(() => {
      if (paused.current || !visible) return;
      setStep((s) => (s + 1 >= BEATS.length + 2 ? 0 : s + 1)); // two beats of rest on the last frame
    }, 1600);
    return () => {
      clearInterval(id);
      io.disconnect();
    };
  }, [reduced]);

  useEffect(() => {
    const el = thread.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: reduced ? "auto" : "smooth" });
  }, [step, reduced]);

  const shown = BEATS.slice(0, Math.min(step, BEATS.length - 1) + 1);
  const status = shown[shown.length - 1].status;
  const s = STATUS[status];
  const assigned = step >= BEATS.findIndex((b) => b.status === "assigned");
  const closed = status === "done";

  return (
    <div
      ref={box}
      onMouseEnter={() => (paused.current = true)}
      onMouseLeave={() => (paused.current = false)}
      className="overflow-hidden rounded-xl border border-line bg-canvas text-left"
      aria-label="A ClaimBot issue, playing from bidding to merge"
    >
      {/* Repository header, as on GitHub */}
      <div className="flex items-center gap-2 border-b border-line bg-inset px-4 py-3 text-sm">
        <Icon name="repo" className="text-muted" />
        <span className="text-muted">harborbooks</span>
        <span className="text-muted">/</span>
        <span className="font-semibold">ledger</span>
        <span className="ml-4 hidden items-center gap-2 border-b-2 border-[#fd8c73] pb-1 text-fg sm:inline-flex">
          <Icon name="issue-open" className="text-muted" /> Issues
        </span>
        <span className="ml-auto hidden text-xs text-muted sm:inline">Pauses while you hover</span>
      </div>

      <div className="grid md:grid-cols-[minmax(0,1fr)_224px]">
        <div className="min-w-0 p-6">
          <h3 className="text-xl sm:text-2xl">
            Invoice dates show in the wrong timezone <span className="text-muted">#101</span>
          </h3>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`inline-flex h-6 items-center gap-1 rounded-full px-3 font-semibold text-white transition-colors duration-300 ${closed ? "bg-[#8957e5]" : "bg-success-em"}`}
            >
              <Icon name={closed ? "issue-closed" : "issue-open"} className="size-3" /> {closed ? "Closed" : "Open"}
            </span>
            <span key={status} className={`label beat-in ${s.tone}`}>
              <span className="label-dot size-2" />
              {s.label}
            </span>
          </div>

          <ol ref={thread} className="mt-4 h-80 space-y-3 overflow-hidden pt-2" aria-live="off">
            {shown.map(({ beat }, i) => (
              <li key={i} className="beat-in">
                {beat.kind === "comment" ? (
                  <div className="flex gap-3">
                    <Avatar login={beat.who} size="md" />
                    <div className="min-w-0 flex-1 rounded-md border border-line">
                      <p className="flex items-center gap-2 rounded-t-md border-b border-line bg-subtle px-3 py-2 text-xs">
                        <b>{beat.bot ? "ClaimBot" : beat.who}</b>
                        {beat.bot && <span className="label h-5 px-2">bot</span>}
                        <span className="text-muted">just now</span>
                        {beat.tag && (
                          <span className={`label ml-auto h-5 px-2 ${beat.tag.startsWith("AI") ? "tone-purple" : ""}`}>{beat.tag}</span>
                        )}
                      </p>
                      <p className="markdown px-3 py-2 text-sm">{beat.text}</p>
                    </div>
                  </div>
                ) : beat.kind === "event" ? (
                  <p className="flex items-center gap-3 pl-1 text-sm text-muted">
                    <span className={`${beat.tone} inline-flex size-6 items-center justify-center rounded-full bg-(--t-bg) text-(--t-fg)`}>
                      <Icon name={beat.icon} className="size-3" />
                    </span>
                    <span>{beat.text}</span>
                  </p>
                ) : (
                  <div className="ml-12 rounded-md border border-line p-3">
                    <p className="mb-2 text-xs font-semibold">Round closed. Scores</p>
                    {[
                      ["ann", 0.77, true],
                      ["ben", 0.5, false],
                    ].map(([who, v, won]) => (
                      <div key={String(who)} className="mb-1 flex items-center gap-2 text-xs">
                        <span className="w-8 font-semibold">{who}</span>
                        <span className="h-1 flex-1 overflow-hidden rounded-full bg-neutral">
                          <span
                            className={`block h-full rounded-full ${won ? "bg-success" : "bg-muted"}`}
                            style={{ width: `${Number(v) * 100}%` }}
                          />
                        </span>
                        <span className="w-8 text-right font-mono">{Number(v).toFixed(2)}</span>
                        <span className="w-4">{won ? <Icon name="trophy" className="size-3 text-attention" /> : null}</span>
                      </div>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </div>

        <aside className="hidden space-y-4 border-line p-6 text-xs md:block md:border-l">
          <div>
            <p className="mb-2 font-semibold text-muted">Assignees</p>
            {assigned ? (
              <p className="flex items-center gap-2 font-semibold">
                <Avatar login="ann" size="sm" /> ann
              </p>
            ) : (
              <p className="text-muted">Bidding is open</p>
            )}
          </div>
          <div>
            <p className="mb-2 font-semibold text-muted">Labels</p>
            <div className="flex flex-wrap gap-1">
              <span className="label tone-green">help wanted</span>
              <span key={status} className={`label beat-in ${s.tone}`}>
                claimbot: {s.label.toLowerCase()}
              </span>
            </div>
          </div>
          <div>
            <p className="mb-2 font-semibold text-muted">Story</p>
            <div aria-hidden className="flex gap-1">
              {BEATS.map((_, i) => (
                <span
                  key={i}
                  className={`h-1 flex-1 rounded-full transition-colors duration-300 ${i <= step ? "bg-accent" : "bg-neutral"}`}
                />
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
