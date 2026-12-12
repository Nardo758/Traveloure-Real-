/**
 * Adapter shape proofs with fake SDK clients. No network and no key use.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { anthropicAdapter } from "../services/ai-gateway/anthropic";
import { openaiCompatibleAdapter } from "../services/ai-gateway/openai-compatible";
import { FIXED_BASE_URLS, SDK_MAX_RETRIES, SDK_TIMEOUT_MS } from "../services/ai-gateway/base-urls";

test("Anthropic adapter maps usage/truncation/no text and uses the fixed client options", async () => {
  let seen: any = null;
  const factory = (opts: any) => {
    seen = opts;
    return { messages: { create: async () => ({
      content: [{ type: "text", text: "hello" }],
      model: "claude-test",
      usage: { input_tokens: 11, output_tokens: 7 },
      stop_reason: "max_tokens",
    }) } };
  };
  const out = await anthropicAdapter({ apiKey: "fake", model: "m", system: "s", user: "u", maxOutputTokens: 10, temperature: 0 }, factory);
  assert.deepEqual(out, { text: "hello", model: "claude-test", usage: { input_tokens: 11, output_tokens: 7 }, truncated: true });
  assert.equal(seen.baseURL, FIXED_BASE_URLS.anthropic);
  assert.equal(seen.maxRetries, SDK_MAX_RETRIES);
  assert.equal(seen.timeout, SDK_TIMEOUT_MS);

  const empty = await anthropicAdapter({ apiKey: "fake", model: "m", system: "s", user: "u", maxOutputTokens: 10, temperature: 0 }, () => ({
    messages: { create: async () => ({ content: [], model: "m" }) },
  }));
  assert.equal(empty.text, "");
});

test("OpenAI-compatible adapter maps usage/truncation and never invents usage", async () => {
  let seen: any = null;
  const factory = (opts: any) => {
    seen = opts;
    return { chat: { completions: { create: async () => ({
      choices: [{ message: { content: "hello" }, finish_reason: "length" }],
      model: "deepseek-test",
      usage: { prompt_tokens: 9, completion_tokens: 4 },
    }) } } };
  };
  const out = await openaiCompatibleAdapter({ provider: "deepseek", apiKey: "fake", model: "m", system: "s", user: "u", maxOutputTokens: 10, temperature: 0 }, factory);
  assert.deepEqual(out, { text: "hello", model: "deepseek-test", usage: { input_tokens: 9, output_tokens: 4 }, truncated: true });
  assert.equal(seen.baseURL, FIXED_BASE_URLS.deepseek);
  assert.equal(seen.maxRetries, 0);
  assert.equal(seen.timeout, 120_000);

  let missingSeen: any = null;
  const missing = await openaiCompatibleAdapter({ provider: "openai", apiKey: "fake", model: "m", system: "s", user: "u", maxOutputTokens: 10, temperature: 0 }, (opts: any) => {
    missingSeen = opts;
    return { chat: { completions: { create: async () => ({ choices: [{ message: { content: "x" } }] }) } } };
  });
  assert.equal(missing.usage, undefined);
  assert.equal(missingSeen.baseURL, FIXED_BASE_URLS.openai);
});

test("every provider has its exact fixed base URL", () => {
  assert.deepEqual(FIXED_BASE_URLS, {
    anthropic: "https://api.anthropic.com",
    openai: "https://api.openai.com/v1",
    deepseek: "https://api.deepseek.com",
    xai: "https://api.x.ai/v1",
  });
});
