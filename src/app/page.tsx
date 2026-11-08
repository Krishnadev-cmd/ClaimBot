// The public home page. One audience (open source maintainers), one action (try the demo).
//
//   hero            outcome headline, how, the one CTA, a proof line, the product playing
//   problem         an assigned issue today vs with ClaimBot, side by side
//   tagline         the core benefit in large type, lighting up word by word
//   benefits        four outcomes
//   how it works    three steps
//   proof           the score table ClaimBot really posts, and what each part means
//   FAQ             objections, answered with what the code does today
//   final CTA       the same action as the hero, with the risk taken away
//
// Always dark, on GitHub's dark canvas. Every number is the live setting from .env.

import Link from "next/link";
import { Faq } from "@/components/home/Faq";
import { HeroDemo } from "@/components/home/HeroDemo";
import { HomeNav } from "@/components/home/HomeNav";
import { TaglineReveal } from "@/components/home/TaglineReveal";
import { RevealObserver } from "@/components/ui/client";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Avatar, LogoMark, order } from "@/components/ui/primitives";
import { inWords } from "@/lib/format";
import { getRules } from "@/server/queries";
import { getSession } from "@/server/session";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const r = getRules();
  const me = await getSession();
  const release = r.reply_grace_hours * 2;
  const cta = me ? "Open the dashboard" : "Try the demo";

  const benefits: { icon: IconName; title: string; body: string }[] = [
    {
      icon: "clock",
      title: "No more ghost assignments",
      body: `A holder who goes quiet is warned after ${inWords(r.reply_grace_hours)} and released after ${inWords(release)}. The issue reopens for bids on its own.`,
    },
    {
      icon: "trophy",
      title: "The likeliest finisher wins",
      body: "Offers are scored on track record, promised time and current load, so a fast promise alone does not win.",
    },
    {
      icon: "comment",
      title: "Nobody has to nag",
      body: `The agent asks for an update every ${inWords(r.checkin_every_hours)} and reads the answer, so maintainers never write the awkward “still on this?” comment.`,
    },
    {
      icon: "issue-open",
      title: "Status you can trust",
      body: `Labels like “${r.status_label_prefix} stalled” and “${r.status_label_prefix} in review” show the real state of every issue, right in GitHub's issue list.`,
    },
  ];

  const steps: { title: string; body: string }[] = [
    {
      title: "Label the issue",
      body: `Add “${r.trigger_label}”. ClaimBot opens a sealed round for ${inWords(r.bidding_window_hours)} and contributors comment /claim with how long they need.`,
    },
    {
      title: "The best offer wins",
      body: "When the round closes, the highest score is assigned on GitHub and the full score table is posted on the issue.",
    },
    {
      title: "The agent keeps it moving",
      body: `It checks in every ${inWords(r.checkin_every_hours)}, grants extra time when asked, and puts the issue back on the board when the holder stops answering.`,
    },
  ];

  return (
    <div className="force-dark min-h-screen bg-canvas text-fg">
      <a href="#main" className="sr-only z-[60] rounded-md bg-canvas px-4 py-2 focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>
      <HomeNav signedIn={!!me} />

      <main id="main">
        {/* --- Hero ------------------------------------------------------------------------- */}
        <section className="px-4 pt-40 pb-24 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-[1200px]">
            <div className="flex flex-col items-center text-center">
              <h1
                data-reveal
                style={order(0)}
                className="hero-ink max-w-[680px] pb-2 text-3xl font-semibold tracking-tight text-balance sm:text-5xl"
              >
                <span className="sm:block">Assigned issues that ship, </span>
                <span className="sm:block">without chasing anyone.</span>
              </h1>
              <p data-reveal style={order(1)} className="mt-6 max-w-[680px] text-lg text-pretty text-muted">
                ClaimBot gives each help wanted issue to the contributor most likely to finish it, checks in every{" "}
                {inWords(r.checkin_every_hours)}, and reopens the issue when the holder goes quiet. Built for open source maintainers on
                GitHub.
              </p>
              <div data-reveal style={order(2)} className="mt-10 flex flex-col items-center gap-4">
                <Link href="/board" className="btn btn-primary btn-xl group">
                  {cta}
                  <Icon name="arrow-right" className="transition-transform duration-150 ease-(--ease-out) group-hover:translate-x-1" />
                </Link>
                <p className="text-sm text-muted">Free and self hosted. The demo needs no GitHub account.</p>
              </div>
            </div>

            <div data-reveal style={order(3)} className="mt-16">
              <HeroDemo />
            </div>
          </div>
        </section>

        {/* --- Problem to solution ----------------------------------------------------------------- */}
        <section id="problem" className="scroll-mt-24 border-t border-line px-4 py-24 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-[1200px]">
            <header data-reveal className="max-w-[680px]">
              <p className="text-sm font-semibold text-accent">The problem</p>
              <h2 className="mt-3 text-4xl font-semibold tracking-tight text-balance">An assignee is a promise. Nobody checks on it.</h2>
              <p className="mt-4 text-lg text-pretty text-muted">
                Once an issue has a name on it, everyone else steps back. When that person gets busy, the issue waits for months.
              </p>
            </header>

            <div className="mt-12 grid gap-4 md:grid-cols-2">
              <Timeline
                i={0}
                title="An assigned issue today"
                tone="tone-red"
                rows={[
                  ["Day 1", "Assigned to the first person who asked"],
                  ["Day 9", "“Any update on this?” No reply"],
                  ["Day 40", "Someone else offers to help, then backs off"],
                  ["Day 112", "A maintainer unassigns by hand and starts again"],
                ]}
              />
              <Timeline
                i={1}
                title="The same issue with ClaimBot"
                tone="tone-green"
                rows={[
                  ["Hour 0", "Open for sealed offers"],
                  [`Hour ${r.bidding_window_hours}`, "Best score assigned, table posted"],
                  [`Hour ${r.bidding_window_hours + r.checkin_every_hours}`, "The agent asks for an update"],
                  [`Hour ${r.bidding_window_hours + r.checkin_every_hours + release}`, "Still silent: released, a new round opens"],
                ]}
              />
            </div>
          </div>
        </section>

        {/* --- Tagline ------------------------------------------------------------------------------- */}
        <section aria-label="What changes" className="border-t border-line px-4 py-32 sm:px-6 lg:px-8">
          <div className="mx-auto flex max-w-[1200px] justify-center">
            <TaglineReveal
              lines={[
                "Silence used to block an issue for months.",
                `Now it costs a holder ${release} hours, and the work moves to someone ready.`,
              ]}
            />
          </div>
        </section>

        {/* --- Benefits -------------------------------------------------------------------------------- */}
        <section className="border-t border-line px-4 py-24 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-[1200px]">
            <header data-reveal className="max-w-[680px]">
              <p className="text-sm font-semibold text-accent">What changes</p>
              <h2 className="mt-3 text-4xl font-semibold tracking-tight text-balance">Your issue list starts telling the truth.</h2>
            </header>
            <ul className="mt-12 grid gap-x-12 gap-y-10 sm:grid-cols-2">
              {benefits.map((b, i) => (
                <li key={b.title} data-reveal style={order(i % 2)} className="flex gap-4">
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-line bg-subtle">
                    <Icon name={b.icon} className="size-5 text-accent" />
                  </span>
                  <div>
                    <h3 className="text-lg font-semibold">{b.title}</h3>
                    <p className="mt-1 text-pretty text-muted">{b.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* --- How it works --------------------------------------------------------------------------------- */}
        <section id="how" className="scroll-mt-24 border-t border-line px-4 py-24 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-[1200px]">
            <header data-reveal className="max-w-[680px]">
              <p className="text-sm font-semibold text-accent">How it works</p>
              <h2 className="mt-3 text-4xl font-semibold tracking-tight text-balance">Three steps, all inside the issue.</h2>
              <p className="mt-4 text-lg text-pretty text-muted">
                Nobody leaves GitHub. ClaimBot reads comments and pull requests and answers in the same thread.
              </p>
            </header>
            <ol className="mt-12 grid gap-4 md:grid-cols-3">
              {steps.map((s, i) => (
                <li key={s.title} data-reveal style={order(i)} className="rounded-xl border border-line bg-subtle p-6">
                  <span className="inline-flex size-8 items-center justify-center rounded-full border border-line font-mono text-sm">
                    {i + 1}
                  </span>
                  <h3 className="mt-6 text-lg font-semibold">{s.title}</h3>
                  <p className="mt-2 text-pretty text-muted">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* --- Proof: the real score table ----------------------------------------------------------------------- */}
        <section id="proof" className="scroll-mt-24 border-t border-line px-4 py-24 sm:px-6 lg:px-8">
          <div className="mx-auto grid max-w-[1200px] items-center gap-12 lg:grid-cols-2">
            <header data-reveal>
              <p className="text-sm font-semibold text-accent">Decisions anyone can audit</p>
              <h2 className="mt-3 text-4xl font-semibold tracking-tight text-balance">Every award comes with its reasons.</h2>
              <p className="mt-4 text-lg text-pretty text-muted">
                When a round closes, ClaimBot posts this table on the issue. Contributors see exactly why they won or lost, and how to do
                better next time.
              </p>
              <dl className="mt-8 space-y-4">
                {[
                  ["Trust", r.weight_trust, "bg-success", "How reliably they finished before. Everyone starts at 0.50."],
                  ["Speed", r.weight_speed, "bg-accent", "A shorter promise scores higher."],
                  ["Load", r.weight_load, "bg-done", `Fewer issues already held, at most ${r.max_active_issues}.`],
                ].map(([k, w, c, d]) => (
                  <div key={String(k)} className="flex gap-3">
                    <span className={`mt-2 size-2 shrink-0 rounded-full ${c}`} />
                    <div>
                      <dt className="font-semibold">
                        {k} <span className="font-mono text-sm text-muted">{Math.round(Number(w) * 100)}%</span>
                      </dt>
                      <dd className="text-muted">{d}</dd>
                    </div>
                  </div>
                ))}
              </dl>
            </header>

            <figure data-reveal style={order(1)} className="rounded-xl border border-line bg-canvas">
              <figcaption className="flex items-center gap-2 rounded-t-xl border-b border-line bg-subtle px-4 py-3 text-sm">
                <LogoMark className="size-5" />
                <b>ClaimBot</b>
                <span className="label h-5 px-2">bot</span>
                <span className="text-muted">commented on #101</span>
              </figcaption>
              <div className="p-4 text-sm">
                <p>
                  Round 1 closed. <b>@ann</b> wins with a promise of 3 days.
                </p>
                <table className="mt-4 w-full text-left text-sm">
                  <thead className="text-xs text-muted">
                    <tr className="border-b border-line">
                      <th className="py-2 font-semibold">Contributor</th>
                      <th className="py-2 font-semibold">Promise</th>
                      <th className="py-2 text-right font-semibold">Trust</th>
                      <th className="py-2 text-right font-semibold">Speed</th>
                      <th className="py-2 text-right font-semibold">Load</th>
                      <th className="py-2 text-right font-semibold">Score</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-xs">
                    {[
                      ["ann", "3 days", "0.84", "0.47", "1.00", "0.77", true],
                      ["cara", "2 days", "0.58", "0.64", "0.67", "0.60", false],
                      ["ben", "1 day", "0.41", "0.78", "0.33", "0.50", false],
                    ].map(([who, p, t, s, l, total, won]) => (
                      <tr key={String(who)} className="border-b border-line last:border-0">
                        <td className="py-2 font-sans text-sm">
                          <span className="flex items-center gap-2">
                            <Avatar login={String(who)} size="sm" /> {who}
                            {won && <Icon name="trophy" className="size-3 text-attention" />}
                          </span>
                        </td>
                        <td className="py-2 font-sans text-sm text-muted">{p}</td>
                        <td className="py-2 text-right">{t}</td>
                        <td className="py-2 text-right">{s}</td>
                        <td className="py-2 text-right">{l}</td>
                        <td className={`py-2 text-right font-semibold ${won ? "text-success" : ""}`}>{total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-4 text-xs text-muted">
                  Ben promised the fastest time, but Ann has the record. Scores are sealed until the round closes.
                </p>
              </div>
            </figure>
          </div>
        </section>

        {/* --- FAQ ---------------------------------------------------------------------------------------------- */}
        <section id="faq" className="scroll-mt-24 border-t border-line px-4 py-24 sm:px-6 lg:px-8">
          <div className="mx-auto grid max-w-[1200px] gap-12 lg:grid-cols-[1fr_2fr]">
            <header data-reveal className="lg:sticky lg:top-32 lg:self-start">
              <h2 className="text-4xl font-semibold tracking-tight text-balance">Questions maintainers ask</h2>
              <p className="mt-4 text-pretty text-muted">Each answer describes what the code does today.</p>
            </header>
            <div data-reveal style={order(1)}>
              <Faq
                items={[
                  {
                    q: "What if the holder just needs more time?",
                    a: `The agent reads a reply like “could I get 2 more days?” as needs time and extends the deadline, up to ${r.max_extensions} time, never by more than the original promise.`,
                  },
                  {
                    q: "What happens to issues that were already assigned?",
                    a: `When you add the label to an assigned issue, ClaimBot keeps that person, gives them a ${r.adopt_deadline_days} day deadline and starts checking in.`,
                  },
                  {
                    q: "What if nobody finishes it?",
                    a: `After ${r.max_failures} holders fail, the issue is marked needs maintainer and a person is asked to step in.`,
                  },
                  {
                    q: "Does it need an AI model?",
                    a: "No. With the model off, keyword rules read the replies. Every reply on the timeline shows how it was read, for example “AI: needs time” or “rules: blocked”.",
                  },
                  {
                    q: "Can one person hold every issue?",
                    a: `No. At ${r.max_active_issues} active issues a person can still bid, but cannot win another until one is done.`,
                  },
                  {
                    q: "What access does it need on GitHub?",
                    a: "Contributors sign in with read access to their public profile only. One admin connects repository access once; ClaimBot uses it to comment, assign, label and create its webhooks.",
                  },
                  {
                    q: "Does going quiet cost more than handing an issue back?",
                    a: "Yes. Saying /unclaim lowers trust a little. Silence until release lowers it the most, so being honest always pays.",
                  },
                  {
                    q: "Can I try it without a GitHub account?",
                    a: "Yes. Development mode fakes GitHub, gives you test users, and a clock you can move forward to watch a week happen in a minute.",
                  },
                ]}
              />
            </div>
          </div>
        </section>

        {/* --- Final CTA (same action as the hero) -------------------------------------------------------------------- */}
        <section className="border-t border-line px-4 py-24 sm:px-6 lg:px-8">
          <div data-reveal className="mx-auto flex max-w-[680px] flex-col items-center text-center">
            <h2 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">Put your stale issues back to work.</h2>
            <p className="mt-4 text-lg text-pretty text-muted">
              Load the demo story and watch a week of bids, check ins and releases in about a minute. Nothing to install on GitHub to try
              it.
            </p>
            <Link href="/board" className="btn btn-primary btn-xl group mt-10">
              {cta}
              <Icon name="arrow-right" className="transition-transform duration-150 ease-(--ease-out) group-hover:translate-x-1" />
            </Link>
            <ul className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-muted">
              {["Free and self hosted", "No GitHub account for the demo", "Your data stays in your database"].map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <Icon name="check" className="text-success" /> {t}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className="border-t border-line px-4 py-12 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-8 gap-y-4 text-sm text-muted">
          <Link href="/" className="flex items-center gap-2 font-semibold text-fg">
            <LogoMark className="size-6" /> ClaimBot
          </Link>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 sm:ml-auto">
            <Link href="/rules" className="hover:text-fg">
              Rules
            </Link>
            <Link href="/privacy" className="hover:text-fg">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-fg">
              Terms
            </Link>
            <a href="/api/health" className="hover:text-fg">
              Status
            </a>
          </nav>
        </div>
      </footer>
      <RevealObserver />
    </div>
  );
}

function Timeline({ title, tone, rows, i }: { title: string; tone: string; rows: string[][]; i: number }) {
  return (
    <article data-reveal style={order(i)} className={`${tone} rounded-xl border border-line bg-subtle p-6`}>
      <h3 className="flex items-center gap-2 font-semibold">
        <span className="label-dot" />
        {title}
      </h3>
      <ol className="mt-6 space-y-4">
        {rows.map(([when, what]) => (
          <li key={when} className="grid grid-cols-[80px_1fr] gap-4 text-sm">
            <span className="font-mono text-muted">{when}</span>
            <span className="text-pretty">{what}</span>
          </li>
        ))}
      </ol>
    </article>
  );
}
