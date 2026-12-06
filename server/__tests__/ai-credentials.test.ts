/**
 * Market Builder P1 acceptance proofs.
 *
 * Pure crypto + DB service + live local HTTP (owner and platform_admin sessions). The HTTP half
 * expects the local server on :5055 and the dev owner login file; it is a local P1 gate, not a CI
 * hermetically sealed suite.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { desc, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { aiProviderCredentials } from "@shared/schema";
import { accessAuditLogs } from "@shared/schema";
import {
  decryptKey,
  encryptKey,
  listKeyStatus,
  masterKeyConfigured,
  resolveProviderKey,
  revokeKey,
  setKey,
  testProviderConnection,
} from "../services/ai-credentials.service";
import { staffMayPassBlanketGuard } from "@shared/staff-permissions";
import { redactLogArg } from "../infrastructure/logger";

const BASE = "http://localhost:5055";
const MASTER = Buffer.alloc(32, 7).toString("base64");
const FAKE = "sk-test-FAKE-p1roundtrip-9Z9Z";
const OWNER_FILE = "deepseek-rebuild-pack/local-owner-login.txt";

function loadOwner(): { email: string; password: string } {
  const text = fs.readFileSync(OWNER_FILE, "utf8");
  return {
    email: /^email=(.+)$/m.exec(text)?.[1]?.trim() ?? "",
    password: /^password=(.+)$/m.exec(text)?.[1]?.trim() ?? "",
  };
}

async function login(email: string, password: string): Promise<string> {
  const response = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(response.status, 200, `login ${email}`);
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

async function api(cookie: string, method: string, path: string, body?: unknown) {
  const allowsBody = body !== undefined && method !== "GET" && method !== "HEAD";
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    ...(allowsBody ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* keep text */ }
  return { status: response.status, text, json };
}

async function cleanupProviders() {
  await db.delete(aiProviderCredentials).where(inArray(aiProviderCredentials.provider, ["anthropic", "openai", "deepseek", "xai"]));
}

test("1 encrypt/decrypt round-trip; tampered ciphertext, IV, tag and AAD fail", () => {
  const master = { key: Buffer.from(MASTER, "base64"), version: 1 };
  const id = crypto.randomUUID();
  const encrypted = encryptKey(FAKE, "anthropic", id, master);
  const row = { id, provider: "anthropic" as const, ...encrypted };
  assert.equal(decryptKey(row, { key: master.key }), FAKE);
  for (const field of ["ciphertext", "iv", "tag"] as const) {
    const tampered = { ...row, [field]: Buffer.from("A".repeat(16)).toString("base64") };
    assert.throws(() => decryptKey(tampered, { key: master.key }), `${field} tamper fails`);
  }
  assert.throws(() => decryptKey({ ...row, provider: "openai" }, { key: master.key }), "AAD provider mismatch fails");
  assert.throws(() => decryptKey({ ...row, id: crypto.randomUUID() }, { key: master.key }), "AAD id mismatch fails");
});

test("2 GET never contains ciphertext or material; only last4", async () => {
  await cleanupProviders();
  process.env.AI_KEYS_MASTER_KEY = MASTER;
  await setKey("anthropic", FAKE, "test-owner-id");
  try {
    const payload = await listKeyStatus();
    const text = JSON.stringify(payload);
    assert.equal(text.includes(FAKE), false, "no full key");
    assert.equal(text.includes("ciphertext"), false, "no ciphertext field");
    const anthropic = payload.providers.find((p) => p.provider === "anthropic")!;
    assert.equal(anthropic.source, "admin");
    assert.equal(anthropic.last4, "9Z9Z");
  } finally {
    await cleanupProviders();
  }
});

test("3 leak test: set/test/rotate/revoke never exposes the key; logger redacts it", async () => {
  const redacted = JSON.stringify(redactLogArg({ apiKey: FAKE, body: { api_key: FAKE, authorization: FAKE } }));
  assert.equal(redacted.includes(FAKE), false, "logger body fields are redacted");
  const owner = loadOwner();
  const ownerCookie = await login(owner.email, owner.password);
  await cleanupProviders();
  try {
    const bodies: string[] = [];
    for (const [method, path, body] of [
      ["PUT", "/api/admin/ai-keys/anthropic", { key: FAKE }],
      ["POST", "/api/admin/ai-keys/anthropic/test", {}],
      ["PUT", "/api/admin/ai-keys/anthropic", { key: "sk-test-FAKE-rotate-9Z9Z" }],
      ["DELETE", "/api/admin/ai-keys/anthropic", undefined],
    ] as const) {
      const response = await api(ownerCookie, method, path, body);
      bodies.push(response.text);
      assert.ok(response.status < 500, `${method} ${path} status ${response.status}`);
    }
    assert.equal(bodies.join("\n").includes("sk-test-FAKE"), false, "no key in any HTTP body");
    const audits = await db.select({ metadata: accessAuditLogs.metadata, action: accessAuditLogs.action })
      .from(accessAuditLogs)
      .where(inArray(accessAuditLogs.action, ["ai_key.set", "ai_key.test", "ai_key.rotate", "ai_key.revoke"]))
      .orderBy(desc(accessAuditLogs.createdAt))
      .limit(10);
    assert.ok(audits.length >= 3, "key actions are audited");
    assert.equal(JSON.stringify(audits).includes("sk-test-FAKE"), false, "no key in audit metadata");
  } finally {
    await cleanupProviders();
  }
});

