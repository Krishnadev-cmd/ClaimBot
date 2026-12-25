// Groq's OpenAI-compatible API, using a server-side API key and plain fetch.
export type GroqConfig = { apiKey: string; model: string };

export async function chat(config: GroqConfig, system: string, user: string): Promise<string> {
  if (!config.apiKey.trim()) throw new Error("GROQ_API_KEY is not set");

  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: config.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0.3,
      // GPT-OSS needs room for reasoning as well as the short final answer.
      max_completion_tokens: 2048,
      reasoning_effort: "low",
      include_reasoning: false,
    }),
    signal: AbortSignal.timeout(6_000), // others may be waiting for the board; the keyword rules take over,
  });
  // Provider response bodies may contain user input; keep them out of server logs.
  if (!res.ok) throw new Error(`Groq API ${res.status}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string | null } }[] };
  return data.choices?.[0]?.message?.content ?? "";
}
