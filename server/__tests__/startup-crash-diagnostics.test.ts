/**
 * Startup diagnostics — the deploy log, not the source, is the contract here.
 *
 * Boots the BUILT server (`dist/index.cjs`) as a real child process in a deployment shape that
 * validate-env refuses (REPLIT_DEPLOYMENT set, ENVIRONMENT missing). Asserts:
 *   · exit code 1,
 *   · stderr contains the concise [boot-fatal] block AND the exact refusal message,
 *   · no stderr line is longer than 2,000 chars — the old minified bundle printed the whole
 *     server as one ~200KB line, so Node truncated the trace into uselessness.
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const BUNDLE = path.join(ROOT, "dist", "index.cjs");

let built = false;
before(() => {
  built = existsSync(BUNDLE);
});

test("[startup] a refused boot prints a concise [boot-fatal] block, not a 200KB line", (t) => {
  if (!built) return t.skip("dist/index.cjs not built (npm run build first)");
  const env = {
    PATH: process.env.PATH ?? "",
    NODE_ENV: "production",
    REPLIT_DEPLOYMENT: "1",
    // ENVIRONMENT intentionally unset: deploymentEnvProblems() refuses exactly this shape.
    STRIPE_SECRET_KEY: "",
  };
  const run = spawnSync(process.execPath, ["--enable-source-maps", BUNDLE], {
    cwd: ROOT,
    env,
    encoding: "utf8",
    timeout: 120_000,
  });

  assert.equal(run.status, 1, `expected refusal exit 1, got ${run.status}: ${run.stderr}`);
  const stderr = run.stderr ?? "";
  assert.match(stderr, /\[boot-fatal\] startup failed/, "the concise boot block is printed");
  assert.match(stderr, /\[validate-env\] Refusing to start this deployment/, "the exact refusal is printed");
  assert.match(stderr, /ENVIRONMENT is not set/, "the reason names the missing secret");

  const longest = stderr.split("\n").reduce((max, line) => Math.max(max, line.length), 0);
  assert.ok(longest <= 2000, `stderr has an oversized line (${longest} chars) — the bundle is minified again`);

  const lines = stderr.split("\n").filter((l) => l.trim());
  const blockStart = lines.findIndex((l) => l.includes("[boot-fatal] startup failed"));
  assert.ok(blockStart >= 0);
  const block = lines.slice(blockStart, blockStart + 14).join("\n");
  assert.match(block, /Error:/, "the error name and message are in the block");
  assert.ok(
    lines.slice(blockStart, blockStart + 14).filter((l) => /^\s+at /.test(l)).length <= 12,
    "at most 12 stack frames",
  );
});
