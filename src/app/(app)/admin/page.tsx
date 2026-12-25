// The admin page (ADMIN_LOGINS only; everyone else gets a 404), laid out like GitHub's
// settings: a side nav that follows your scroll, and one section per concern.

import Link from "next/link";
import { DisconnectButton, RepoManager, RunTickButton, SettingsNav } from "@/components/admin/AdminControls";
import { CopyButton } from "@/components/ui/client";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Avatar, StatusLabel } from "@/components/ui/primitives";
import { ATTENTION, COLUMNS, ago, duration, inWords } from "@/lib/format";
import { getAdminInfo, getHealth, getRules, getSimState, listIssues } from "@/server/queries";
import { requireAdmin } from "@/server/session";
import { DEV_USERS } from "@/server/sim-cast";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin" };

const NAV: { id: string; label: string; icon: IconName }[] = [
  { id: "overview", label: "Overview", icon: "graph" },
  { id: "access", label: "GitHub access", icon: "github" },
  { id: "repositories", label: "Repositories", icon: "repo" },
  { id: "people", label: "People", icon: "people" },
  { id: "rules", label: "Rules", icon: "gear" },
];

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ connected?: string; error?: string }> }) {
  await requireAdmin();
  const q = await searchParams;
  const [info, health, issues] = await Promise.all([getAdminInfo(), getHealth(), listIssues()]);
  const rules = getRules();
  const dev = info.env === "development";
  const sim = dev ? getSimState() : null;
  const attention = issues.filter((i) => ATTENTION.includes(i.status));
  const total = Math.max(1, issues.length);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center gap-4 border-b border-line pb-4">
        <span className="inline-flex size-12 items-center justify-center rounded-full bg-subtle ring-1 ring-line">
          <Icon name="shield" className="size-6 text-muted" />
        </span>
        <div className="flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
          <p className="text-sm text-muted">Manage GitHub access, repositories, and agent settings.</p>
        </div>
        <RunTickButton />
      </div>

      {q.connected && (
        <Flash tone="tone-green" icon="check-circle">
          GitHub connected. ClaimBot now acts on GitHub with this account.
        </Flash>
      )}
      {q.error && (
        <Flash tone="tone-red" icon="alert">
          {q.error}
        </Flash>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 md:grid-cols-[200px_minmax(0,1fr)]">
        <aside>
          <SettingsNav items={NAV} />
        </aside>

        <div className="min-w-0 space-y-10">
          {/* --- Overview ------------------------------------------------------------------- */}
          <Section id="overview" title="Overview" i={2}>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {COLUMNS.map((c) => {
                const n = issues.filter((i) => c.statuses.includes(i.status)).length;
                return (
                  <div key={c.key} className={`${c.tone} box p-4`}>
                    <p className="flex items-center gap-2 text-xs text-muted">
                      <span className="label-dot" />
                      {c.title}
                    </p>
                    <p className="mt-1 text-3xl font-semibold">{n}</p>
                    <span className="mt-3 block h-1 overflow-hidden rounded-full bg-neutral">
                      <span className="block h-full rounded-full bg-(--t-fg)" style={{ width: `${(n / total) * 100}%` }} />
                    </span>
                  </div>
                );
              })}
            </div>

            {(info.delivery.failed > 0 || info.delivery.problems.length > 0) && (
              <div className="box tone-red mt-4 p-4 text-sm">
                <p className="font-semibold">
                  GitHub delivery: {info.delivery.pending} waiting, {info.delivery.failed} given up
                </p>
                <ul className="mt-2 space-y-1 text-xs break-words text-muted">
                  {info.delivery.problems.map((p, n) => (
                    <li key={n}>{p}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="box mt-4 overflow-hidden">
              <div className="box-header">
                <Icon name="alert" className="text-severe" />
                <h3 className="text-sm font-semibold">Needs a maintainer</h3>
                <span className="counter">{attention.length}</span>
              </div>
              {attention.length === 0 ? (
                <p className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-muted">
                  <Icon name="check-circle" className="text-success" /> Nothing is stuck. The agent has it.
                </p>
              ) : (
                attention.map((i) => (
                  <Link
                    key={i.id}
                    href={`/issues/${i.id}`}
                    className="group flex flex-wrap items-center gap-3 border-t border-line-muted px-4 py-3 first:border-0 hover:bg-subtle"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold group-hover:text-accent">{i.title}</p>
                      <p className="text-xs text-muted">
                        #{i.number}
                        {i.holder && ` · held by ${i.holder}`}
                        {i.hours_left != null && i.hours_left < 0 && ` · ${duration(i.hours_left)} overdue`}
                        {i.status === "needs_maintainer" && ` · ${rules.max_failures} holders did not finish`}
                      </p>
                    </div>
                    <StatusLabel status={i.status} size="sm" />
                  </Link>
                ))
              )}
            </div>
          </Section>

          {/* --- GitHub access --------------------------------------------------------------- */}
          <Section id="access" title="GitHub access" description="How ClaimBot talks to GitHub." i={3}>
            {dev ? (
              <div className="box p-4 text-sm">
                <p className="flex items-center gap-2 font-semibold">
                  <span className="label">Development</span> Fake GitHub
                </p>
                <p className="mt-2 text-muted">
                  Every comment, assignment and label is recorded instead of sent. See the{" "}
                  <Link href="/github-log" className="link">
                    GitHub log
                  </Link>{" "}
                  ({sim?.github_log.length ?? 0} recent calls). Set <code className="kbd">APP_ENV=production</code> with a GitHub OAuth App
                  to connect real repositories.
                </p>
              </div>
            ) : (
              <div className="box overflow-hidden">
                <div className="flex flex-wrap items-center gap-3 p-4">
                  {info.connection ? (
                    <>
                      <span className="relative">
                        <Avatar
                          login={info.connection.login}
                          src={`https://avatars.githubusercontent.com/${info.connection.login}?s=80`}
                          size="lg"
                        />
                        <span className="absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full border-2 border-canvas bg-success-em" />
                      </span>
                      <div className="min-w-0 flex-1 text-sm">
                        <p>
                          Connected as <strong>{info.connection.login}</strong>
                        </p>
                        <p className="text-xs text-muted">
                          {info.connection.scopes || "no scopes"} · {ago(info.connection.connected_at, health.now)}
                        </p>
                      </div>
                      <a href="/api/auth/github?intent=connect" className="btn btn-sm">
                        Reconnect
                      </a>
                      <DisconnectButton />
                    </>
                  ) : (
                    <>
                      <div className="min-w-0 flex-1 text-sm">
                        <p className="font-semibold">Not connected</p>
                        <p className="text-xs text-muted">
                          ClaimBot needs <code>repo</code> and <code>admin:repo_hook</code>. Use a dedicated bot account if you can.
                        </p>
                      </div>
                      <a
                        href="/api/auth/github?intent=connect"
                        className={`btn btn-primary ${info.oauth_ready ? "" : "pointer-events-none opacity-50"}`}
                      >
                        <Icon name="github" /> Connect GitHub
                      </a>
                    </>
                  )}
                </div>
                {info.token_from_env && (
                  <p className="tone-yellow border-t border-line bg-(--t-bg) px-4 py-2 text-xs text-attention">
                    GITHUB_TOKEN is set in .env and is used instead of the connection.
                  </p>
                )}
                <div className="border-t border-line p-4">
                  <p className="mb-1 text-xs font-semibold">Webhook URL</p>
                  <div className="flex gap-2">
                    <input readOnly value={info.webhook_url} className="input font-mono text-xs" aria-label="Webhook URL" />
                    <CopyButton value={info.webhook_url} label="Webhook URL" />
                  </div>
                  <p className="mt-2 text-xs text-muted">
                    Secret{" "}
                    {info.webhook_secret_set ? (
                      <span className="text-success">set</span>
                    ) : (
                      <strong className="text-danger">missing: set GITHUB_WEBHOOK_SECRET</strong>
                    )}{" "}
                    · events: issues, comments, pull requests, reviews
                  </p>
                </div>
              </div>
            )}
          </Section>

          {/* --- Repositories ----------------------------------------------------------------- */}
          <Section id="repositories" title="Repositories" description="Where ClaimBot runs. Switching one on creates its webhook." i={4}>
            <div className="box overflow-hidden">
              {dev ? (
                <div className="flex items-center gap-3 px-4 py-3">
                  <Icon name="repo" className="text-muted" />
                  <span className="flex-1 font-semibold text-accent">{sim?.repo}</span>
                  <span className="label">Simulated</span>
                </div>
              ) : info.connection || info.token_from_env ? (
                <RepoManager key={`${info.connection?.login ?? "none"}:${info.connection?.connected_at ?? ""}`} />
              ) : (
                <p className="px-4 py-6 text-center text-sm text-muted">Connect GitHub to choose repositories.</p>
              )}
            </div>
          </Section>

          {/* --- People -------------------------------------------------------------------------- */}
          <Section id="people" title="People" description={`Admins come from ADMIN_LOGINS: ${info.admins.join(", ") || "none set"}.`} i={5}>
            <div className="box overflow-hidden">
              {(dev
                ? DEV_USERS.map((u) => ({ login: u.login, src: null, note: u.blurb, admin: info.admins.includes(u.login) }))
                : info.accounts.map((a) => ({
                    login: a.login,
                    src: a.avatar_url,
                    note: `signed in ${ago(a.last_login, health.now)}`,
                    admin: a.admin,
                  }))
              ).map((p) => (
                <div key={p.login} className="flex items-center gap-3 border-t border-line-muted px-4 py-2 first:border-0">
                  <Avatar login={p.login} src={p.src} size="md" />
                  <div className="min-w-0 flex-1">
                    <Link href={`/contributors/${p.login}`} className="font-semibold hover:text-accent">
                      {p.login}
                    </Link>
                    <p className="truncate text-xs text-muted">{p.note}</p>
                  </div>
                  <span className={`label ${p.admin ? "tone-purple" : ""}`}>{p.admin ? "Admin" : "Member"}</span>
                </div>
              ))}
              {!dev && info.accounts.length === 0 && <p className="px-4 py-6 text-center text-sm text-muted">Nobody has signed in yet.</p>}
            </div>
          </Section>

          {/* --- Rules ------------------------------------------------------------------------------ */}
          <Section id="rules" title="Rules" description="Read from .env when the server starts. Change them there and restart." i={6}>
            <dl className="box overflow-hidden text-sm">
              {[
                ["Trigger label", rules.trigger_label],
                ["Who may bid", rules.claimers],
                ["Bidding window", inWords(rules.bidding_window_hours)],
                ["Check-in every", inWords(rules.checkin_every_hours)],
                ["Stalled after", `${inWords(rules.reply_grace_hours)} of silence`],
                ["Released after", `${inWords(rules.reply_grace_hours * 2)} of silence`],
                ["Extensions", String(rules.max_extensions)],
                ["Issues per person", String(rules.max_active_issues)],
                ["Failures before escalating", String(rules.max_failures)],
                ["Weights (trust · speed · load)", `${rules.weight_trust} · ${rules.weight_speed} · ${rules.weight_load}`],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 border-t border-line-muted px-4 py-2 first:border-0">
                  <dt className="text-muted">{k}</dt>
                  <dd className="font-mono text-xs">{v}</dd>
                </div>
              ))}
            </dl>
          </Section>
        </div>
      </div>
    </div>
  );
}

function Section({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  i: number;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24">
      <div className="mb-3 border-b border-line pb-2">
        <h2 className="text-xl font-semibold">{title}</h2>
        {description && <p className="text-sm text-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function Flash({ tone, icon, children }: { tone: string; icon: IconName; children: React.ReactNode }) {
  return (
    <p className={`${tone} mb-6 flex items-center gap-2 rounded-md border border-(--t-bd) bg-(--t-bg) px-4 py-3 text-sm`} role="status">
      <Icon name={icon} className="text-(--t-fg)" />
      {children}
    </p>
  );
}
