// Development only: every call ClaimBot would have made to GitHub, newest first, styled like
// GitHub's audit log.

import Link from "next/link";
import { notFound } from "next/navigation";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Blankslate, PageHeader } from "@/components/ui/primitives";
import { Markdown } from "@/components/ui/Markdown";
import { getSimState, listIssues } from "@/server/queries";
import { settings } from "@/server/runtime";

export const dynamic = "force-dynamic";
export const metadata = { title: "GitHub log" };

const KIND: Record<string, { icon: IconName; tone: string; verb: string }> = {
  comment: { icon: "comment", tone: "tone-blue", verb: "commented on" },
  assign: { icon: "person", tone: "tone-green", verb: "assigned" },
  unassign: { icon: "x", tone: "tone-red", verb: "unassigned" },
  add_label: { icon: "sparkle", tone: "tone-purple", verb: "added a label to" },
  remove_label: { icon: "x", tone: "tone-gray", verb: "removed a label from" },
};

export default async function GitHubLogPage() {
  if (settings().appEnv !== "development") notFound();
  const sim = getSimState();
  const issues = await listIssues();
  const idOf = (n: number) => issues.find((i) => i.number === n)?.id;

  return (
    <div>
      <PageHeader
        title="GitHub log"
        description={`What ClaimBot would have done on ${sim.repo}, newest first. In production these are real API calls.`}
      />
      {sim.github_log.length === 0 ? (
        <div className="box">
          <Blankslate icon="log" title="No calls yet">
            Load the demo story or create an issue, and ClaimBot&apos;s GitHub calls appear here.
          </Blankslate>
        </div>
      ) : (
        <ol className="box overflow-hidden">
          {sim.github_log.map((c, i) => {
            const k = KIND[c.action] ?? { icon: "dot-fill" as const, tone: "tone-gray", verb: c.action };
            const id = idOf(c.number);
            return (
              <li key={i} className="flex gap-3 border-t border-line-muted px-4 py-3 first:border-0">
                <span
                  className={`${k.tone} mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-(--t-bg) text-(--t-fg)`}
                >
                  <Icon name={k.icon} className="size-3.5" />
                </span>
                <div className="min-w-0 flex-1 text-sm">
                  <p>
                    <strong>claimbot</strong> <span className="text-muted">{k.verb}</span>{" "}
                    {id ? (
                      <Link href={`/issues/${id}`} className="link">
                        #{c.number}
                      </Link>
                    ) : (
                      `#${c.number}`
                    )}
                    {c.login && (
                      <>
                        {" "}
                        · <strong>{c.login}</strong>
                      </>
                    )}
                    {c.label && (
                      <>
                        {" "}
                        · <span className="label ml-1">{c.label}</span>
                      </>
                    )}
                  </p>
                  {c.body && (
                    <details className="group mt-1">
                      <summary className="cursor-pointer list-none text-xs text-muted hover:text-accent">
                        <Icon name="chevron-right" className="mr-1 inline size-3 transition-transform group-open:rotate-90" />
                        {c.body.split("\n")[0].slice(0, 120)}
                      </summary>
                      <div className="mt-2 rounded-md border border-line bg-subtle p-3">
                        <Markdown text={c.body} />
                      </div>
                    </details>
                  )}
                </div>
                <span className="font-mono text-xs text-muted">{c.action}</span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
