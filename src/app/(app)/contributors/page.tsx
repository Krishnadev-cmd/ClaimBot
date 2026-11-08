// The leaderboard: everyone ClaimBot knows, by trust. Top three get a podium.

import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { Avatar, Blankslate, PageHeader } from "@/components/ui/primitives";
import { listContributors } from "@/server/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Contributors" };

export default async function ContributorsPage() {
  const people = await listContributors();
  const podium = people.slice(0, 3);

  return (
    <div>
      <PageHeader
        title="Contributors"
        description="Everyone who has placed an offer, ranked by trust. Trust rises with work finished on time and falls when someone goes quiet."
      />

      {people.length === 0 ? (
        <div className="box">
          <Blankslate icon="people" title="No contributors yet">
            People appear here after their first /claim.
          </Blankslate>
        </div>
      ) : (
        <>
          {/* Podium: one card per top contributor, using the full card width:
              who and their rank, trust as a bar across the card, then three numbers. */}
          <ol className="mb-6 grid gap-4 sm:grid-cols-3">
            {podium.map((p, i) => (
              <li key={p.login}>
                <Link href={`/contributors/${p.login}`} className="lift box flex h-full flex-col gap-4 p-4">
                  <div className="flex items-center gap-3">
                    <Avatar login={p.login} size="lg" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{p.login}</p>
                      <p className="text-xs text-muted">{p.active === 1 ? "Holding 1 issue" : `Holding ${p.active} issues`}</p>
                    </div>
                    <span className={`label ${i === 0 ? "tone-yellow" : ""}`}>
                      {i === 0 && <Icon name="trophy" className="size-3" />}#{i + 1}
                    </span>
                  </div>

                  <div>
                    <p className="flex items-baseline justify-between text-xs text-muted">
                      Trust
                      <span className="font-mono text-base font-semibold text-fg tabular-nums">{p.trust.toFixed(2)}</span>
                    </p>
                    <span className="mt-2 block h-2 overflow-hidden rounded-full bg-neutral">
                      <span className={`block h-full rounded-full ${trustBar(p.trust)}`} style={{ width: `${p.trust * 100}%` }} />
                    </span>
                  </div>

                  <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-md border border-line bg-line text-center">
                    {[
                      ["On time", p.on_time, "text-success"],
                      ["Late", p.late, "text-attention"],
                      ["Went quiet", p.abandoned, "text-danger"],
                    ].map(([label, n, tone]) => (
                      <div key={String(label)} className="bg-canvas px-2 py-2">
                        <dd className={`text-base font-semibold tabular-nums ${Number(n) ? tone : "text-muted"}`}>{n}</dd>
                        <dt className="text-xs text-muted">{label}</dt>
                      </div>
                    ))}
                  </dl>
                </Link>
              </li>
            ))}
          </ol>

          <div className="box overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="border-b border-line bg-subtle text-xs text-muted">
                <tr>
                  <th className="w-10 px-4 py-2 text-left font-semibold">#</th>
                  <th className="px-4 py-2 text-left font-semibold">Contributor</th>
                  <th className="w-56 px-4 py-2 text-left font-semibold">Trust</th>
                  <th className="px-4 py-2 text-right font-semibold">On time</th>
                  <th className="px-4 py-2 text-right font-semibold">Late</th>
                  <th className="px-4 py-2 text-right font-semibold">Handed back</th>
                  <th className="px-4 py-2 text-right font-semibold">Went quiet</th>
                  <th className="px-4 py-2 text-right font-semibold">Holding</th>
                </tr>
              </thead>
              <tbody>
                {people.map((p, i) => (
                  <tr key={p.login} className="border-t border-line-muted first:border-0 hover:bg-subtle">
                    <td className="px-4 py-2 text-muted tabular-nums">{i + 1}</td>
                    <td className="px-4 py-2">
                      <Link href={`/contributors/${p.login}`} className="flex items-center gap-2 font-semibold hover:text-accent">
                        <Avatar login={p.login} size="sm" /> {p.login}
                      </Link>
                    </td>
                    <td className="px-4 py-2">
                      <span className="flex items-center gap-2">
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-neutral">
                          <span className={`block h-full rounded-full ${trustBar(p.trust)}`} style={{ width: `${p.trust * 100}%` }} />
                        </span>
                        <span className="w-9 text-right font-mono text-xs tabular-nums">{p.trust.toFixed(2)}</span>
                      </span>
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums text-success">{p.on_time}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-attention">{p.late}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-muted">{p.withdrew}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-danger">{p.abandoned}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{p.active}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

/** Trust as a colour: green from 0.70, blue from 0.45, yellow from 0.30, red below. */
function trustBar(trust: number): string {
  return trust >= 0.7 ? "bg-success" : trust >= 0.45 ? "bg-accent" : trust >= 0.3 ? "bg-attention" : "bg-danger";
}
