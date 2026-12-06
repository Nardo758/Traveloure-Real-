/**
 * Anthropic adapter. The client factory is injectable so tests use a fake SDK with no network.
 */
import Anthropic from "@anthropic-ai/sdk";
import { FIXED_BASE_URLS, SDK_MAX_RETRIES, SDK_TIMEOUT_MS } from "./base-urls";
import type { GatewayUsage } from "./types";

export interface AnthropicInput {
  apiKey: string;
  model: string;
  system: string;
  user: string;
  maxOutputTokens: number;
  temperature: number;
}

export type AnthropicClient = {
  messages: {
    create: (body: {
      model: string; max_tokens: number; temperature: number; system: string;
      messages: Array<{ role: "user"; content: string }>;
    }) => Promise<{
      content: Array<{ type: string; text?: string }>;
      model?: string;
      usage?: { input_tokens: number; output_tokens: number };
      stop_reason?: string | null;
    }>;
  };
};

export type AnthropicClientFactory = (opts: {
  apiKey: string; baseURL: string; maxRetries: number; timeout: number;
}) => AnthropicClient;

const defaultFactory: AnthropicClientFactory = (opts) => new Anthropic(opts) as unknown as AnthropicClient;

export async function anthropicAdapter(
  input: AnthropicInput,
  factory: AnthropicClientFactory = defaultFactory,
): Promise<{ text: string; model?: string; usage?: GatewayUsage; truncated?: boolean }> {
  const client = factory({
    apiKey: input.apiKey,
    baseURL: FIXED_BASE_URLS.anthropic,
    maxRetries: SDK_MAX_RETRIES,
    timeout: SDK_TIMEOUT_MS,
  });
  const response = await client.messages.create({
    model: input.model,
    max_tokens: input.maxOutputTokens,
    temperature: input.temperature,
    system: input.system,
    messages: [{ role: "user", content: input.user }],
  });
  const block = response.content.find((b) => b.type === "text");
  return {
    text: block?.text ?? "",
    model: response.model,
    usage: response.usage
      ? { input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens }
      : undefined,
    truncated: response.stop_reason === "max_tokens",
  };
}
