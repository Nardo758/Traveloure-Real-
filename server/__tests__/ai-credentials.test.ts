/**
 * Market Builder P1 acceptance proofs.
 *
 * Pure crypto + DB service + live local HTTP. HTTP tests are local-only: they read the dev
 * owner/platform logins and skip loudly if an active admin key already exists (so this suite never
 * deletes or supersedes a row it did not create).
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { desc, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { aiProviderCredentials, accessAuditLogs } from "@shared/schema";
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
const PLATFORM_FILE = "deepseek-rebuild-pack/local-platform-admin-login.txt";

let baselineIds = new Set<string>();
let baselineActive = 0;
let canMutate = true;

function loadLogin(file: string): { email: string; password: string } {
  const text = fs.readFileSync(file, "utf8");
  return {
    email: /^email=(.+)$/m.exec(text)?.[1]?.trim() ?? "",
    password: /^password=(.+)$/m.exec(text)?.[1]?.trim() ?? "",
  };
}

async function login(base: string, email: string, password: string): Promise<string> {
  const response = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(response.status, 200, `login ${email}`);
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

async function api(base: string, cookie: string, method: string, path: string, body?: unknown) {
  const allowsBody = body !== undefined && method !== "GET" && method !== "HEAD";
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    ...(allowsBody ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* keep text */ }
  return { status: response.status, text, json };
}

async function cleanupTestRows() {
  const rows = await db.select({ id: aiProviderCredentials.id }).from(aiProviderCredentials);
  const created = rows.filter((r) => !baselineIds.has(r.id)).map((r) => r.id);
  if (created.length > 0) {
    await db.delete(aiProviderCredentials).where(inArray(aiProviderCredentials.id, created));
  }
}

function skipIfActive(t: any): boolean {
  if (!canMutate) {
    t.skip("an active admin key exists; refusing to supersede or delete it");
    return true;
  }
  return false;
}

before(async () => {
  const rows = await db.select({ id: aiProviderCredentials.id, status: aiProviderCredentials.status }).from(aiProviderCredentials);
  baselineIds = new Set(rows.map((r) => r.id));
  baselineActive = rows.filter((r) => r.status === "active").length;
  canMutate = baselineActive === 0;
});

after(async () => {
  await cleanupTestRows();
});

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
  const shortTag = { ...row, tag: Buffer.from(encrypted.tag, "base64").subarray(0, 8).toString("base64") };
  assert.throws(() => decryptKey(shortTag, { key: master.key }), "truncated tag fails");
  assert.throws(() => decryptKey({ ...row, provider: "openai" }, { key: master.key }), "AAD provider mismatch fails");
  assert.throws(() => decryptKey({ ...row, id: crypto.randomUUID() }, { key: master.key }), "AAD id mismatch fails");
});

test("2 GET never contains ciphertext or material; only last4", async (t) => {
  if (skipIfActive(t)) return;
  process.env.AI_KEYS_MASTER_KEY = MASTER;
  try {
    await setKey("anthropic", FAKE, "test-owner-id");
    const payload = await listKeyStatus();
    const text = JSON.stringify(payload);
    assert.equal(text.includes(FAKE), false, "no full key");
    assert.equal(text.includes("ciphertext"), false, "no ciphertext field");
    const anthropic = payload.providers.find((p) => p.provider === "anthropic")!;
    assert.equal(anthropic.source, "admin");
    assert.equal(anthropic.last4, "9Z9Z");
  } finally {
    await cleanupTestRows();
  }
});

