/**
 * Market Builder P1 - encrypted provider credentials.
 *
 * AES-256-GCM material only. The plaintext key is never returned by a read path and never logged.
 * The master key is an environment secret (32 bytes base64); without it admin-managed keys are
 * disabled and env-var keys remain the fallback, exactly as the design requires.
 */
import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { aiProviderCredentials } from "@shared/schema";
import { sanitizeAiContentFailure } from "../utils/ai-error-sanitizer";

export const AI_PROVIDERS = ["anthropic", "openai", "deepseek", "xai"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const PROVIDER_ENV: Readonly<Record<AiProvider, string>> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
  xai: "XAI_API_KEY",
};

const PROVIDER_TEST_URL: Readonly<Record<AiProvider, string>> = {
  anthropic: "https://api.anthropic.com/v1/models",
  openai: "https://api.openai.com/v1/models",
  deepseek: "https://api.deepseek.com/models",
  xai: "https://api.x.ai/v1/models",
};

export class MasterKeyUnavailableError extends Error {
  constructor() {
    super("AI_KEYS_MASTER_KEY is not configured");
    this.name = "MasterKeyUnavailableError";
  }
}

export function isAiProvider(value: unknown): value is AiProvider {
  return typeof value === "string" && (AI_PROVIDERS as readonly string[]).includes(value);
}

function masterKeyFromEnv(env: NodeJS.ProcessEnv = process.env): Buffer | null {
  const raw = env.AI_KEYS_MASTER_KEY;
  if (!raw) return null;
  try {
    const key = Buffer.from(raw, "base64");
    return key.length === 32 ? key : null;
  } catch {
    return null;
  }
}

export function masterKeyConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return masterKeyFromEnv(env) !== null;
}

export function masterKeyVersion(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.AI_KEYS_MASTER_KEY_VERSION ?? 1);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

function requireMasterKey(): { key: Buffer; version: number } {
  const key = masterKeyFromEnv();
  if (!key) throw new MasterKeyUnavailableError();
  return { key, version: masterKeyVersion() };
}

export interface EncryptedKeyMaterial {
  ciphertext: string;
  iv: string;
  tag: string;
  masterKeyVersion: number;
}

export function encryptKey(
  plaintext: string,
  provider: AiProvider,
  id: string,
  master?: { key: Buffer; version: number },
): EncryptedKeyMaterial {
  if (!plaintext) throw new Error("Empty key");
  const material = master ?? requireMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", material.key, iv);
  cipher.setAAD(Buffer.from(`${provider}|${id}`, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    masterKeyVersion: material.version,
  };
}

export function decryptKey(
  row: Pick<import("@shared/schema").AiProviderCredential, "id" | "provider" | "ciphertext" | "iv" | "tag" | "masterKeyVersion">,
  master?: { key: Buffer; version?: number },
): string {
  if (!row.ciphertext || !row.iv || !row.tag) throw new Error("Credential material is missing");
  const tag = Buffer.from(row.tag, "base64");
  if (tag.length !== 16) throw new Error("Credential tag must be 16 bytes");
  const material = master ?? requireMasterKey();
  const decipher = crypto.createDecipheriv("aes-256-gcm", material.key, Buffer.from(row.iv, "base64"), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(`${row.provider}|${row.id}`, "utf8"));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(Buffer.from(row.ciphertext, "base64")), decipher.final()]).toString("utf8");
}

export interface KeyStatus {
  provider: AiProvider;
  source: "admin" | "environment" | "none";
  last4: string | null;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
}

export interface KeyStatusPayload {
  providers: KeyStatus[];
  masterKeyConfigured: boolean;
  masterKeyVersion: number;
}

export async function listKeyStatus(env: NodeJS.ProcessEnv = process.env): Promise<KeyStatusPayload> {
  const active = await db
    .select()
    .from(aiProviderCredentials)
    .where(eq(aiProviderCredentials.status, "active"));
  const byProvider = new Map(active.map((row) => [row.provider, row]));
  const providers: KeyStatus[] = AI_PROVIDERS.map((provider) => {
    const admin = byProvider.get(provider);
    if (admin) {
      return {
        provider,
        source: "admin",
        last4: admin.last4,
        lastTestedAt: admin.lastTestedAt?.toISOString() ?? null,
        lastTestOk: admin.lastTestOk ?? null,
      };
    }
    const envValue = env[PROVIDER_ENV[provider]];
    if (envValue) {
      return { provider, source: "environment", last4: envValue.slice(-4), lastTestedAt: null, lastTestOk: null };
    }
    return { provider, source: "none", last4: null, lastTestedAt: null, lastTestOk: null };
  });
  return { providers, masterKeyConfigured: masterKeyConfigured(env), masterKeyVersion: masterKeyVersion(env) };
}

