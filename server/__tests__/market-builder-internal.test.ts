import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import type { Server } from "node:http";

async function serve(): Promise<{ server: Server; base: string }> {
  process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "sk_test_local_bento_placeholder";
  const router = (await import("../routes/internal.routes")).default;
  const app = express();
  app.use(express.json());
  app.use(router);
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address() as any;
  return { server, base: `http://127.0.0.1:${addr.port}` };
}

test("F6/X7 internal endpoint: 503 unset, 401 wrong, 200 right and heartbeat", async () => {
  const prior = process.env.INTERNAL_JOB_SECRET;
  const { server, base } = await serve();
  try {
    delete process.env.INTERNAL_JOB_SECRET;
    assert.equal((await fetch(`${base}/internal/jobs/market-builder`, { method: "POST" })).status, 503);
    process.env.INTERNAL_JOB_SECRET = "test-internal-secret";
    assert.equal((await fetch(`${base}/internal/jobs/market-builder`, { method: "POST", headers: { "x-internal-secret": "wrong" } })).status, 401);
    const ok = await fetch(`${base}/internal/jobs/market-builder`, { method: "POST", headers: { "x-internal-secret": "test-internal-secret" } });
    assert.equal(ok.status, 200);
    const body: any = await ok.json();
    assert.equal(body.ok, true);
  } finally {
    server.close();
    if (prior === undefined) delete process.env.INTERNAL_JOB_SECRET;
    else process.env.INTERNAL_JOB_SECRET = prior;
  }
});
