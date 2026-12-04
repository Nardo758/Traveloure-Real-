/**
 * R974: a traveler signs in and stays on the page they were on (returnTo), never the old console.
 * A role with no returnTo lands on `/`; admins keep their console.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getRoleHomePath } from "../role-utils";

test("traveler role home is /", () => {
  assert.equal(getRoleHomePath("user"), "/");
  assert.equal(getRoleHomePath("traveler"), "/");
  assert.equal(getRoleHomePath("admin"), "/admin/dashboard");
  assert.equal(getRoleHomePath("local_expert"), "/expert/dashboard");
});

test("the Replit auth fallback and the sidebar Home both point at /", () => {
  const replit = readFileSync("server/replit_integrations/auth/replitAuth.ts", "utf8");
  assert.match(replit, /safeReturnPath\(takeStashedReturnTo\(req\), "\/"\)/);
  const sidebar = readFileSync("client/src/components/dashboard-sidebar.tsx", "utf8");
  assert.match(sidebar, /title: "Home", href: "\/"/);
});
