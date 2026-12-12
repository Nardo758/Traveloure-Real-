/**
 * `createRateLimiter`'s block log (ledger `2026-12-08-plan-share-rsvp`).
 *
 * The factory used to log `req.path` unconditionally. For `/api/plan-share/<token>` that writes a
 * live read grant into the log. The new optional `describePath(req)` lets a token-scoped limiter
 * redact it, while every existing caller keeps the default `req.path` byte for byte.
 *
 * Run: npx tsx --test server/infrastructure/rate-limiter.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRateLimiter } from "./rate-limiter";
import { logger } from "./logger";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcde";

function fakeRes() {
  const out: { headers: Record<string, unknown>; statusCode: number; body: unknown } = {
    headers: {},
    statusCode: 200,
    body: null,
  };
  const res: any = {
    setHeader: (name: string, value: unknown) => {
      out.headers[name] = value;
    },
    status: (code: number) => {
      out.statusCode = code;
      return res;
    },
    json: (body: unknown) => {
      out.body = body;
      return res;
    },
  };
  return { res, out };
}

function fakeReq(path: string, token = TOKEN): any {
  return { ip: "203.0.113.9", path, params: { token }, method: "GET" };
}

function once(limiter: any, req: any): { next: boolean; out: ReturnType<typeof fakeRes>["out"] } {
  const { res, out } = fakeRes();
  let next = false;
  limiter(req, res, () => {
    next = true;
  });
  return { next, out };
}

function captureWarn<T>(fn: () => T): { result: T; calls: Array<Record<string, unknown>> } {
  const calls: Array<Record<string, unknown>> = [];
  const original = logger.warn;
  (logger as any).warn = (first: any) => {
    if (first && typeof first === "object") calls.push(first);
  };
  try {
    return { result: fn(), calls };
  } finally {
    (logger as any).warn = original;
  }
}

describe("createRateLimiter keeps the default log path", () => {
  it("writes req.path when no describePath is given", () => {
    const key = `default-${Math.random()}`;
    const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 1, keyGenerator: () => key });
    const path = `/api/plan-share/${TOKEN}`;

    const first = captureWarn(() => once(limiter, fakeReq(path)));
    assert.equal(first.result.next, true);
    assert.equal(first.calls.length, 0);

    const second = captureWarn(() => once(limiter, fakeReq(path)));
    assert.equal(second.result.next, false);
    assert.equal(second.result.out.statusCode, 429);
    assert.equal(second.calls.length, 1);
    assert.equal(second.calls[0].path, path, "the default is unchanged: the raw request path");
  });
});

describe("createRateLimiter honours describePath", () => {
  it("logs the redacted path, never the token", () => {
    const key = `redacted-${Math.random()}`;
    const limiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 1,
      keyGenerator: () => key,
      describePath: () => "/api/plan-share/[token]",
    });
    const path = `/api/plan-share/${TOKEN}`;
    once(limiter, fakeReq(path));

    const second = captureWarn(() => once(limiter, fakeReq(path)));
    assert.equal(second.result.out.statusCode, 429);
    assert.equal(second.calls.length, 1);
    assert.equal(second.calls[0].path, "/api/plan-share/[token]");
    assert.ok(!JSON.stringify(second.calls[0]).includes(TOKEN), "the log line carried the token");
  });

  it("still returns 429 after the limit, with the retry header", () => {
    const key = `limit-${Math.random()}`;
    const limiter = createRateLimiter({ windowMs: 10 * 60_000, maxRequests: 2, keyGenerator: () => key });
    assert.equal(once(limiter, fakeReq("/x")).next, true);
    assert.equal(once(limiter, fakeReq("/x")).next, true);
    const third = once(limiter, fakeReq("/x"));
    assert.equal(third.next, false);
    assert.equal(third.out.statusCode, 429);
    assert.equal(third.out.headers["X-RateLimit-Remaining"], "0");
  });
});
