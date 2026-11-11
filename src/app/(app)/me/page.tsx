// "Your work": the signed-in person's page, laid out like a GitHub profile.
//
//   left    who you are, trust, record, away mode, badges
//   right   what you hold (with one click updates), your offers, issues picked for you,
//           how to raise your trust, and your history

import Link from "next/link";
import { DeadlineBar, TrustLine, TrustRing } from "@/components/charts/Charts";
import { AwayCard, CheckinReply, CopyText, WatchButton } from "@/components/me/MeActions";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Avatar, Blankslate, IssueIcon, StatusLabel } from "@/components/ui/primitives";
import { OUTCOME, duration, promise, until } from "@/lib/format";
import { awayPeriods, coaching, recommendations } from "@/server/me";
import { getHealth, getMyWork, getRules } from "@/server/queries";
import { requireSession, siteOrigin } from "@/server/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your work" };

const OUTCOME_LABEL: Record<string, string> = { on_time: "On time", late: "Late", withdrew: "Hand back", abandoned: "Go quiet" };

export default async function MePage() {
  const me = await requireSession();
  const [work, health, away, coach, picks] = await Promise.all([
    getMyWork(me.login),
    getHealth(),
    awayPeriods(me.login),
    coaching(me.login),
    recommendations(me.login),
  ]);
  const rules = getRules();
  const r = work.record;
  const holding = r?.assignments.filter((x) => !x.assignment.ended_at) ?? [];
  const finished = r?.assignments.filter((x) => x.assignment.ended_at) ?? [];
  const now = health.now;
  const origin = await siteOrigin();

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
          {away.some((p) => p.active) && (
            <span className="label tone-blue">
              <Icon name="moon" className="size-3" />
              Away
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

        <AwayCard periods={away} today={now} />

        {/* Badges */}
        <section className="box p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Icon name="trophy" className="text-muted" /> Badges
          </h2>
          {coach.badges.length === 0 ? (
            <p className="mt-2 text-xs text-muted">Finish your first issue to earn one.</p>
          ) : (
            <ul className="mt-3 flex flex-wrap gap-2">
              {coach.badges.map((b) => (
                <li key={b.id} title={b.detail} className={`label ${b.tone}`}>
                  <Icon name={b.id === "streak" ? "bolt" : b.id === "trusted" ? "shield" : "check-circle"} className="size-3" />
                  {b.label}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-xs font-semibold">Show it on your GitHub profile</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- our own small SVG badge */}
          <img src={`/api/badge/${encodeURIComponent(me.login)}`} alt={`ClaimBot trust badge for ${me.login}`} className="mt-2 h-5" />
          <p className="mt-2 mb-1 text-xs text-muted">Paste this into your README:</p>
          <CopyText value={`![ClaimBot trust](${origin}/api/badge/${encodeURIComponent(me.login)})`} label="Badge markdown" />
        </section>

        {r && r.history.length > 0 && (
          <div className="box p-3">
            <p className="mb-1 text-xs font-semibold text-muted">Trust over time</p>
            <TrustLine history={r.history} />
          </div>
        )}
      </aside>

      {/* --- Work ------------------------------------------------------------------------------ */}
      <div className="min-w-0 space-y-6">
        <Group
          title="Holding now"
          icon="person"
          count={holding.length}
          action={
            <Link href="/calendar" className="btn btn-sm">
              <Icon name="calendar" className="size-3" />
              Calendar
            </Link>
          }
        >
          {holding.length === 0 ? (
            <Blankslate icon="issue-open" title="You are not holding an issue">
              Pick one below and press Claim, or comment <code className="kbd">/claim 3 days</code> on GitHub.
            </Blankslate>
          ) : (
            <div className="grid gap-3 p-3 lg:grid-cols-2">
              {holding.map(({ issue_id, repo, number, title, status, assignment: a }) => (
                <article key={a.id} className="flex flex-col gap-3 rounded-md border border-line p-4">
                  <Link href={`/issues/${issue_id}`} className="group">
                    <p className="flex items-center gap-1 text-xs text-muted">
                      <IssueIcon status={status} className="size-3" />
                      {repo} #{number}
                    </p>
                    <h3 className="mt-1 font-semibold text-accent group-hover:underline">{title}</h3>
                  </Link>
                  <div>
                    <StatusLabel status={status} size="sm" />
                  </div>
                  {status === "in_review" ? (
                    <p className="text-xs text-muted">Pull request in review, so your clock is paused.</p>
                  ) : (
                    <>
                      <div>
                        <DeadlineBar from={a.assigned_at} to={a.due_at} now={now} />
                        <p className={`mt-1 flex justify-between text-xs ${a.hours_left < 0 ? "font-semibold text-danger" : "text-muted"}`}>
                          <span>promised {promise(a.promised_hours)}</span>
                          <span>{a.hours_left < 0 ? `${duration(a.hours_left)} overdue` : `${duration(a.hours_left)} left`}</span>
                        </p>
                      </div>
                      <CheckinReply issueId={issue_id} waiting={!!a.waiting_since} />
                    </>
                  )}
                </article>
              ))}
            </div>
          )}
        </Group>

        <Group title="Your open offers" icon="hourglass" count={work.offers.length}>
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

        <Group title="Picked for you" icon="sparkle" count={picks.length}>
          {picks.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted">Nothing is open for bids right now. Watch an issue to hear when it opens.</p>
          ) : (
            picks.slice(0, 6).map((p) => (
              <div key={p.issue.id} className="flex flex-wrap items-center gap-3 border-t border-line-muted px-4 py-3 first:border-0">
                <IssueIcon status={p.issue.status} />
                <Link href={`/issues/${p.issue.id}`} className="group min-w-0 flex-1">
                  <p className="truncate font-semibold group-hover:text-accent">{p.issue.title}</p>
                  <p className="mt-1 flex flex-wrap gap-1">
                    {p.reasons.length === 0 ? (
                      <span className="text-xs text-muted">#{p.issue.number} · open for bids</span>
                    ) : (
                      p.reasons.map((why) => (
                        <span key={why} className="label h-5 px-2">
                          {why}
                        </span>
                      ))
                    )}
                  </p>
                </Link>
                <WatchButton issueId={p.issue.id} watching={p.watching} size="sm" />
                <Link href={`/issues/${p.issue.id}`} className="btn btn-sm btn-primary">
                  Claim
                </Link>
              </div>
            ))
          )}
        </Group>

        {/* Coaching */}
        <Group title="Raise your trust" icon="graph" count={undefined}>
          <div className="grid gap-4 p-4 lg:grid-cols-2">
            <div>
              {coach.next_milestone !== null && coach.on_time_to_milestone !== null ? (
                <p className="text-sm">
                  <strong className="text-2xl font-semibold tabular-nums">{coach.on_time_to_milestone}</strong> more on time finish
                  {coach.on_time_to_milestone === 1 ? "" : "es"} take{coach.on_time_to_milestone === 1 ? "s" : ""} you from{" "}
                  <span className="font-mono">{coach.trust.toFixed(2)}</span> to{" "}
                  <span className="font-mono">{coach.next_milestone.toFixed(2)}</span>.
                </p>
              ) : (
                <p className="text-sm">You are at the top of the scale. Keep finishing on time to stay there.</p>
              )}
              <ul className="mt-3 space-y-2">
                {coach.tips.map((t) => (
                  <li key={t} className="flex gap-2 text-sm text-muted">
                    <Icon name="arrow-right" className="mt-0.5 size-3 text-accent" />
                    <span className="text-pretty">{t}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="mb-2 text-xs font-semibold text-muted">Your next ending would move trust to</p>
              <ul className="space-y-2">
                {coach.next_outcome.map((o) => {
                  const delta = o.after - coach.trust;
                  return (
                    <li key={o.outcome} className="flex items-center gap-3 text-sm">
                      <span className={`label w-24 justify-center ${OUTCOME[o.outcome]?.tone ?? ""}`}>{OUTCOME_LABEL[o.outcome]}</span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-neutral">
                        <span
                          className={`block h-full rounded-full ${delta >= 0 ? "bg-success" : "bg-danger"}`}
                          style={{ width: `${o.after * 100}%` }}
                        />
                      </span>
                      <span className="w-24 text-right font-mono text-xs">
                        {o.after.toFixed(2)}{" "}
                        <span className={delta >= 0 ? "text-success" : "text-danger"}>
                          ({delta >= 0 ? "+" : ""}
                          {delta.toFixed(2)})
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </Group>

        {finished.length > 0 && (
          <Group title="History" icon="history" count={finished.length}>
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

function Group({
  title,
  icon,
  count,
  action,
  children,
}: {
  title: string;
  icon: IconName;
  count: number | undefined;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2 className="mb-2 flex items-center gap-2 text-base font-semibold">
        <Icon name={icon} className="text-muted" /> {title} {count !== undefined && <span className="counter">{count}</span>}
        {action && <span className="ml-auto">{action}</span>}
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
