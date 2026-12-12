/**
 * AN EVENT CAN BE SAVED AND UNSAVED, AND AN UNAUTHENTICATED SAVE IS REFUSED (owner-approved Dec 10 2026).
 *
 * The pure half — that "event" is on the allowlist and the body parses — is `shared/__tests__/saved-item-event.test.ts`.
 * THIS file proves the RAIL: the shipped `POST` / `GET` / `DELETE /api/saved-items` path with the shipped session auth,
 * driven exactly as the event Details view drives it, and the refused case a signed-out traveler would hit.
 *
 *   S1  a signed-in traveler saves an event: 201, the row names the session's own id and the event's source id.
 *   S2  the same save presses again: idempotent, no second row (the unique (user, type, id) index holds).
 *   S3  the shelf read returns it, so the Details heart can render "Saved".
 *   S4  unsaving removes it, and the shelf read no longer returns it.
 *   S5  a SIGNED-OUT save is refused with 401 and writes nothing — the owner is the session, never the body.
 *   S6  an event-shaped body with an unknown kind is still refused 400 (the allowance did not widen the enum).
 *
 * SERVER REQUIRED (JOURNEY_BASE_URL, default :5000) + DISPOSABLE DB ONLY. The one user this file registers and the rows
 * it saves are created and deleted by it. No Stripe key is exercised.
 *
 * Run against a local dev server:
 *   JOURNEY_DB_WRITES_OK=1 npx tsx --test --test-force-exit server/__tests__/saved-item-event.http.test.ts
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

const BASE_URL = process.env.JOURNEY_BASE_URL || "http://127.0.0.1:5000";
const PASSWORD = "TestPass123!";
const RUN = crypto.randomUUID().slice(0, 8);
const EMAIL = `saved-event-${RUN}@t.test`;

const DISPOSABLE_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0", ""]);
async function assertDisposableDb(): Promise<void> {
  if (process.env.JOURNEY_DB_WRITES_OK === "1") return;
  let host: string | null = null;
  try {
    host = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL).hostname : null;
  } catch {
    host = null;
  }
  assert.ok(
    DISPOSABLE_HOSTS.has(host ?? ""),
    `refusing to write to a non-disposable database (host=${host}); set JOURNEY_DB_WRITES_OK=1 to override`,
  );
}

type SavedRow = { id: string; userId?: string; contentType: string; contentId: string; contentName: string; city: string | null };

function api(path: string, cookie: string | undefined, method = "GET", body?: unknown) {
  return fetch(`${BASE_URL}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

/** The exact body `EventDetails` sends (buildSaveItem in the client, contentType "event"). */
const EVENT_BODY = {
  contentType: "event",
  contentId: `kyoto-chionin-bell-${RUN}`,
  contentName: "New Year's Eve bell at Chion-in",
  contentImage: null,
  city: "Kyoto",
};

let cookie = "";
let userId = "";

before(async () => {
  const health = await fetch(`${BASE_URL}/api/health`).catch(() => null);
  assert.ok(health && health.ok, `server must be running on ${BASE_URL}`);
  await assertDisposableDb();
  const { registerAndSignIn } = await import("./fixtures/register-and-sign-in");
  const actor = await registerAndSignIn({ baseUrl: BASE_URL, email: EMAIL, password: PASSWORD });
  cookie = actor.cookie;
  userId = actor.id;
});

after(async () => {
  // Best effort: the suite removes its own row; a leftover user is inert on a disposable database.
  if (cookie) await api(`/api/saved-items/saved-event-${RUN}`, cookie, "DELETE").catch(() => undefined);
});

test("S1 a signed-in traveler saves an event", async () => {
  const res = await api("/api/saved-items", cookie, "POST", EVENT_BODY);
  assert.equal(res.status, 201, await res.clone().text());
  const row = (await res.json()) as SavedRow;
  assert.equal(row.userId, userId, "the row names the SESSION's user, not the body's");
  assert.equal(row.contentType, "event");
  assert.equal(row.contentId, EVENT_BODY.contentId);
  assert.equal(row.contentName, EVENT_BODY.contentName);
  assert.equal(row.city, "Kyoto");
});

test("S2 pressing save again is idempotent — one row, 200 and the existing one", async () => {
  const res = await api("/api/saved-items", cookie, "POST", EVENT_BODY);
  assert.equal(res.status, 200);
  const row = (await res.json()) as SavedRow;
  assert.equal(row.contentId, EVENT_BODY.contentId);
  const all = (await (await api("/api/saved-items", cookie)).json()) as SavedRow[];
  const same = all.filter((r) => r.contentType === "event" && r.contentId === EVENT_BODY.contentId);
  assert.equal(same.length, 1, "a second press never doubles the row");
});

test("S3 the shelf read returns the saved event", async () => {
  const all = (await (await api("/api/saved-items", cookie)).json()) as SavedRow[];
  const row = all.find((r) => r.contentType === "event" && r.contentId === EVENT_BODY.contentId);
  assert.ok(row, "the shelf must carry the event the traveler saved");
  assert.equal(row!.contentName, EVENT_BODY.contentName);
});

test("S4 unsaving removes it, and the shelf read stops returning it", async () => {
  const all = (await (await api("/api/saved-items", cookie)).json()) as SavedRow[];
  const row = all.find((r) => r.contentType === "event" && r.contentId === EVENT_BODY.contentId);
  assert.ok(row, "S3 must have left a row to remove");
  const del = await api(`/api/saved-items/${row!.id}`, cookie, "DELETE");
  assert.equal(del.status, 200);
  const after = (await (await api("/api/saved-items", cookie)).json()) as SavedRow[];
  assert.equal(
    after.some((r) => r.contentType === "event" && r.contentId === EVENT_BODY.contentId),
    false,
  );
});

test("S5 a signed-out save is refused with 401, and writes nothing", async () => {
  const before = await api("/api/saved-items", cookie);
  const beforeCount = ((await before.json()) as SavedRow[]).length;

  const res = await api("/api/saved-items", undefined, "POST", EVENT_BODY);
  assert.equal(res.status, 401, "the route is auth-gated before it parses a body");

  const afterCount = ((await (await api("/api/saved-items", cookie)).json()) as SavedRow[]).length;
  assert.equal(afterCount, beforeCount, "a refused save is not a deferred one");
});

test("S6 an unknown kind is still refused 400 — the allowance did not widen the enum", async () => {
  const res = await api("/api/saved-items", cookie, "POST", { ...EVENT_BODY, contentType: "ready-made" });
  assert.equal(res.status, 400);
});
