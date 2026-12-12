/**
 * R974: a traveler signs in and stays on the page they were on (returnTo), never the old console.
 * A role with no returnTo lands on `travelerHome()`; admins keep their console.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getRoleHomePath } from "../role-utils";
import { isTravelerEntryPath, travelerHome } from "../traveler-home";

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

test("travelerHome is the most recently updated plan board, else /?start=1", () => {
  const plans = [
    { id: "older", updatedAt: "2026-12-01T00:00:00Z", finalizedAt: null },
    { id: "newer", updatedAt: "2026-12-08T00:00:00Z", finalizedAt: null },
    { id: "done", updatedAt: "2026-12-09T00:00:00Z", finalizedAt: "2026-12-08T00:00:00Z" },
  ];
  assert.equal(travelerHome(plans), "/plans/done?surface=r3", "the last updated plan still has a board");
  assert.equal(travelerHome(plans, "older"), "/plans/older?surface=r3", "an explicit binding wins");
  assert.equal(travelerHome(plans, null, "newer"), "/plans/newer?surface=r3", "last-opened wins over updated time");
  assert.equal(travelerHome(plans, "done", "newer"), "/plans/done?surface=r3", "binding wins over last-opened");
  assert.equal(travelerHome(plans, null, "gone"), "/plans/done?surface=r3", "a stale last-opened id is ignored");
  assert.equal(travelerHome([], null, "newer"), "/?start=1");
  assert.equal(travelerHome(null), "/?start=1");
});

test("only /, /login and /signup are traveler entry paths", () => {
  assert.equal(isTravelerEntryPath("/"), true);
  assert.equal(isTravelerEntryPath("/?start=1"), true);
  assert.equal(isTravelerEntryPath("/login"), true);
  assert.equal(isTravelerEntryPath("/signup"), true);
  assert.equal(isTravelerEntryPath("/bookings"), false);
  assert.equal(isTravelerEntryPath("/discover/location/Kyoto"), false);
});
