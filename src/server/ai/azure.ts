// Talking to Azure OpenAI with plain `fetch`, signed in with your Azure login. No API key.
//
// Getting a token, in this order (a small version of Azure's DefaultAzureCredential):
//   1. Managed identity, when deployed to Azure App Service / Container Apps
//      (they set IDENTITY_ENDPOINT and IDENTITY_HEADER for us).
//   2. The Azure CLI on your machine: after `az login`, `az account get-access-token`
//      hands out a token for the signed-in account.
// Tokens last about an hour; we keep one until five minutes before it expires.
//
// Your account (or the app's identity) needs the "Cognitive Services OpenAI User" role on
// the Azure OpenAI resource.

import { exec } from "node:child_process";
import { promisify } from "node:util";

const RESOURCE = "https://cognitiveservices.azure.com";
const run = promisify(exec);

type Token = { value: string; expiresAt: number };
let cached: Token | null = null;

export async function getToken(): Promise<string> {
  if (cached && cached.expiresAt - Date.now() > 5 * 60_000) return cached.value;
  cached = process.env.IDENTITY_ENDPOINT && process.env.IDENTITY_HEADER ? await fromManagedIdentity() : await fromAzureCli();
  return cached.value;
}

async function fromManagedIdentity(): Promise<Token> {
  const url = `${process.env.IDENTITY_ENDPOINT}?resource=${encodeURIComponent(RESOURCE)}&api-version=2019-08-01`;
  const res = await fetch(url, {
    headers: { "X-IDENTITY-HEADER": process.env.IDENTITY_HEADER! },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`managed identity token failed: ${res.status}`);
  const data = (await res.json()) as { access_token: string; expires_on: string };
  return { value: data.access_token, expiresAt: Number(data.expires_on) * 1000 };
}

async function fromAzureCli(): Promise<Token> {
  // `exec` (not execFile) so Windows finds `az.cmd` on the PATH.
  const { stdout } = await run(`az account get-access-token --resource ${RESOURCE} --output json`, {
    timeout: 30_000,
  });
  const data = JSON.parse(stdout) as { accessToken: string; expires_on?: number; expiresOn?: string };
  const expiresAt = data.expires_on ? data.expires_on * 1000 : Date.parse(data.expiresOn ?? "") || Date.now() + 30 * 60_000;
  return { value: data.accessToken, expiresAt };
}

export type AzureConfig = { endpoint: string; deployment: string; apiVersion: string };

/** One chat completion. With Azure OpenAI the "model" is your deployment's name. */
export async function chat(config: AzureConfig, system: string, user: string): Promise<string> {
  if (!config.endpoint) throw new Error("AZURE_OPENAI_ENDPOINT is not set");
  const url =
    `${config.endpoint.replace(/\/+$/, "")}/openai/deployments/${encodeURIComponent(config.deployment)}` +
    `/chat/completions?api-version=${encodeURIComponent(config.apiVersion)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${await getToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0.3,
      max_tokens: 400,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Azure OpenAI ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { choices: { message: { content: string | null } }[] };
  return data.choices[0]?.message.content ?? "";
}
