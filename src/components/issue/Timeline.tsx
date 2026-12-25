// The issue's conversation, drawn like GitHub's: comment boxes with an avatar and a header
// bar, and small timeline events (state changes) on the vertical line between them.

import Link from "next/link";
import type { Status, TimelineEvent } from "@/lib/api";
import { STATUS, ago, dateTime } from "@/lib/format";
import { Icon, type IconName } from "../ui/Icon";
import { Avatar } from "../ui/primitives";
import { Markdown } from "../ui/Markdown";

/** Pick an icon for a state event from its wording. */
function stateIcon(body: string): { icon: IconName; tone: string } {
  const b = body.toLowerCase();
  const to = (Object.keys(STATUS) as Status[]).find((s) => b.includes(`-> ${s}`) || b.endsWith(s));
  if (b.includes("assign")) return { icon: "person", tone: "tone-blue" };
  if (b.includes("label")) return { icon: "sparkle", tone: "tone-gray" };
  if (to === "done") return { icon: "issue-closed", tone: "tone-purple" };
  if (to === "in_review") return { icon: "pr", tone: "tone-pink" };
  if (to === "stalled" || to === "needs_maintainer") return { icon: "alert", tone: to === "stalled" ? "tone-orange" : "tone-red" };
  if (to === "bidding") return { icon: "issue-open", tone: "tone-green" };
  return { icon: "dot-fill", tone: to ? STATUS[to].tone : "tone-gray" };
}

export function Timeline({ events, now, opener }: { events: TimelineEvent[]; now: string; opener: React.ReactNode }) {
  return (
    <ol className="relative">
      {/* The vertical line every GitHub timeline hangs from. */}
      <span aria-hidden className="absolute top-0 bottom-0 left-[19px] w-0.5 bg-line md:left-[59px]" />
      <li className="relative">{opener}</li>
      {events.map((e) =>
        e.kind === "state" ? (
          <li key={e.id} className="relative flex items-center gap-3 py-3 pl-[7px] text-sm md:pl-[47px]">
            {(() => {
              const s = stateIcon(e.body);
              return (
                <span
                  className={`${s.tone} relative z-10 inline-flex size-[26px] items-center justify-center rounded-full border-2 border-canvas bg-(--t-bg) text-(--t-fg) ring-1 ring-line`}
                >
                  <Icon name={s.icon} className="size-3.5" />
                </span>
              );
            })()}
            <span className="min-w-0 text-muted">
              <span className="text-fg">{e.actor === "system" ? "ClaimBot" : e.actor}</span>{" "}
              {e.body.replace(/^status: /, "changed the status: ")}
            </span>
            <time className="ml-auto shrink-0 text-xs text-muted" title={dateTime(e.at)}>
              {ago(e.at, now)}
            </time>
          </li>
        ) : (
          <li key={e.id} className="relative py-3">
            <Comment who={e.kind === "bot" ? "claimbot" : e.actor} bot={e.kind === "bot"} at={e.at} now={now} tag={e.tag} body={e.body} />
          </li>
        ),
      )}
    </ol>
  );
}

export function Comment({
  who,
  bot,
  at,
  now,
  tag,
  body,
  author = false,
}: {
  who: string;
  bot: boolean;
  at: string;
  now: string;
  tag?: string;
  body: string;
  author?: boolean;
}) {
  const ai = tag?.startsWith("AI:") || tag?.startsWith("rules:");
  return (
    <div className="flex gap-4">
      <Link href={bot ? "/rules" : `/contributors/${who}`} aria-label={bot ? "ClaimBot's rules" : `${who}'s record`} className="relative z-10 hidden shrink-0 md:block">
        <Avatar login={who} size="lg" />
      </Link>
      <div className={`min-w-0 flex-1 rounded-md border ${author ? "border-accent-em/50" : "border-line"} bg-canvas`}>
        <div
          className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-t-md border-b px-4 py-2 text-sm ${author ? "border-accent-em/40 bg-accent-muted" : "border-line bg-subtle"}`}
        >
          <Avatar login={who} size="sm" className="md:hidden" />
          <strong className="font-semibold">{bot ? "ClaimBot" : who}</strong>
          {bot && <span className="label px-1 text-xs">bot</span>}
          <span className="text-muted">
            commented <time title={dateTime(at)}>{ago(at, now)}</time>
          </span>
          {tag && (
            <span className={`label ml-auto ${ai ? "tone-purple" : ""}`} title={ai ? "How the agent understood this reply" : undefined}>
              {ai && <Icon name="sparkle" className="size-3" />}
              {tag}
            </span>
          )}
        </div>
        <div className="px-4 py-3">
          <Markdown text={body} />
        </div>
      </div>
    </div>
  );
}
