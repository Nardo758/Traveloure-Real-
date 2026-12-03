/**
 * The V16–V18 shell's stamped strings (ledger `2026-12-02-r3-occasion-layouts-shell`): eyebrow,
 * header subline, estimate strip, tool-chip labels and the group who-badge.
 *
 * Every pattern is the brief's, verbatim. A missing fact OMITS its segment — there is no
 * placeholder and no zero standing in for "not stated".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  r3EstimateLine,
  r3HeaderSubline,
  r3OccasionEyebrow,
  r3PaidTotal,
  r3PricedCount,
  r3RoleLine,
  r3SingleDate,
  r3SpentAndBudget,
  r3ToolChipLabel,
  r3ToolChips,
  r3WhoBadge,
} from "../r3-occasion-chrome";

const EVENT = {
  id: "e1",
  title: "Ceremony",
  eventDate: "2027-04-10",
  startTime: "15:00",
  location: "Nanzen-ji",
  guestCount: 42,
};

test("the eyebrow renders uppercased, verbatim", () => {
  assert.equal(r3OccasionEyebrow("Your plan \u00b7 Hosted event"), "YOUR PLAN \u00b7 HOSTED EVENT");
  assert.equal(r3OccasionEyebrow("Your plan \u00b7 One evening"), "YOUR PLAN \u00b7 ONE EVENING");
  assert.equal(r3OccasionEyebrow("Your plan \u00b7 Celebration"), "YOUR PLAN \u00b7 CELEBRATION");
  assert.equal(r3OccasionEyebrow("Your plan \u00b7 Group getaway"), "YOUR PLAN \u00b7 GROUP GETAWAY");
});

test("hosted event subline: dates · traveling · invited · venue", () => {
  assert.equal(
    r3HeaderSubline("hosted_events", {
      startDate: "2027-04-09",
      endDate: "2027-04-10",
      travelers: 3,
      events: [EVENT],
    }),
    "Fri 9 \u2013 Sat 10 Apr \u00b7 3 traveling \u00b7 42 invited \u00b7 venue: Nanzen-ji",
  );
  // Each missing segment is omitted; the rest stays.
  assert.equal(
    r3HeaderSubline("hosted_events", { startDate: "2027-04-10", travelers: 2 }),
    "Sat 10 \u00b7 2 traveling",
  );
  assert.equal(r3HeaderSubline("hosted_events", {}), null);
});

test("moment subline: date · people · built around your reservation", () => {
  assert.equal(
    r3HeaderSubline("moments", { startDate: "2027-04-10", travelers: 2 }),
    "Sat, Apr 10 \u00b7 2 people \u00b7 built around your reservation",
  );
  assert.equal(
    r3HeaderSubline("moments", { startDate: "2027-04-10", travelers: 1 }),
    "Sat, Apr 10 \u00b7 1 person \u00b7 built around your reservation",
  );
  assert.equal(r3HeaderSubline("moments", {}), "built around your reservation");
});

test("celebration subline: date · one day · invited · coming", () => {
  assert.equal(
    r3HeaderSubline("celebrations", { startDate: "2027-04-10", events: [{ guestCount: 60 }], guests: { coming: 51 } }),
    "Sat, Apr 10 \u00b7 one day \u00b7 60 invited \u00b7 51 coming",
  );
  // "coming" is a fact only when the plan states it; otherwise it is omitted, never 0.
  assert.equal(
    r3HeaderSubline("celebrations", { startDate: "2027-04-10", events: [{ guestCount: 60 }] }),
    "Sat, Apr 10 \u00b7 one day \u00b7 60 invited",
  );
});

test("group getaway subline: dates · coming · not replied", () => {
  assert.equal(
    r3HeaderSubline("group_travel", { startDate: "2027-04-09", endDate: "2027-04-12", travelers: 8, guests: { coming: 8, notReplied: 3 } }),
    "Fri 9 \u2013 Mon 12 Apr \u00b7 8 coming \u00b7 3 not replied",
  );
  assert.equal(r3HeaderSubline("group_travel", {}), null);
});

test("the estimate strip is the stamped pattern, and 0 of 0 draws nothing", () => {
  assert.equal(
    r3EstimateLine("hosted_events", { pricedStops: 4, totalStops: 6, pricedVendors: 4, totalVendors: 6, paid: 2400, spent: null, budget: null }),
    "Estimate from listed prices and accepted quotes \u00b7 4 of 6 vendors priced \u00b7 $2,400 paid",
  );
  assert.equal(
    r3EstimateLine("moments", { pricedStops: 2, totalStops: 3, pricedVendors: 0, totalVendors: 0, paid: 0, spent: null, budget: null }),
    "Estimate from listed prices \u00b7 2 of 3 stops have a price",
  );
  assert.equal(
    r3EstimateLine("celebrations", { pricedStops: 3, totalStops: 4, pricedVendors: 3, totalVendors: 4, paid: 0, spent: 1200, budget: 3000 }),
    "Estimate from listed prices \u00b7 3 of 4 vendors priced \u00b7 $1,200 of $3,000",
  );
  assert.equal(
    r3EstimateLine("group_travel", { pricedStops: 5, totalStops: 9, pricedVendors: 0, totalVendors: 0, paid: 0, spent: null, budget: null }),
    "Estimate from listed prices \u00b7 whole group \u00b7 5 of 9 stops priced",
  );
  assert.equal(
    r3EstimateLine("moments", { pricedStops: 0, totalStops: 0, pricedVendors: 0, totalVendors: 0, paid: 0, spent: null, budget: null }),
    null,
  );
});

test("tool chips: board order, stamped suffixes, and coming-soon keys still appear", () => {
  const facts = {
    events: [EVENT],
    guests: { replied: 30, total: 42, coming: 35 },
    vendors: { signed: 2, gaps: 1 },
    checklistDue: 3,
    timingClear: true,
    lodgingRoomsShort: 2,
  };
  assert.equal(r3ToolChipLabel("the_venue", facts), "The venue \u00b7 Nanzen-ji");
  assert.equal(r3ToolChipLabel("the_reservation", facts), "The reservation \u00b7 15:00");
  assert.equal(r3ToolChipLabel("guest_invites", facts), "Guest invites \u00b7 30 of 42 replied");
  assert.equal(r3ToolChipLabel("vendor_contracts", facts), "Vendor contracts \u00b7 2 signed");
  assert.equal(r3ToolChipLabel("checklist", facts), "Checklist \u00b7 3 due");
  assert.equal(r3ToolChipLabel("timing_check", facts), "Timing check \u00b7 all clear");
  assert.equal(r3ToolChipLabel("guests", facts), "Guests \u00b7 35 of 42");
  assert.equal(r3ToolChipLabel("vendors", facts), "Vendors \u00b7 1 gap");
  assert.equal(r3ToolChipLabel("shared_lodging", facts), "Shared lodging \u00b7 2 rooms short");
  assert.equal(r3ToolChipLabel("whos_coming", facts), "Who's coming \u00b7 35 of 42");

  // No data ⇒ just the label, never a fabricated suffix.
  assert.equal(r3ToolChipLabel("the_venue", {}), "The venue");
  assert.equal(r3ToolChipLabel("budget", {}), "Budget");
  assert.equal(r3ToolChipLabel("checklist", {}), "Checklist");
  assert.equal(r3ToolChipLabel("timing_check", {}), "Timing check");

  const chips = r3ToolChips(
    ["the_venue", "run_of_show", "guest_invites", "vendor_contracts", "budget", "checklist"],
    facts,
  );
  assert.deepEqual(chips.map((c) => c.key), ["the_venue", "run_of_show", "guest_invites", "vendor_contracts", "budget", "checklist"]);
  assert.equal(chips.find((c) => c.key === "budget")?.live, false, "Budget is coming-soon but still drawn");
  assert.equal(chips.find((c) => c.key === "checklist")?.live, false, "Checklist is coming-soon but still drawn");
  assert.equal(chips.find((c) => c.key === "the_venue")?.live, true);
  // Getting there is flag-gated in the manifest, but its existing sheet accepts a manual time — so
  // the R3 bar may open it even while the flight lookup is off.
  assert.equal(r3ToolChips(["getting_there"], {}).find((c) => c.key === "getting_there")?.live, true);
  // V17's bar never contains Getting home.
  assert.deepEqual(r3ToolChips(["the_reservation", "timing_check", "budget", "checklist"], {}).map((c) => c.key), [
    "the_reservation",
    "timing_check",
    "budget",
    "checklist",
  ]);
});

test("priced/paid counts and spent-vs-budget read real rows only", () => {
  const rows = [
    { id: "a", cost: 100, origin: "traveler" },
    { id: "b", cost: 0 },
    { id: "c", booking: { totalAmount: "250.50" } },
    { id: "d" },
  ];
  assert.deepEqual(r3PricedCount(rows as any), { priced: 2, total: 4 });
  assert.equal(r3PaidTotal(rows as any), 250.5);
  assert.deepEqual(r3SpentAndBudget({ budget: { planned: 3000, spentBreakdown: [{ amount: 1200 }, { amount: 300.5 }] } }), {
    spent: 1500.5,
    budget: 3000,
  });
  assert.deepEqual(r3SpentAndBudget({ budget: { planned: null } }), { spent: null, budget: null });
});

test("who badges: everyone, or {n} of {n}", () => {
  assert.equal(r3WhoBadge({}, 8), "everyone");
  assert.equal(r3WhoBadge({ everyone: true }, 8), "everyone");
  assert.equal(r3WhoBadge({ participantCount: 8 }, 8), "everyone");
  assert.equal(r3WhoBadge({ participantCount: 3 }, 8), "3 of 8");
});

test("role lines and single dates use the board's grammar", () => {
  assert.equal(r3RoleLine("Caterer", "not hired"), "Caterer: not hired");
  assert.equal(r3RoleLine("Officiant", "hired"), "Officiant: hired");
  assert.equal(r3RoleLine("Photographer", "quote received"), "Photographer: quote received");
  assert.equal(r3SingleDate("2027-04-10"), "Sat, Apr 10");
  assert.equal(r3SingleDate("not-a-date"), "");
});
