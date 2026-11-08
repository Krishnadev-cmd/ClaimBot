// The rules, with the real numbers from .env: the life of an issue, how offers are scored,
// what the agent does and when, and the commands people can type.

import { Icon, type IconName } from "@/components/ui/Icon";
import { PageHeader, StatusLabel } from "@/components/ui/primitives";
import { inWords } from "@/lib/format";
import { getRules } from "@/server/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rules" };

export default function RulesPage() {
  const r = getRules();
  const steps: { icon: IconName; title: string; body: string; tone: string }[] = [
    {
      icon: "sparkle",
      tone: "tone-green",
      title: "Label",
      body: `A maintainer adds “${r.trigger_label}”. ClaimBot opens a round of sealed offers for ${inWords(r.bidding_window_hours)}.`,
    },
    {
      icon: "comment",
      tone: "tone-blue",
      title: "Bid",
      body: `Contributors comment /claim with how long they need (up to ${r.max_claim_days} days). Nobody sees the others' offers.`,
    },
    {
      icon: "trophy",
      tone: "tone-purple",
      title: "Award",
      body: "The best score wins and is assigned on GitHub. The full score table is posted, so everyone sees why.",
    },
    {
      icon: "clock",
      tone: "tone-teal",
      title: "Check in",
      body: `Every ${inWords(r.checkin_every_hours)} the agent asks how it is going and reads the reply: working, blocked, needs time, or giving up.`,
    },
    {
      icon: "alert",
      tone: "tone-orange",
      title: "Release",
      body: `Silent for ${inWords(r.reply_grace_hours)}: stalled. Silent for ${inWords(r.reply_grace_hours * 2)}: released, and a new round opens.`,
    },
    {
      icon: "merge",
      tone: "tone-pink",
      title: "Deliver",
      body: "A PR that says “Fixes #N” pauses the clock. A merge on time raises the holder's trust.",
    },
  ];
  const weights = [
    { label: "Trust", value: r.weight_trust, cls: "bg-success", body: "How reliably they finished before" },
    {
      label: "Speed",
      value: r.weight_speed,
      cls: "bg-accent",
      body: `A faster promise scores higher (reference ${inWords(r.speed_reference_hours)})`,
    },
    { label: "Load", value: r.weight_load, cls: "bg-done", body: `Fewer issues already held (at most ${r.max_active_issues})` },
  ];

  return (
    <div>
      <PageHeader
        title="Rules"
        description="How ClaimBot runs an issue from label to merge. Every number here is the live setting from .env."
      />

      <section className="mb-10">
        <h2 className="mb-4 text-base font-semibold">The life of an issue</h2>
        <ol className="grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.title} className="bg-canvas p-4">
              <div className="flex items-center gap-3">
                <span
                  className={`${s.tone} inline-flex size-9 items-center justify-center rounded-full bg-(--t-bg) text-(--t-fg) ring-1 ring-(--t-bd)`}
                >
                  <Icon name={s.icon} />
                </span>
                <span className="text-xs font-semibold text-muted tabular-nums">0{i + 1}</span>
                <h3 className="font-semibold">{s.title}</h3>
              </div>
              <p className="mt-3 text-sm text-pretty text-muted">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        <section>
          <h2 className="mb-4 text-base font-semibold">How offers are scored</h2>
          <div className="box p-4">
            <div className="flex h-3 overflow-hidden rounded-full">
              {weights.map((w) => (
                <span key={w.label} className={` ${w.cls}`} style={{ width: `${w.value * 100}%` }} />
              ))}
            </div>
            <ul className="mt-4 space-y-4">
              {weights.map((w) => (
                <li key={w.label} className="flex gap-3">
                  <span className={`mt-1 size-3 shrink-0 rounded-sm ${w.cls}`} />
                  <div className="flex-1">
                    <p className="flex justify-between font-semibold">
                      {w.label} <span className="font-mono text-sm">{Math.round(w.value * 100)}%</span>
                    </p>
                    <p className="text-sm text-muted">{w.body}</p>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-4 border-t border-line pt-4 text-xs text-muted">
              Trust moves by {Math.round(r.trust_alpha * 100)}% of the way to each new outcome. Everyone starts at 0.50.
            </p>
          </div>
        </section>

        <section>
          <h2 className="mb-4 text-base font-semibold">Commands</h2>
          <div className="box divide-y divide-line-muted">
            {[
              ["/claim 3 days", "Offer to do the issue in that time. Add a pitch after it."],
              ["/unclaim", "Withdraw your offer, or hand the issue back (costs less trust than going quiet)."],
              ["Any reply", "The holder's replies are read by the agent and change the status."],
              ["Fixes #123", "In a ready PR from the holder: the issue moves to review and the clock pauses."],
            ].map(([cmd, what]) => (
              <div key={cmd} className="flex gap-4 px-4 py-3">
                <code className="w-32 shrink-0 font-mono text-xs text-accent">{cmd}</code>
                <p className="text-sm text-muted">{what}</p>
              </div>
            ))}
          </div>

          <h2 className="mt-8 mb-4 text-base font-semibold">Statuses</h2>
          <div className="flex flex-wrap gap-2">
            {(
              ["bidding", "assigned", "in_progress", "blocked", "stalled", "in_review", "done", "needs_maintainer", "cancelled"] as const
            ).map((s) => (
              <StatusLabel key={s} status={s} />
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">Each status is mirrored on GitHub as a “{r.status_label_prefix} …” label.</p>
        </section>
      </div>

      <section className="mt-10">
        <h2 className="mb-4 text-base font-semibold">Settings</h2>
        <dl className="box grid sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Bidding window", inWords(r.bidding_window_hours)],
            ["Check-in every", inWords(r.checkin_every_hours)],
            ["Grace before stalled", inWords(r.reply_grace_hours)],
            ["Extensions", String(r.max_extensions)],
            ["Issues per person", String(r.max_active_issues)],
            ["Failures before escalating", String(r.max_failures)],
            ["Adopted deadline", `${r.adopt_deadline_days} days`],
            ["Who may bid", r.claimers],
          ].map(([k, v]) => (
            <div
              key={k}
              className="border-b border-line-muted px-4 py-3 sm:[&:nth-last-child(-n+2)]:border-0 lg:[&:nth-last-child(-n+4)]:border-0"
            >
              <dt className="text-xs text-muted">{k}</dt>
              <dd className="mt-0.5 font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
