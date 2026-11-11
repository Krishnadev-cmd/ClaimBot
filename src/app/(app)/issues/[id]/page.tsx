// One issue, laid out like GitHub's issue page:
// title + #number, state pill and a one-line summary
// left the conversation (description first, then comments and events), then the composer
// right sidebar sections: holder, deadline, labels, offers, previous holders, PR (dev)

import Link from "next/link";
import { notFound } from "next/navigation";
import { DeadlineBar } from "@/components/charts/Charts";
import { Composer, PrActions } from "@/components/issue/Composer";
import { Offers } from "@/components/issue/Offers";
import { BidPanel } from "@/components/me/BidPanel";
import { CheckinReply, WatchButton } from "@/components/me/MeActions";
import { Comment, Timeline } from "@/components/issue/Timeline";
import { Icon } from "@/components/ui/Icon";
import { Avatar, StatePill, StatusLabel } from "@/components/ui/primitives";
import { FINISHED, OUTCOME, STATUS, dateTime, duration, promise, until } from "@/lib/format";
import { watching } from "@/server/me";
import { getHealth, getIssue, getRules, getSimState } from "@/server/queries";
import { requireSession } from "@/server/session";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const issue = Number.isInteger(Number(id)) ? await getIssue(Number(id)).catch(() => null) : null;
  return { title: issue ? `${issue.title} · #${issue.number}` : "Issue" };
}

