// Keyword rules, used when LLM_ENABLED=false or when Azure OpenAI cannot be reached.
//
// Deliberately basic. It exists so the bot always works, and so you can see exactly what
// the language model adds on top.

import { Verdict } from "../core/enums.ts";
import type { Situation } from "./prompts.ts";

const GIVING_UP = [
  "give up",
  "giving up",
  "can't do",
  "cannot do",
  "cant do",
  "can't finish",
  "cannot finish",
  "hand it back",
  "someone else",
  "drop this",
  "not able to",
  "no longer",
  "won't be able",
];
const NEEDS_TIME = [
  "more time",
  "more day",
  "more days",
  "more hours",
  "more week",
  "more weeks",
  "extend",
  "extension",
  "few more",
  "another day",
  "another week",
  "bit longer",
  "running late",
  "delayed",
];
const BLOCKED = [
  "blocked",
  "stuck",
  "not sure how",
  "need help",
  "confused",
  "failing",
  "error",
  "can't figure",
  "cannot figure",
  "don't understand",
  "question",
];
const WORKING = [
  "working",
  "progress",
  "almost",
  "nearly",
  "started",
  "on it",
  "pr",
  "pull request",
  "done",
  "finished",
  "will push",
  "tomorrow",
  "today",
  "going well",
  "fine",
  "good",
];

// "2 days", "2 more days", "48 hours", "another 1 week"
const TIME_IN_TEXT = /(\d+)\s*(?:more\s+)?(hour|hr|day|week)s?/i;
const UNIT_HOURS: Record<string, number> = { hour: 1, hr: 1, day: 24, week: 168 };

/** Whole words only, so "pr" does not match "progress" or "problem". */
function has(text: string, words: string[]): boolean {
  return words.some((w) => {
    const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(text);
  });
}

export function question(s: Situation): string {
  if (s.hoursLeft < 0) {
    return (
      `@${s.holder} the time you promised has passed. How is it going? If you need ` +
      `more time or want to hand the issue back, just say so here.`
    );
  }
  return `@${s.holder} quick check-in on "${s.issueTitle}": how is it going, and is anything in your way?`;
}

export function judge(s: Situation, reply: string): { verdict: Verdict; extraHours: number; reply: string } {
  const t = reply.toLowerCase();
  if (has(t, GIVING_UP)) {
    return { verdict: Verdict.GIVING_UP, extraHours: 0, reply: `Thanks for telling me, @${s.holder}. I will put it back on the board.` };
  }
  if (has(t, NEEDS_TIME)) {
    const m = TIME_IN_TEXT.exec(reply);
    const extra = m ? Number(m[1]) * UNIT_HOURS[m[2].toLowerCase()] : 24;
    return { verdict: Verdict.NEEDS_TIME, extraHours: extra, reply: `Got it, @${s.holder}. Let me look at the deadline.` };
  }
  if (has(t, BLOCKED)) {
    return {
      verdict: Verdict.BLOCKED,
      extraHours: 0,
      reply:
        `Sorry you are stuck, @${s.holder}. Describe exactly where in this thread so a ` +
        `maintainer can help, or open a draft PR with what you have so far.`,
    };
  }
  if (has(t, WORKING)) {
    return { verdict: Verdict.WORKING, extraHours: 0, reply: `Great, thanks for the update @${s.holder}. I will check back later.` };
  }
  return {
    verdict: Verdict.UNCLEAR,
    extraHours: 0,
    reply:
      `Thanks @${s.holder}. Just so I understand: are you still working on this, do you ` +
      `need more time, or would you like to hand it back?`,
  };
}
