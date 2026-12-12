/**
 * Fixed provider hosts. There is deliberately no admin-entered base URL.
 */
import type { AiProvider } from "../ai-credentials.service";

export const FIXED_BASE_URLS: Readonly<Record<AiProvider, string>> = {
  anthropic: "https://api.anthropic.com",
  openai: "https://api.openai.com/v1",
  deepseek: "https://api.deepseek.com",
  xai: "https://api.x.ai/v1",
};

export const SDK_MAX_RETRIES = 0;
export const SDK_TIMEOUT_MS = 120_000;