export default async function IssuePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const issue = Number.isInteger(Number(id)) ? await getIssue(Number(id)) : null;
  if (!issue) notFound();

  const me = await requireSession();
  const health = await getHealth();
  const watched = (await watching(me.login)).has(issue.id);
  const rules = getRules();
  const sim = health.mode === "simulate" ? getSimState() : null;
  const a = issue.holder_assignment;
  const past = issue.assignments.filter((x) => x.ended_at);
  const opener = issue.events[0]?.at ?? issue.created_at;
  const finished = FINISHED.includes(issue.status);
  const iHold = !!a && a.login.toLowerCase() === me.login.toLowerCase();
  const myOffer = issue.bids.find((b) => b.round === issue.round && b.login.toLowerCase() === me.login.toLowerCase());
  const myBid = !!myOffer;

  return (
    <article>
      {/* --- Header ------------------------------------------------------------------------ */}
      <header className="border-b border-line pb-4">
        <div className="mb-3 flex items-center gap-2 text-sm">
          <Link href="/board" className="inline-flex items-center gap-1 text-muted hover:text-accent">
            <Icon name="chevron-right" className="size-3.5 rotate-180" /> Board
          </Link>
          <span className="ml-auto" />
          {!finished && <WatchButton issueId={issue.id} watching={watched} size="sm" />}
          {issue.url && (
            <a href={issue.url} target="_blank" rel="noreferrer" className="btn btn-sm">
              <Icon name="github" className="size-3.5" /> View on GitHub
            </a>
          )}
        </div>
        <h1 className="text-2xl font-normal text-balance md:text-3xl">
          {issue.title} <span className="font-light text-muted">#{issue.number}</span>
        </h1>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted">
          <StatePill status={issue.status} />
          <StatusLabel status={issue.status} />
          <span>
            {issue.status === "bidding" && issue.bidding_closes_at ? (
              <>
                Round {issue.round} · {issue.bids.filter((b) => b.round === issue.round).length} sealed offers · closes{" "}
                <time title={dateTime(issue.bidding_closes_at)}>{until(issue.bidding_closes_at, health.now)}</time>
              </>
            ) : a ? (
              <>
                <strong className="text-fg">{a.login}</strong> {a.adopted ? "was already assigned" : `won round ${a.round}`} ·{" "}
                {STATUS[issue.status].hint.toLowerCase()}
              </>
            ) : (
              STATUS[issue.status].hint
            )}
          </span>
        </div>
      </header>

      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_296px]">
        {/* --- Conversation ----------------------------------------------------------------- */}
        <div className="min-w-0">
          <Timeline
            events={issue.events}
            now={health.now}
            opener={
              <div className="pb-3">
                <Comment who="maintainer" bot={false} author at={opener} now={health.now} body={issue.body || "No description provided."} />
              </div>
            }
          />
          {sim && !finished && (
            <div className="mt-4 border-t-2 border-line pt-6">
              <Composer issueId={issue.id} status={issue.status} holder={issue.holder} people={sim.people} />
            </div>
          )}
          {finished && (
            <p className="mt-4 flex items-center gap-2 border-t-2 border-line pt-6 text-sm text-muted">
              <Icon name="lock" /> This issue is finished. Adding the label again starts a fresh round.
            </p>
          )}
        </div>

        {/* --- Sidebar ------------------------------------------------------------------------- */}
        <aside className="divide-y divide-line-muted text-sm">
          {issue.status === "bidding" && (
            <Section title={myBid ? "Your offer" : "Claim this issue"}>
              {myOffer ? (
                <p className="flex items-start gap-2 text-sm">
                  <Icon name="check-circle" className="mt-0.5 text-success" />
                  <span>
                    You offered <strong>{promise(myOffer.promised_hours)}</strong>. It stays sealed until the round closes
                    {issue.bidding_closes_at ? ` ${until(issue.bidding_closes_at, health.now)}` : ""}.
                  </span>
                </p>
              ) : (
                <BidPanel issueId={issue.id} maxHours={rules.max_claim_days * 24} />
              )}
            </Section>
          )}
          {iHold && !finished && issue.status !== "in_review" && (
            <Section title="Your update">
              <CheckinReply issueId={issue.id} waiting={!!a?.waiting_since} />
            </Section>
          )}

          <Section title="Holder">
            {a ? (
              <div>
                <Link href={`/contributors/${a.login}`} className="flex items-center gap-2 font-semibold hover:text-accent">
                  <Avatar login={a.login} size="sm" /> {a.login}
                </Link>
                {issue.status !== "in_review" ? (
                  <div className="mt-3 space-y-1">
                    <DeadlineBar from={a.assigned_at} to={a.due_at} now={health.now} />
                    <p className={`flex justify-between text-xs ${a.hours_left < 0 ? "font-semibold text-danger" : "text-muted"}`}>
                      <span>promised {promise(a.promised_hours)}</span>
                      <span>{a.hours_left < 0 ? `${duration(a.hours_left)} overdue` : `${duration(a.hours_left)} left`}</span>
                    </p>
                  </div>
                ) : (
                  <p className="mt-2 inline-flex items-center gap-1 text-xs text-muted">
                    <Icon name="pr" className="size-3.5 text-success" /> PR #{a.pr_number} open · clock paused
                  </p>
                )}
                <dl className="mt-3 grid grid-cols-2 gap-y-1 text-xs">
                  <dt className="text-muted">Check ins</dt>
                  <dd className="text-right tabular-nums">{a.checkins}</dd>
                  <dt className="text-muted">Extensions</dt>
                  <dd className="text-right tabular-nums">
                    {a.extensions} of {rules.max_extensions}
                  </dd>
                  {a.next_checkin_at && !a.waiting_since && (
                    <>
                      <dt className="text-muted">Next check in</dt>
                      <dd className="text-right">{until(a.next_checkin_at, health.now)}</dd>
                    </>
                  )}
                  {a.last_verdict && (
                    <>
                      <dt className="text-muted">Last reply read as</dt>
                      <dd className="text-right">{a.last_verdict.replace(/_/g, " ")}</dd>
                    </>
                  )}
                </dl>
                {a.waiting_since && (
                  <p className="tone-orange mt-3 flex items-start gap-2 rounded-md border border-(--t-bd) bg-(--t-bg) px-2 py-2 text-xs">
                    <span className="label-dot mt-1" />
                    The agent asked {until(a.waiting_since, health.now).replace(" ago", "")} ago and is waiting for a reply.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-muted">{issue.status === "bidding" ? "No one yet, bidding is open" : "No one"}</p>
            )}
          </Section>

          <Section title="Labels">
            <div className="flex flex-wrap gap-1">
              <span className="label tone-green">{rules.trigger_label}</span>
              <span className={`label ${STATUS[issue.status].tone}`}>
                {rules.status_label_prefix} {STATUS[issue.status].label.toLowerCase()}
              </span>
            </div>
          </Section>

          <Section title={`Offers · round ${issue.round}`}>
            <Offers
              bids={issue.bids}
              round={issue.round}
              open={issue.status === "bidding"}
              weights={[rules.weight_trust, rules.weight_speed, rules.weight_load]}
            />
          </Section>

          {sim && a && !finished && (
            <Section title={`${a.login}'s pull request`} badge="dev">
              <PrActions issueId={issue.id} status={issue.status} holder={a.login} prNumber={a.pr_number} />
            </Section>
          )}

          {past.length > 0 && (
            <Section title="Previous holders">
              <ul className="space-y-2">
                {past.map((p) => (
                  <li key={p.id} className="flex items-center gap-2">
                    <Avatar login={p.login} size="sm" />
                    <Link href={`/contributors/${p.login}`} className="hover:text-accent">
                      {p.login}
                    </Link>
                    <span className="text-xs text-muted">r{p.round}</span>
                    <span className={`label ml-auto ${OUTCOME[p.outcome ?? ""]?.tone ?? ""}`}>
                      {OUTCOME[p.outcome ?? ""]?.label ?? p.outcome}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Details">
            <dl className="grid grid-cols-2 gap-y-1 text-xs">
              <dt className="text-muted">Repository</dt>
              <dd className="truncate text-right">{issue.repo}</dd>
              <dt className="text-muted">Opened</dt>
              <dd className="text-right" title={dateTime(issue.created_at)}>
                {until(issue.created_at, health.now)}
              </dd>
              <dt className="text-muted">Updated</dt>
              <dd className="text-right">{until(issue.updated_at, health.now)}</dd>
            </dl>
          </Section>
        </aside>
      </div>
    </article>
  );
}

function Section({ title, badge, children }: { title: string; badge?: string; children: React.ReactNode }) {
  return (
    <section className="py-4 first:pt-0">
      <h2 className="mb-2 flex items-center gap-2 text-xs font-semibold text-muted">
        {title}
        {badge && <span className="label px-1 text-xs">{badge}</span>}
      </h2>
      {children}
    </section>
  );
}
