// "Your work": the signed-in person's page, laid out like a GitHub profile.

import Link from "next/link";
import { DeadlineBar, TrustLine, TrustRing } from "@/components/charts/Charts";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Avatar, Blankslate, IssueIcon, StatusLabel } from "@/components/ui/primitives";
import { OUTCOME, duration, promise, until } from "@/lib/format";
import { getHealth, getMyWork, getRules } from "@/server/queries";
import { requireSession } from "@/server/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your work" };

export default async function MePage() {
  const me = await requireSession();
  const [work, health] = await Promise.all([getMyWork(me.login), getHealth()]);
  const rules = getRules();
  const r = work.record;
  const holding = r?.assignments.filter((x) => !x.assignment.ended_at) ?? [];
  const finished = r?.assignments.filter((x) => x.assignment.ended_at) ?? [];
  const now = health.now;

  return (
    <div className="grid gap-8 md:grid-cols-[256px_minmax(0,1fr)] lg:grid-cols-[296px_minmax(0,1fr)]">
      {/* --- Profile ------------------------------------------------------------------------ */}
      <aside className="space-y-4">
        <div className="flex items-center gap-4 md:block">
          <Avatar
            login={me.login}
            src={me.avatar}
            size="2xl"
            className="md:aspect-square md:h-auto! md:w-full! md:max-w-[296px] md:text-7xl!"
          />
          <div className="md:mt-4">
            <h1 className="text-2xl font-semibold">{me.name}</h1>
            <p className="text-xl font-light text-muted">{me.login}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          {me.role === "admin" && (
            <span className="label tone-purple">
              <Icon name="shield" className="size-3" />
              Admin
            </span>
          )}
          <span className="label">{r ? `${r.active} of ${rules.max_active_issues} slots in use` : "New contributor"}</span>
        </div>

        <div className="box flex items-center gap-4 p-4">
          <TrustRing value={r?.trust ?? 0.5} size={96} />
          <p className="text-xs text-pretty text-muted">
            Everyone starts at <strong className="text-fg">0.50</strong>. Finishing on time raises it; going quiet costs the most.
          </p>
        </div>

        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line">
          {[
            { label: "On time", value: r?.on_time ?? 0, cls: "text-success" },
            { label: "Late", value: r?.late ?? 0, cls: "text-attention" },
            { label: "Handed back", value: r?.withdrew ?? 0, cls: "text-fg" },
            { label: "Went quiet", value: r?.abandoned ?? 0, cls: "text-danger" },
          ].map((s) => (
            <div key={s.label} className="bg-canvas px-3 py-2">
              <dt className="text-xs text-muted">{s.label}</dt>
              <dd className={`text-lg font-semibold tabular-nums ${s.cls}`}>{s.value}</dd>
            </div>
          ))}
        </dl>

        {r && r.history.length > 0 && (
          <div className="box p-3">
            <p className="mb-1 text-xs font-semibold text-muted">Trust over time</p>
            <TrustLine history={r.history} />
          </div>
        )}
      </aside>

      {/* --- Work ------------------------------------------------------------------------------ */}
      <div className="min-w-0 space-y-6">
        <Group title="Holding now" icon="person" count={holding.length} i={1}>
          {holding.length === 0 ? (
            <Blankslate icon="issue-open" title="You are not holding an issue">
              Pick one from the list below and comment <code className="kbd">/claim 3 days</code> on it.
            </Blankslate>
          ) : (
            <div className="grid gap-3 p-3 sm:grid-cols-2">
              {holding.map(({ issue_id, repo, number, title, status, assignment: a }) => (
                <Link key={a.id} href={`/issues/${issue_id}`} className="lift flex flex-col rounded-md border border-line p-4">
                  <p className="flex items-center gap-1 text-xs text-muted">
                    <IssueIcon status={status} className="size-3.5" />
                    {repo} #{number}
                  </p>
                  <h3 className="mt-1 font-semibold text-accent">{title}</h3>
                  <div className="mt-2">
                    <StatusLabel status={status} size="sm" />
                  </div>
                  <div className="mt-auto pt-4">
                    {status === "in_review" ? (
                      <p className="text-xs text-muted">PR open · clock paused</p>
                    ) : (
                      <>
                        <DeadlineBar from={a.assigned_at} to={a.due_at} now={now} />
                        <p className={`mt-1 flex justify-between text-xs ${a.hours_left < 0 ? "font-semibold text-danger" : "text-muted"}`}>
                          <span>promised {promise(a.promised_hours)}</span>
                          <span>{a.hours_left < 0 ? `${duration(a.hours_left)} overdue` : `${duration(a.hours_left)} left`}</span>
                        </p>
                      </>
                    )}
                    {a.waiting_since && (
                      <p className="mt-2 flex items-center gap-1 text-xs font-medium text-severe">
                        <span className="size-1.5 rounded-full bg-severe" /> The agent is waiting for your reply
                      </p>
                    )}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Group>

        <Group title="Your open offers" icon="hourglass" count={work.offers.length} i={2}>
          {work.offers.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted">No offers waiting on a round.</p>
          ) : (
            work.offers.map(({ issue, bid }) => (
              <Row
                key={bid.id}
                href={`/issues/${issue.id}`}
                status={issue.status}
                title={issue.title}
                meta={`#${issue.number} · you offered ${promise(bid.promised_hours)} · ${issue.offers} offer${issue.offers === 1 ? "" : "s"} · closes ${issue.bidding_closes_at ? until(issue.bidding_closes_at, now) : "soon"}`}
              />
            ))
          )}
        </Group>

        <Group title="Open for bids" icon="issue-open" count={work.open_to_bid.length} i={3}>
          {work.open_to_bid.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted">Nothing is open for bids right now.</p>
          ) : (
            work.open_to_bid.map((issue) => (
              <Row
                key={issue.id}
                href={`/issues/${issue.id}`}
                status={issue.status}
                title={issue.title}
                meta={`#${issue.number} · ${issue.offers} offer${issue.offers === 1 ? "" : "s"} · closes ${issue.bidding_closes_at ? until(issue.bidding_closes_at, now) : "soon"}`}
                action={
                  <span className="btn btn-sm">
                    Bid <Icon name="arrow-right" className="size-3.5" />
                  </span>
                }
              />
            ))
          )}
        </Group>

        {finished.length > 0 && (
          <Group title="History" icon="history" count={finished.length} i={4}>
            {finished.map(({ issue_id, number, title, status, assignment: a }) => (
              <Row
                key={a.id}
                href={`/issues/${issue_id}`}
                status={status}
                title={title}
                meta={`#${number} · round ${a.round} · promised ${promise(a.promised_hours)}`}
                action={
                  <span className={`label ${OUTCOME[a.outcome ?? ""]?.tone ?? ""}`}>{OUTCOME[a.outcome ?? ""]?.label ?? a.outcome}</span>
                }
              />
            ))}
          </Group>
        )}
      </div>
    </div>
  );
}

function Group({ title, icon, count, children }: { title: string; icon: IconName; count: number; i: number; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 flex items-center gap-2 text-base font-semibold">
        <Icon name={icon} className="text-muted" /> {title} <span className="counter">{count}</span>
      </h2>
      <div className="box overflow-hidden">{children}</div>
    </section>
  );
}

function Row({
  href,
  status,
  title,
  meta,
  action,
}: {
  href: string;
  status: Parameters<typeof IssueIcon>[0]["status"];
  title: string;
  meta: string;
  action?: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="group flex items-center gap-3 border-t border-line-muted px-4 py-3 transition-colors first:border-0 hover:bg-subtle"
    >
      <IssueIcon status={status} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold group-hover:text-accent">{title}</p>
        <p className="truncate text-xs text-muted">{meta}</p>
      </div>
      {action}
    </Link>
  );
}
