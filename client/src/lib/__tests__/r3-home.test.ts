/**
 * The plan is home (Leon, Dec 2 2026). `/` opens the live plan a traveler is on, else the soonest
 * upcoming one, else an undated live plan. U11 past plans are not home. `/my-trips` redirects there
 * unless `?surface=legacy`. Other roles and guests keep today's pages. No runtime flag is consulted.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { r3EmptyCityChoice, r3HomeDecision, r3HomePlanId, r3MyTripsGoesHome, r3PastPlansRoute, type R3HomePlan } from "../r3-home";

const plan = (over: Partial<R3HomePlan> = {}): R3HomePlan => ({
  id: "trip-1",
  destination: "Kyoto, Japan",
  startDate: "2026-12-08",
  endDate: "2026-12-10",
  datesConfirmedAt: "2026-11-01T00:00:00.000Z",
  timezone: "Asia/Tokyo",
  ...over,
});

/** 2026-12-02 12:00 in Tokyo (03:00Z). */
const NOW = new Date("2026-12-02T03:00:00.000Z");

test("home is the trip you are on, else the soonest upcoming, else an undated live plan", () => {
  const active = plan({ id: "active", startDate: "2026-12-01", endDate: "2026-12-04" });
  const sooner = plan({ id: "sooner", startDate: "2026-12-08", endDate: "2026-12-10" });
  const later = plan({ id: "later", startDate: "2027-04-01", endDate: "2027-04-05" });
  const undated = plan({ id: "undated", datesConfirmedAt: null, startDate: "2026-01-01", endDate: "2026-01-03" });
  assert.equal(r3HomePlanId([later, sooner, active], NOW), "active", "the trip in progress wins");
  assert.equal(r3HomePlanId([later, sooner], NOW), "sooner", "otherwise the soonest start");
  assert.equal(r3HomePlanId([undated, later], NOW), "later", "a real upcoming date wins over an unconfirmed window");
  assert.equal(r3HomePlanId([undated], NOW), "undated", "an undated plan is still live");
});

test("past plans are not home, including an account that only has past plans", () => {
  const past = plan({ id: "past", startDate: "2026-11-08", endDate: "2026-11-10" });
  assert.equal(r3HomePlanId([past], NOW), null);
  assert.equal(r3HomePlanId([], NOW), null);
  assert.equal(r3HomePlanId(null, NOW), null);
  const undated = plan({ id: "undated", datesConfirmedAt: null });
  assert.equal(r3HomePlanId([past, undated], NOW), "undated");
});

const traveler = {
  onHome: true,
  legacyOptOut: false,
  authLoading: false,
  signedIn: true,
  role: "user" as string | null,
  plans: [plan({ id: "kyoto" })] as R3HomePlan[] | undefined,
  plansLoading: false,
  plansError: false,
  now: NOW,
};

test("a signed-in traveler on / goes to the live plan, or the no-plan page when none is live", () => {
  assert.deepEqual(r3HomeDecision(traveler), { kind: "plan", tripId: "kyoto" });
  assert.deepEqual(r3HomeDecision({ ...traveler, plans: [] }), { kind: "no-plan" });
  assert.deepEqual(
    r3HomeDecision({ ...traveler, plans: [plan({ id: "past", startDate: "2026-11-08", endDate: "2026-11-10" })] }),
    { kind: "no-plan" },
  );
});

function reason(input: Parameters<typeof r3HomeDecision>[0]): string {
  const decision = r3HomeDecision(input);
  return decision.kind === "legacy" || decision.kind === "pending" ? decision.reason : decision.kind;
}

test("guests, other roles and the legacy opt-out keep today's home", () => {
  assert.equal(reason({ ...traveler, signedIn: false, role: null }), "guest");
  assert.equal(reason({ ...traveler, role: "travel_expert" }), "other-role");
  assert.equal(reason({ ...traveler, role: "service_provider" }), "other-role");
  assert.equal(reason({ ...traveler, role: "admin" }), "other-role");
  assert.equal(reason({ ...traveler, legacyOptOut: true }), "legacy-opt-out");
  assert.equal(reason({ ...traveler, onHome: false }), "off-home");
  assert.equal(reason({ ...traveler, plansError: true, plans: undefined }), "plans-error");
  assert.equal(reason({ ...traveler, plansLoading: true, plans: undefined }), "plans");
  assert.equal(reason({ ...traveler, authLoading: true }), "auth");
});

test("/my-trips redirects home for a traveler, and ?surface=legacy keeps the list", () => {
  assert.equal(r3MyTripsGoesHome({ role: "user", legacyOptOut: false, authLoading: false }), "home");
  assert.equal(r3MyTripsGoesHome({ role: "user", legacyOptOut: true, authLoading: false }), "list");
  assert.equal(r3MyTripsGoesHome({ role: "user", legacyOptOut: false, authLoading: true }), "pending");
  assert.equal(r3MyTripsGoesHome({ role: "travel_expert", legacyOptOut: false, authLoading: false }), "list");
  assert.equal(r3MyTripsGoesHome({ role: null, legacyOptOut: false, authLoading: false }), "list");
});

test("an open city mints a plan and a closed city does not", () => {
  assert.equal(r3EmptyCityChoice(true), "mint");
  assert.equal(r3EmptyCityChoice(false), "waitlist");
});

test("/plans/past is the R3 list; ?surface=legacy redirects", () => {
  assert.equal(r3PastPlansRoute(""), "page");
  assert.equal(r3PastPlansRoute("?surface=r3"), "page");
  assert.equal(r3PastPlansRoute("?surface=legacy"), "redirect");
  assert.equal(r3PastPlansRoute("?surface=other"), "redirect");
});
