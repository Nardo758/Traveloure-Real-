/**
 * OpenAI-compatible adapter (OpenAI, DeepSeek, xAI). The client factory is injectable so tests use
 * a fake SDK with no network.
 */
import OpenAI from "openai";
import { FIXED_BASE_URLS, SDK_MAX_RETRIES, SDK_TIMEOUT_MS } from "./base-urls";
import type { AiProvider } from "../ai-credentials.service";
import type { GatewayUsage } from "./types";

export interface OpenAICompatibleInput {
  provider: Exclude<AiProvider, "anthropic">;
  apiKey: string;
  model: string;
  system: string;
  user: string;
  maxOutputTokens: number;
  temperature: number;
}

export type OpenAICompatibleClient = {
  chat: {
    completions: {
      create: (body: {
        model: string; max_tokens: number; temperature: number;
        messages: Array<{ role: "system" | "user"; content: string }>;
      }) => Promise<{
        choices?: Array<{ message?: { content?: string | null }; finish_reason?: string | null }>;
        model?: string;
        usage?: { prompt_tokens: number; completion_tokens: number };
      }>;
    };
  };
};

export type OpenAICompatibleClientFactory = (opts: {
  apiKey: string; baseURL: string; maxRetries: number; timeout: number;
}) => OpenAICompatibleClient;

const defaultFactory: OpenAICompatibleClientFactory = (opts) => new OpenAI(opts) as unknown as OpenAICompatibleClient;

export async function openaiCompatibleAdapter(
  input: OpenAICompatibleInput,
  factory: OpenAICompatibleClientFactory = defaultFactory,
): Promise<{ text: string; model?: string; usage?: GatewayUsage; truncated?: boolean }> {
  const client = factory({
    apiKey: input.apiKey,
    baseURL: FIXED_BASE_URLS[input.provider],
    maxRetries: SDK_MAX_RETRIES,
    timeout: SDK_TIMEOUT_MS,
  });
  const response = await client.chat.completions.create({
    model: input.model,
    max_tokens: input.maxOutputTokens,
    temperature: input.temperature,
    messages: [{ role: "system", content: input.system }, { role: "user", content: input.user }],
  });
  return {
    text: response.choices?.[0]?.message?.content ?? "",
    model: response.model,
    usage: response.usage
      ? { input_tokens: response.usage.prompt_tokens, output_tokens: response.usage.completion_tokens }
      : undefined,
    truncated: response.choices?.[0]?.finish_reason === "length",
  };
}
