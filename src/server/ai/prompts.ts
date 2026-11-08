// The words we send to the language model.
//
// Kept apart from the code that calls the model, so you can tune the agent's personality
// without reading any plumbing.

export const SYSTEM_PROMPT = `You are ClaimBot, a friendly but fair assistant on a GitHub repository.
A contributor holds an issue and promised a delivery time. Your job is to keep things
moving: check in kindly, understand how it is going, and be honest when time is up.

Rules:
- Be short: two or three sentences. No emoji.
- Never shame anyone. Handing an issue back is a good outcome; silence is the bad one.
- If they are blocked, suggest ONE concrete next step (ask a maintainer a specific
  question, open a draft PR, split the task) rather than a lecture.
- Talk to the person directly as "you" and mention them with @login once.
- Do not mention that you are an AI model.`;

const VERDICTS = `verdict must be one of:
  working    - they are making progress (including "done, PR coming"); no action needed
  blocked    - they are stuck and need help, but still want the issue
  needs_time - they ask for more time; set extra_hours (24 if they gave no number)
  giving_up  - they want to hand the issue back, or clearly cannot continue
  unclear    - you genuinely cannot tell; your reply should ask ONE clarifying question`;

/** The JSON the model must return. agent.ts checks every field before trusting it. */
export const DECISION_SCHEMA = `{
  "verdict": "working" | "blocked" | "needs_time" | "giving_up" | "unclear",
  "extra_hours": number between 0 and 720 (only for needs_time, otherwise 0),
  "reply": string, 1 to 1500 characters, posted as a comment to the holder
}`;

/** Everything the agent is allowed to know. No database objects, on purpose. */
export type Situation = {
  issueTitle: string;
  issueBody: string;
  holder: string;
  promisedHours: number;
  hoursElapsed: number;
  hoursLeft: number; // negative = overdue
  extensionsUsed: number;
  extensionsMax: number;
  status: string;
  conversation: [who: string, text: string][];
};

export function describe(s: Situation): string {
  const left = s.hoursLeft >= 0 ? `${s.hoursLeft.toFixed(0)} hours left` : `${(-s.hoursLeft).toFixed(0)} hours OVERDUE`;
  const lines = [
    `Issue: ${s.issueTitle}`,
    `Description: ${(s.issueBody || "(none)").slice(0, 800)}`,
    `Holder: @${s.holder}. Promised ${s.promisedHours} hours; ${s.hoursElapsed.toFixed(0)} hours elapsed; ${left}.`,
    `Extensions used: ${s.extensionsUsed} of ${s.extensionsMax}. Status: ${s.status}.`,
  ];
  if (s.conversation.length) {
    lines.push("Conversation so far (oldest first):");
    for (const [who, text] of s.conversation.slice(-8)) lines.push(`  ${who}: ${text.slice(0, 400)}`);
  }
  return lines.join("\n");
}

export function checkinPrompt(s: Situation): string {
  return (
    `${describe(s)}\n\nWrite ONE short check-in comment for @${s.holder}. Ask how it is ` +
    `going and whether anything is in the way. If they are overdue, say so kindly and ` +
    `ask whether they need more time or want to hand it back. Plain text only.`
  );
}

export function judgePrompt(s: Situation, reply: string): string {
  return (
    `${describe(s)}\n\n@${s.holder} just wrote:\n"""\n${reply}\n"""\n\n` +
    `Decide what they mean and write your reply to them.\n${VERDICTS}\n\n` +
    `Respond with JSON only, matching this shape:\n${DECISION_SCHEMA}`
  );
}
