// A contributor's public record, as a GitHub-style profile.

import Link from "next/link";
import { notFound } from "next/navigation";
import { TrustLine, TrustRing } from "@/components/charts/Charts";
import { Icon } from "@/components/ui/Icon";
import { Avatar, IssueIcon, StatusLabel } from "@/components/ui/primitives";
import { OUTCOME, dateTime, duration, promise } from "@/lib/format";
import { getContributor } from "@/server/queries";

export const dynamic = "force-dynamic";

/** The login in the address; one that cannot be decoded ("%zz") belongs to nobody. */
function loginOf(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    notFound();
  }
}

export async function generateMetadata({ params }: { params: Promise<{ login: string }> }) {
  return { title: loginOf((await params).login) };
}

export default async function ContributorPage({ params }: { params: Promise<{ login: string }> }) {
  const { login } = await params;
  const c = await getContributor(loginOf(login));
  if (!c) notFound();

  return (
    <div className="grid gap-8 md:grid-cols-[256px_minmax(0,1fr)] lg:grid-cols-[296px_minmax(0,1fr)]">
      <aside className="space-y-4">
        <div className="flex items-center gap-4 md:block">
          <Avatar login={c.login} size="2xl" className="md:aspect-square md:h-auto! md:w-full! md:max-w-[296px] md:text-7xl!" />
          <div className="md:mt-4">
            <h1 className="text-2xl font-semibold">{c.login}</h1>
            <p className="mt-1 text-sm text-muted">First seen {dateTime(c.first_seen)}</p>
          </div>
        </div>
        <div className="box flex items-center gap-4 p-4">
          <TrustRing value={c.trust} size={96} />
          <dl className="grid flex-1 grid-cols-2 gap-y-1 text-xs">
            <dt className="text-muted">On time</dt>
            <dd className="text-right font-semibold text-success">{c.on_time}</dd>
            <dt className="text-muted">Late</dt>
            <dd className="text-right font-semibold text-attention">{c.late}</dd>
            <dt className="text-muted">Handed back</dt>
            <dd className="text-right font-semibold">{c.withdrew}</dd>
            <dt className="text-muted">Went quiet</dt>
            <dd className="text-right font-semibold text-danger">{c.abandoned}</dd>
          </dl>
        </div>
      </aside>

      <div className="min-w-0 space-y-6">
        <section className="box p-4">
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <Icon name="graph" className="text-muted" /> Trust over time
          </h2>
          <TrustLine history={c.history} height={120} />
          {c.history.length > 0 && (
            <ol className="mt-3 flex flex-wrap gap-1">
              {c.history.map((h, i) => (
                <li key={i} className={`label ${OUTCOME[h.outcome]?.tone ?? ""}`} title={`${h.before.toFixed(2)} → ${h.after.toFixed(2)}`}>
                  {OUTCOME[h.outcome]?.label ?? h.outcome}{" "}
                  <span className="font-mono">
                    {h.after > h.before ? "+" : ""}
                    {(h.after - h.before).toFixed(2)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section>
          <h2 className="mb-2 flex items-center gap-2 text-base font-semibold">
            <Icon name="issue-open" className="text-muted" /> Issues held <span className="counter">{c.assignments.length}</span>
          </h2>
          <div className="box overflow-hidden">
            {c.assignments.length === 0 && <p className="px-4 py-4 text-sm text-muted">None yet.</p>}
            {c.assignments.map(({ issue_id, number, title, status, assignment: a }) => (
              <Link
                key={a.id}
                href={`/issues/${issue_id}`}
                className="group flex items-center gap-3 border-t border-line-muted px-4 py-3 first:border-0 hover:bg-subtle"
              >
                <IssueIcon status={status} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold group-hover:text-accent">{title}</p>
                  <p className="text-xs text-muted">
                    #{number} · round {a.round} · promised {promise(a.promised_hours)}
                    {!a.ended_at && ` · ${a.hours_left < 0 ? `${duration(a.hours_left)} overdue` : `${duration(a.hours_left)} left`}`}
                  </p>
                </div>
                {a.ended_at ? (
                  <span className={`label ${OUTCOME[a.outcome ?? ""]?.tone ?? ""}`}>{OUTCOME[a.outcome ?? ""]?.label ?? a.outcome}</span>
                ) : (
                  <StatusLabel status={status} size="sm" />
                )}
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