test("4 rotation supersedes: old material is wiped and exactly one row is active", async () => {
  await cleanupProviders();
  process.env.AI_KEYS_MASTER_KEY = MASTER;
  try {
    await setKey("anthropic", FAKE, "test-owner-id");
    await setKey("anthropic", "sk-test-FAKE-second-9Z9Z", "test-owner-id");
    const rows = await db.select().from(aiProviderCredentials).where(eq(aiProviderCredentials.provider, "anthropic"));
    const active = rows.filter((r) => r.status === "active");
    const old = rows.filter((r) => r.status === "superseded");
    assert.equal(active.length, 1);
    assert.equal(old.length, 1);
    assert.equal(old[0].ciphertext, null);
    assert.equal(old[0].iv, null);
    assert.equal(old[0].tag, null);
  } finally {
    await cleanupProviders();
  }
});

test("5 guard: platform_admin refused on all key routes; owner passes; unauth 401", async () => {
  assert.equal(staffMayPassBlanketGuard("platform_admin", "GET", "/api/admin/ai-keys"), true, "GET reaches explicit owner check");
  for (const method of ["PUT", "POST", "DELETE"]) {
    assert.equal(staffMayPassBlanketGuard("platform_admin", method, "/api/admin/ai-keys/anthropic"), false, `${method} owner pattern`);
  }
  const owner = loadOwner();
  const ownerCookie = await login(owner.email, owner.password);
  const platformCookie = await login("test-admin@traveloure.test", "TestPass123!");
  const cases = [
    ["GET", "/api/admin/ai-keys"],
    ["PUT", "/api/admin/ai-keys/anthropic"],
    ["POST", "/api/admin/ai-keys/anthropic/test"],
    ["DELETE", "/api/admin/ai-keys/anthropic"],
  ] as const;
  for (const [method, path] of cases) {
    assert.equal((await api("", method, path, { key: FAKE })).status, 401, `unauth ${method}`);
    assert.equal((await api(platformCookie, method, path, { key: FAKE })).status, 403, `platform ${method}`);
  }
  assert.equal((await api(ownerCookie, "GET", "/api/admin/ai-keys")).status, 200, "owner GET passes");
});

test("6 resolver: admin beats env; env used without admin; none when neither; missing master disables admin", async () => {
  await cleanupProviders();
  const prior = { ...process.env };
  try {
    process.env.AI_KEYS_MASTER_KEY = MASTER;
    process.env.ANTHROPIC_API_KEY = "sk-test-FAKE-env-9Z9Z";
    await setKey("anthropic", FAKE, "test-owner-id");
    assert.deepEqual(await resolveProviderKey("anthropic"), { key: FAKE, source: "admin" });
    await revokeKey("anthropic");
    assert.deepEqual(await resolveProviderKey("anthropic"), { key: "sk-test-FAKE-env-9Z9Z", source: "environment" });
    delete process.env.ANTHROPIC_API_KEY;
    assert.equal(await resolveProviderKey("anthropic"), null);
    await setKey("anthropic", FAKE, "test-owner-id");
    const savedKey = process.env.AI_KEYS_MASTER_KEY;
    delete process.env.AI_KEYS_MASTER_KEY;
    assert.equal(masterKeyConfigured(), false);
    process.env.ANTHROPIC_API_KEY = "sk-test-FAKE-env-9Z9Z";
    assert.deepEqual(await resolveProviderKey("anthropic"), { key: "sk-test-FAKE-env-9Z9Z", source: "environment" });
    process.env.AI_KEYS_MASTER_KEY = savedKey;
  } finally {
    process.env = prior;
    await cleanupProviders();
  }
});

test("7 stub transport refuses in production and returns a sanitized rejection locally", async () => {
  const prior = { ...process.env };
  try {
    process.env.AI_KEYS_TEST_TRANSPORT = "stub";
    process.env.NODE_ENV = "production";
    const refused = await testProviderConnection("anthropic", FAKE);
    assert.equal(refused.ok, false);
    assert.equal(refused.errorClass, "stub_refused");
    assert.equal(refused.message.includes("sk-test"), false);
    process.env.NODE_ENV = "test";
    const local = await testProviderConnection("anthropic", FAKE);
    assert.equal(local.ok, false);
    assert.equal(local.errorClass, "rejected");
    assert.equal(local.message, "The provider rejected this key.");
  } finally {
    process.env = prior;
  }
});
