// Reading what people type in issue comments.

// "/claim 3 days", "/claim 12h", "/claim 1 week", "/claim 2d I fixed the parser last month"
const CLAIM = /^\s*\/claim\s+(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|d|day|days|w|week|weeks)\b(.*)$/im;
const UNCLAIM = /^\s*\/unclaim\b/im;

// "Fixes #12", "closes #7", "resolves owner/repo#3"
const LINKED = /\b(?:fix|fixes|fixed|close|closes|closed|resolve|resolves|resolved)\s+(?:[\w.-]+\/[\w.-]+)?#(\d+)/gi;

const HOURS_PER_UNIT: Record<string, number> = { h: 1, d: 24, w: 24 * 7 };

export type Command = { name: "claim"; hours: number; pitch: string } | { name: "unclaim" };

/** The command in a comment, or null if it is ordinary conversation. */
export function parseCommand(text: string): Command | null {
  if (UNCLAIM.test(text)) return { name: "unclaim" };
  const m = CLAIM.exec(text);
  if (!m) return null;
  const amount = Number(m[1]);
  const unit = m[2].toLowerCase()[0]; // first letter: h / d / w
  const pitch = m[3].trim().replace(/^[-:.,\s]+|[-:.,\s]+$/g, "");
  return { name: "claim", hours: amount * HOURS_PER_UNIT[unit], pitch: pitch.slice(0, 300) };
}

export function linkedIssueNumbers(text: string): number[] {
  return [...(text ?? "").matchAll(LINKED)].map((m) => Number(m[1]));
}

/** 24 -> "1 day", 36 -> "1.5 days", 6 -> "6 hours". */
export function humanizeHours(hours: number): string {
  if (hours < 24) return `${trim(hours)} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round((hours / 24) * 10) / 10;
  return `${trim(days)} day${days === 1 ? "" : "s"}`;
}

/** 2 -> "2", 2.5 -> "2.5": like Python's `:g` for the numbers we use. */
function trim(n: number): string {
  return String(Math.round(n * 100) / 100);
}