export async function setKey(provider: AiProvider, plaintext: string, actorId: string | null): Promise<{ last4: string; masterKeyVersion: number }> {
  if (!plaintext) throw new Error("Empty key");
  const id = crypto.randomUUID();
  const encrypted = encryptKey(plaintext, provider, id);
  await db.transaction(async (tx) => {
    await tx
      .update(aiProviderCredentials)
      .set({
        status: "superseded",
        ciphertext: null,
        iv: null,
        tag: null,
        supersededAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(aiProviderCredentials.provider, provider), eq(aiProviderCredentials.status, "active")));
    await tx.insert(aiProviderCredentials).values({
      id,
      provider,
      ciphertext: encrypted.ciphertext,
      iv: encrypted.iv,
      tag: encrypted.tag,
      last4: plaintext.slice(-4),
      masterKeyVersion: encrypted.masterKeyVersion,
      status: "active",
      createdBy: actorId,
      updatedAt: new Date(),
    });
  });
  return { last4: plaintext.slice(-4), masterKeyVersion: encrypted.masterKeyVersion };
}

export async function revokeKey(provider: AiProvider): Promise<boolean> {
  const rows = await db
    .update(aiProviderCredentials)
    .set({
      status: "revoked",
      ciphertext: null,
      iv: null,
      tag: null,
      revokedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(aiProviderCredentials.provider, provider), eq(aiProviderCredentials.status, "active")))
    .returning({ id: aiProviderCredentials.id });
  return rows.length > 0;
}

export async function markTestResult(provider: AiProvider, ok: boolean, errorClass: string | null): Promise<void> {
  await db
    .update(aiProviderCredentials)
    .set({ lastTestedAt: new Date(), lastTestOk: ok, lastTestError: ok ? null : errorClass, updatedAt: new Date() })
    .where(and(eq(aiProviderCredentials.provider, provider), eq(aiProviderCredentials.status, "active")));
}

export interface ResolvedProviderKey {
  key: string;
  source: "admin" | "environment";
}

/** Admin key first, then the provider's env var; null when neither is usable. */
export async function resolveProviderKey(provider: AiProvider): Promise<ResolvedProviderKey | null> {
  const master = masterKeyFromEnv();
  if (master) {
    const [row] = await db
      .select()
      .from(aiProviderCredentials)
      .where(and(eq(aiProviderCredentials.provider, provider), eq(aiProviderCredentials.status, "active")))
      .limit(1);
    if (row) return { key: decryptKey(row, { key: master }), source: "admin" };
  }
  const envKey = process.env[PROVIDER_ENV[provider]];
  return envKey ? { key: envKey, source: "environment" } : null;
}

export type TestTransport = (input: { provider: AiProvider; key: string }) => Promise<{ status: number }>;

export interface KeyTestResult {
  ok: boolean;
  errorClass: "none" | "rejected" | "unavailable" | "invalid" | "stub_refused";
  message: string;
}

const REJECTED_MESSAGE = "The provider rejected this key.";

function failure(errorClass: KeyTestResult["errorClass"]): KeyTestResult {
  return {
    ok: false,
    errorClass,
    message: errorClass === "rejected" ? REJECTED_MESSAGE : sanitizeAiContentFailure().message,
  };
}

/**
 * Test connection. A key ending 9Z9Z is the local fake; AI_KEYS_TEST_TRANSPORT=stub returns a
 * sanitized rejection without a network call. The stub itself refuses in production. A provided
 * transport is the only test seam; otherwise a fixed-host minimal GET is made outside tests.
 */
export async function testProviderConnection(
  provider: AiProvider,
  key: string,
  transport?: TestTransport,
): Promise<KeyTestResult> {
  if (process.env.AI_KEYS_TEST_TRANSPORT === "stub") {
    if (process.env.NODE_ENV === "production") return failure("stub_refused");
    if (key.endsWith("9Z9Z")) return failure("rejected");
    return { ok: true, errorClass: "none", message: "Connection accepted (stub)." };
  }
  try {
    const response = transport
      ? await transport({ provider, key })
      : await defaultTransport(provider, key);
    if (response.status >= 200 && response.status < 300) {
      return { ok: true, errorClass: "none", message: "Connection accepted." };
    }
    if (response.status === 401 || response.status === 403) return failure("rejected");
    return failure("unavailable");
  } catch {
    return failure("unavailable");
  }
}

async function defaultTransport(provider: AiProvider, key: string): Promise<{ status: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const headers: Record<string, string> = provider === "anthropic"
      ? { "x-api-key": key, "anthropic-version": "2023-06-01" }
      : { Authorization: `Bearer ${key}` };
    const response = await fetch(PROVIDER_TEST_URL[provider], { method: "GET", headers, signal: controller.signal });
    return { status: response.status };
  } finally {
    clearTimeout(timer);
  }
}