test("3 leak test: set/test/rotate/revoke produce no key in stdout, HTTP bodies or audit", async (t) => {
  const envText = fs.existsSync(".env") ? fs.readFileSync(".env", "utf8") : "";
  if (!/^AI_KEYS_TEST_TRANSPORT=stub$/m.test(envText)) {
    t.skip("AI_KEYS_TEST_TRANSPORT=stub is not set on the local server; refusing a real provider call");
    return;
  }
  if (skipIfActive(t)) return;
  const redacted = JSON.stringify(redactLogArg({ apiKey: FAKE, body: { api_key: FAKE, authorization: FAKE } }));
  assert.equal(redacted.includes(FAKE), false, "logger body fields are redacted");

  const child = spawn(process.execPath, ["scripts/dev.mjs"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: "5601",
      STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY ?? "sk_test_local_bento_placeholder",
      SESSION_SECRET: process.env.SESSION_SECRET ?? "local-bento-session-placeholder",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  child.stdout?.on("data", (d) => { stdout += String(d); });
  child.stderr?.on("data", (d) => { stdout += String(d); });
  const base = "http://localhost:5601";
  try {
    let healthy = false;
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(`${base}/api/health`)).status === 200) { healthy = true; break; }
      } catch { /* wait */ }
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (!healthy) console.log("child server tail:", stdout.slice(-2000));
    assert.equal(healthy, true, "local server on 5601 started");
    const owner = loadLogin(OWNER_FILE);
    const ownerCookie = await login(base, owner.email, owner.password);
    const bodies: string[] = [];
    for (const [method, path, body] of [
      ["PUT", "/api/admin/ai-keys/anthropic", { apiKey: FAKE }],
      ["POST", "/api/admin/ai-keys/anthropic/test", {}],
      ["PUT", "/api/admin/ai-keys/anthropic", { apiKey: "sk-test-FAKE-rotate-9Z9Z" }],
      ["DELETE", "/api/admin/ai-keys/anthropic", undefined],
    ] as const) {
      const response = await api(base, ownerCookie, method, path, body);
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
    assert.equal(stdout.includes("sk-test-FAKE"), false, "no key in real server stdout/stderr");
  } finally {
    if (process.platform === "win32" && child.pid) {
      spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      child.kill("SIGTERM");
    }
    await cleanupTestRows();
  }
});

test("4 rotation supersedes: old material is wiped and exactly one row is active", async (t) => {
  if (skipIfActive(t)) return;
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
    await cleanupTestRows();
  }
});

test("5 guard: platform_admin refused on all key routes; owner passes; unauth 401", async () => {
  assert.equal(staffMayPassBlanketGuard("platform_admin", "GET", "/api/admin/ai-keys"), true);
  for (const method of ["PUT", "POST", "DELETE"]) {
    assert.equal(staffMayPassBlanketGuard("platform_admin", method, "/api/admin/ai-keys/anthropic"), false, `${method} owner pattern`);
  }
  const owner = loadLogin(OWNER_FILE);
  const platform = loadLogin(PLATFORM_FILE);
  const ownerCookie = await login(BASE, owner.email, owner.password);
  const platformCookie = await login(BASE, platform.email, platform.password);
  const cases = [
    ["GET", "/api/admin/ai-keys"],
    ["PUT", "/api/admin/ai-keys/anthropic"],
    ["POST", "/api/admin/ai-keys/anthropic/test"],
    ["DELETE", "/api/admin/ai-keys/anthropic"],
  ] as const;
  for (const [method, path] of cases) {
    assert.equal((await api(BASE, "", method, path, { apiKey: FAKE })).status, 401, `unauth ${method}`);
    assert.equal((await api(BASE, platformCookie, method, path, { apiKey: FAKE })).status, 403, `platform ${method}`);
  }
  assert.equal((await api(BASE, ownerCookie, "GET", "/api/admin/ai-keys")).status, 200, "owner GET passes");
});

test("6 resolver: admin beats env; env used without admin; none when neither; missing master disables admin", async (t) => {
  if (skipIfActive(t)) return;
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
    await cleanupTestRows();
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

test("8 POST test handler returns 500 ai_key_failed when the resolver throws", async () => {
  const { postTestProviderHandler } = await import("../routes/admin-ai-keys.routes");
  const response: any = {
    statusCode: 0,
    body: null,
    status(code: number) { this.statusCode = code; return this; },
    json(body: unknown) { this.body = body; return this; },
  };
  const req = { params: { provider: "anthropic" }, body: {}, staffActor: { role: "owner" }, user: { id: "test-owner-id" } };
  await postTestProviderHandler(req, response, async () => { throw new Error("resolver failed"); });
  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.body, { error: "ai_key_failed" });
});

test("9 PUT handler returns 503 master_key_missing when the master key is unset", async () => {
  const prior = process.env.AI_KEYS_MASTER_KEY;
  delete process.env.AI_KEYS_MASTER_KEY;
  try {
    const { putProviderKeyHandler } = await import("../routes/admin-ai-keys.routes");
    const response: any = {
      statusCode: 0,
      body: null,
      status(code: number) { this.statusCode = code; return this; },
      json(body: unknown) { this.body = body; return this; },
    };
    const req = { params: { provider: "anthropic" }, body: { apiKey: "sk-test-FAKE-put-9Z9Z" }, user: { id: "test-owner-id" } };
    await putProviderKeyHandler(req, response);
    assert.equal(response.statusCode, 503);
    assert.equal(response.body.code, "master_key_missing");
  } finally {
    if (prior === undefined) delete process.env.AI_KEYS_MASTER_KEY;
    else process.env.AI_KEYS_MASTER_KEY = prior;
  }
});
