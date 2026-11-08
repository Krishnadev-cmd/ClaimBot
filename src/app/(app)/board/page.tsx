import Link from "next/link";
import { BoardView } from "@/components/board/BoardView";
import { LoadDemo } from "@/components/board/LoadDemo";

import { Icon, type IconName } from "@/components/ui/Icon";
import { Blankslate } from "@/components/ui/primitives";
import type { Status } from "@/lib/api";
import { ATTENTION, inWords } from "@/lib/format";
import { getHealth, getRules, listIssues } from "@/server/queries";
import { requireSession } from "@/server/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Board" };

export default async function BoardPage() {
  const me = await requireSession();
  const [issues, health] = await Promise.all([listIssues(), getHealth()]);
  const rules = getRules();
  const n = (s: Status[]) => issues.filter((i) => s.includes(i.status)).length;

  const stats: { label: string; value: number; icon: IconName; tone: string }[] = [
    { label: "Open for bids", value: n(["bidding"]), icon: "issue-open", tone: "tone-green" },
    { label: "Being worked on", value: n(["assigned", "in_progress", "blocked", "stalled"]), icon: "clock", tone: "tone-blue" },
    { label: "Needs attention", value: n(ATTENTION), icon: "alert", tone: "tone-orange" },
    { label: "Done", value: n(["done"]), icon: "issue-closed", tone: "tone-purple" },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Board</h1>
          <p className="mt-1 text-sm text-muted">
            Issues labelled <span className="label tone-green align-middle">{rules.trigger_label}</span> are auctioned for{" "}
            {inWords(rules.bidding_window_hours)}, then the agent checks in every {inWords(rules.checkin_every_hours)}.
          </p>
        </div>
      </div>

      <dl className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className={`${s.tone} flex items-center gap-3 bg-canvas px-4 py-3`}>
            <span className="inline-flex size-9 items-center justify-center rounded-md bg-(--t-bg) text-(--t-fg)">
              <Icon name={s.icon} />
            </span>
            <div>
              <dd className="text-xl font-semibold">{s.value}</dd>
              <dt className="mt-1 text-xs text-muted">{s.label}</dt>
            </div>
          </div>
        ))}
      </dl>

      {issues.length === 0 ? (
        <div className="box ">
          <Blankslate
            icon="board"
            title="No issues on the board yet"
            action={
              health.mode === "simulate" ? (
                <LoadDemo />
              ) : me.role === "admin" ? (
                <Link href="/admin" className="btn">
                  Choose repositories
                </Link>
              ) : undefined
            }
          >
            {health.mode === "simulate"
              ? "Load the demo story to see four issues that exercise every rule, or create one with New issue in the yellow bar."
              : `Add the “${rules.trigger_label}” label to an issue in a repository ClaimBot watches, and it appears here.`}
          </Blankslate>
        </div>
      ) : (
        <BoardView issues={issues} now={health.now} me={me.login} />
      )}
    </div>
  );
}
