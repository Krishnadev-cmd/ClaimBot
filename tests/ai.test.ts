import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { CheckInAgent } from "../src/server/ai/agent.ts";
import { chat } from "../src/server/ai/groq.ts";
import * as fallback from "../src/server/ai/fallback.ts";
import type { Situation } from "../src/server/ai/prompts.ts";
import { loadSettings, productionProblems } from "../src/server/config.ts";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const config = { apiKey: "test-key", model: "openai/gpt-oss-120b" };
const situation: Situation = {
  issueTitle: "Fix login", issueBody: "", holder: "ann", promisedHours: 48,
  hoursElapsed: 24, hoursLeft: 24, extensionsUsed: 0, extensionsMax: 1,
  status: "working", conversation: [],
};

test("Groq receives the configured model, API key, and prompts", async () => {
  globalThis.fetch = async (input, init) => {
    assert.equal(input, "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(init?.method, "POST");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer test-key");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, config.model);
    assert.deepEqual(body.messages, [{ role: "system", content: "system" }, { role: "user", content: "user" }]);
    assert.equal(body.include_reasoning, false);
    return Response.json({ choices: [{ message: { content: "Check in!", reasoning: "private" } }] });
  };
  assert.equal(await chat(config, "system", "user"), "Check in!");
});

test("missing Groq key skips the network and uses keyword rules", async () => {
  globalThis.fetch = async () => { assert.fail("must not call Groq without a key"); };
  const agent = new CheckInAgent(true, { ...config, apiKey: "" });
  assert.equal(await agent.ask(situation), fallback.question(situation));
  assert.deepEqual(await agent.understand(situation, "I'm working on it"), {
    ...fallback.judge(situation, "I'm working on it"), byAi: false,
  });
});

test("Groq rate limits fall back without retrying the failed request", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response("rate limit", { status: 429 }); };
  const agent = new CheckInAgent(true, config);
  assert.equal((await agent.understand(situation, "I'm working on it")).byAi, false);
  assert.equal(calls, 1);
});

test("valid Groq decisions are tagged as AI and malformed decisions are corrected once", async () => {
  let calls = 0;
  globalThis.fetch = async (_input, init) => {
    calls++;
    if (calls === 2) assert.match(JSON.parse(String(init?.body)).messages[1].content, /last answer was rejected/);
    return Response.json({ choices: [{ message: { content: calls === 1 ? "bad JSON" : JSON.stringify({
      verdict: "working", extra_hours: 0, reply: "Thanks for the update!",
    }) } }] });
  };
  const agent = new CheckInAgent(true, config);
  assert.equal(agent.model, config.model);
  assert.deepEqual(await agent.understand(situation, "Making progress"), {
    verdict: "working", extraHours: 0, reply: "Thanks for the update!", byAi: true,
  });
  assert.equal(calls, 2);
});

test("production warns when AI is enabled without a Groq key", () => {
  const settings = { ...loadSettings(), appEnv: "production" as const, llmEnabled: true, groqApiKey: "" };
  assert.ok(productionProblems(settings).some(p => p.setting === "GROQ_API_KEY" && !p.fatal));
  assert.ok(!productionProblems({ ...settings, llmEnabled: false }).some(p => p.setting === "GROQ_API_KEY"));
});
