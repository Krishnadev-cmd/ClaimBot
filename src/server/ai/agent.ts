// The AI agent: asks the holder good check-in questions and understands their replies.
//
// It does two things, and only two:
//
//     agent.ask(situation)              -> a short, friendly check-in comment
//     agent.understand(situation, text) -> a Decision: what they meant + what to say
//
// It never touches the database or GitHub. The rules (services/checkins.ts) call it and
// then act on the Decision. That split keeps every rule testable without a network.
//
// The bot never depends on the AI being up: if the model is off, unreachable, or returns
// something invalid twice, the keyword rules in fallback.ts decide instead.

import { VERDICTS, type Verdict } from "../core/enums.ts";
import { chat, type AzureConfig } from "./azure.ts";
import * as fallback from "./fallback.ts";
import { SYSTEM_PROMPT, checkinPrompt, judgePrompt, type Situation } from "./prompts.ts";

export type Decision = {
  verdict: Verdict;
  extraHours: number; // only for needs_time
  reply: string; // posted as a comment
  byAi: boolean; // false when the keyword rules decided
};

export class CheckInAgent {
  readonly enabled: boolean;
  readonly model: string;
  private config: AzureConfig;

  constructor(enabled: boolean, config: AzureConfig) {
    this.enabled = enabled;
    this.config = config;
    this.model = config.deployment;
  }

  async ask(s: Situation): Promise<string> {
    if (!this.enabled) return fallback.question(s);
    try {
      return (await chat(this.config, SYSTEM_PROMPT, checkinPrompt(s))).trim() || fallback.question(s);
    } catch (error) {
      console.warn("agent.ask failed, using the keyword rules:", String(error));
      return fallback.question(s);
    }
  }

  async understand(s: Situation, reply: string): Promise<Decision> {
    if (this.enabled) {
      const prompt = judgePrompt(s, reply);
      let problem = "";
      for (let attempt = 0; attempt < 2; attempt++) {
        // One retry, telling the model exactly what was wrong with its answer.
        const text = problem ? `${prompt}\n\nYour last answer was rejected: ${problem}. Return corrected JSON only.` : prompt;
        let raw: string;
        try {
          raw = await chat(this.config, SYSTEM_PROMPT, text);
        } catch (error) {
          console.warn("agent.understand failed, using the keyword rules:", String(error));
          break; // network or login problem: retrying will not help
        }
        try {
          return { ...parseDecision(stripFences(raw)), byAi: true };
        } catch (error) {
          problem = String((error as Error).message).slice(0, 300);
          console.warn("agent returned bad JSON:", problem);
        }
      }
    }
    return { ...fallback.judge(s, reply), byAi: false };
  }
}

/** Check the model's JSON field by field. Anything off throws, with a message the model
 *  can use to correct itself. */
export function parseDecision(raw: string): Omit<Decision, "byAi"> {
  const data = JSON.parse(raw) as Record<string, unknown>;
  const verdict = data.verdict as Verdict;
  if (!VERDICTS.includes(verdict)) throw new Error(`verdict must be one of ${VERDICTS.join(", ")}`);
  const extraHours = data.extra_hours === undefined ? 0 : Number(data.extra_hours);
  if (!Number.isFinite(extraHours) || extraHours < 0 || extraHours > 720) throw new Error("extra_hours must be a number from 0 to 720");
  const reply = data.reply;
  if (typeof reply !== "string" || reply.trim().length === 0 || reply.length > 1500)
    throw new Error("reply must be text of 1 to 1500 characters");
  return { verdict, extraHours, reply: reply.trim() };
}

/** Models wrap JSON in ```json fences however firmly you ask them not to. */
export function stripFences(text: string): string {
  let t = text.trim();
  if (t.startsWith("```")) {
    t = t.slice(t.indexOf("\n") + 1);
    const end = t.lastIndexOf("```");
    if (end >= 0) t = t.slice(0, end);
  }
  return t.trim();
}
