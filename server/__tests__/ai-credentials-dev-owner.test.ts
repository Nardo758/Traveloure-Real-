/**
 * The dev owner script must refuse every deployed/production environment before it touches the DB
 * or writes a credential file.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const SCRIPT = "scripts/dev/create-local-owner.ts";

function runWith(extra: NodeJS.ProcessEnv) {
  return spawnSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", SCRIPT], {
    cwd: process.cwd(),
    env: { ...process.env, ...extra },
    encoding: "utf8",
  });
}

test("dev:create-owner refuses NODE_ENV=production", () => {
  const result = runWith({ NODE_ENV: "production" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /refuse: NODE_ENV=production/);
});

test("dev:create-owner refuses ENVIRONMENT=PROD", () => {
  const result = runWith({ NODE_ENV: "development", ENVIRONMENT: "PROD" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /refuse: ENVIRONMENT=PROD/);
});

test("dev:create-owner refuses REPLIT_DEPLOYMENT", () => {
  const result = runWith({ NODE_ENV: "development", REPLIT_DEPLOYMENT: "1" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /refuse: REPLIT_DEPLOYMENT/);
});
