/**
 * The V16–V18 shell's stamped strings (ledger `2026-12-02-r3-occasion-layouts-shell`): eyebrow,
 * header subline, estimate strip, tool-chip labels and the group who-badge.
 *
 * Every pattern is the brief's, verbatim. A missing fact OMITS its segment — there is no
 * placeholder and no zero standing in for "not stated". REVIEW 1 fixes are pinned here: invited
 * counts take the largest event (never a sum), the moment clause is fact-gated, the single date is
 * "Sat 12 Dec", and listed prices have their own sum + currency formatter.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  r3EstimateLine,
  r3FormatMoney,
  r3HasReservation,
  r3HeaderInvitedCount,
  r3HeaderSubline,
  r3InvitedCount,
  r3ListedPrices,
  r3OccasionEyebrow,
  r3PaidTotal,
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

test("the invited count is the LARGEST event — never a sum", () => {
  // 22 + 48 + 48 + 22 = 140; the same 48 guests attend both the ceremony and the dinner.
  const events = [{ guestCount: 22 }, { guestCount: 48 }, { guestCount: 48 }, { guestCount: 22 }];
  assert.equal(r3InvitedCount({ events }), 48);
  assert.equal(r3InvitedCount({ events: [] }), null);
  assert.equal(
    r3HeaderSubline("hosted_events", { events }),
    "48 invited",
    "the subline prints the max, never 140",
  );
});

test("a loaded roster total is the header's invited count (RULING 1 on #2175)", () => {
  assert.equal(r3HeaderInvitedCount({ events: [{ guestCount: 42 }], guests: { total: 3 } }), 3);
  assert.equal(r3HeaderInvitedCount({ events: [{ guestCount: 42 }], guests: { total: 0 } }), 42);
  assert.equal(r3HeaderInvitedCount({ events: [{ guestCount: 42 }] }), 42);
  assert.equal(
    r3HeaderSubline("hosted_events", {
      startDate: "2027-04-09",
      endDate: "2027-04-10",
      travelers: 3,
      events: [EVENT],
      guests: { total: 3, coming: 1 },
    }),
    "Fri 9 \u2013 Sat 10 Apr \u00b7 3 traveling \u00b7 3 invited \u00b7 venue: Nanzen-ji",
  );
  assert.equal(
    r3HeaderSubline("celebrations", {
      startDate: "2027-04-10",
      events: [{ guestCount: 60 }],
      guests: { total: 2, coming: 1 },
    }),
    "Sat 10 Apr \u00b7 one day \u00b7 2 invited \u00b7 1 coming",
  );
});

test("moment subline: date · people · the reservation clause only when the plan has an anchor", () => {
  assert.equal(
    r3HeaderSubline("moments", { startDate: "2027-04-10", travelers: 2, events: [EVENT] }),
    "Sat 10 Apr \u00b7 2 people \u00b7 built around your reservation",
  );
  assert.equal(
    r3HeaderSubline("moments", { startDate: "2027-04-10", travelers: 1, events: [{ id: "e", title: "Dinner" }] }),
    "Sat 10 Apr \u00b7 1 person \u00b7 built around your reservation",
  );
  // No event, time or venue ⇒ the clause is not claimed (RULING on #2174).
  assert.equal(
    r3HeaderSubline("moments", { startDate: "2027-04-10", travelers: 2 }),
    "Sat 10 Apr \u00b7 2 people",
  );
  assert.equal(r3HeaderSubline("moments", {}), null);
  assert.equal(r3HasReservation({ events: [] }), false);
  assert.equal(r3HasReservation({ events: [{ location: "Gion Karyo" }] }), true);
});

test("celebration subline: date · one day · invited · coming", () => {
  assert.equal(
    r3HeaderSubline("celebrations", { startDate: "2027-04-10", events: [{ guestCount: 60 }], guests: { coming: 51 } }),
    "Sat 10 Apr \u00b7 one day \u00b7 60 invited \u00b7 51 coming",
  );
  // "coming" is a fact only when the plan states it; otherwise it is omitted, never 0.
  assert.equal(
    r3HeaderSubline("celebrations", { startDate: "2027-04-10", events: [{ guestCount: 60 }] }),
    "Sat 10 Apr \u00b7 one day \u00b7 60 invited",
  );
});

test("group getaway subline: dates · coming · not replied", () => {
  assert.equal(
    r3HeaderSubline("group_travel", { startDate: "2027-04-09", endDate: "2027-04-12", travelers: 8, guests: { coming: 8, notReplied: 3 } }),
    "Fri 9 \u2013 Mon 12 Apr \u00b7 8 coming \u00b7 3 not replied",
  );
  assert.equal(r3HeaderSubline("group_travel", {}), null);
});

test("the estimate strip uses honest stops wording for hosted events and celebrations", () => {
  assert.equal(
    r3EstimateLine("hosted_events", { pricedStops: 4, totalStops: 6, paid: 2400, spent: null, budget: null }),
    "Estimate from listed prices and accepted quotes \u00b7 4 of 6 stops have a price \u00b7 $2,400 paid",
  );
  assert.equal(
    r3EstimateLine("moments", { pricedStops: 2, totalStops: 3, paid: 0, spent: null, budget: null }),
    "Estimate from listed prices \u00b7 2 of 3 stops have a price",
  );
  assert.equal(
    r3EstimateLine("celebrations", { pricedStops: 3, totalStops: 4, paid: 0, spent: 1200, budget: 3000 }),
    "Estimate from listed prices \u00b7 3 of 4 stops have a price \u00b7 $1,200 of $3,000",
  );
  assert.equal(
    r3EstimateLine("group_travel", { pricedStops: 5, totalStops: 9, paid: 0, spent: null, budget: null }),
    "Estimate from listed prices \u00b7 whole group \u00b7 5 of 9 stops priced",
  );
  assert.equal(
    r3EstimateLine("moments", { pricedStops: 0, totalStops: 0, paid: 0, spent: null, budget: null }),
    null,
  );
});

test("the listed-price total is summed and formatted in the plan's currency", () => {
  const rows = [
    { id: "a", cost: 800 },
    { id: "b", cost: 2400 },
    { id: "c", cost: 0 },
    { id: "d", booking: { totalAmount: "250.50" } },
  ];
  assert.deepEqual(r3ListedPrices(rows as any), { total: 3200, priced: 2 });
  assert.equal(r3ListedPrices([{ cost: 0 }, {}] as any), null, "no listed price ⇒ no figure");
  assert.equal(r3FormatMoney(3200, "USD"), "$3,200");
  assert.equal(r3FormatMoney(3200.5, "USD"), "$3,200.50");
  assert.equal(r3FormatMoney(3200, "EUR"), "\u20ac3,200");
  // A code Intl does not know falls back to the app's USD formatter, never a guessed symbol.
  assert.match(r3FormatMoney(3200, "NOT_A_CURRENCY"), /\$3,200|3,200/);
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
  // D1: a panel-backed key is openable without changing TOOL_STATE.
  const withPanel = r3ToolChips(["budget", "checklist"], facts, { panelKeys: ["budget"] });
  assert.equal(withPanel[0].live, true);
  assert.equal(withPanel[0].opensPanel, true);
  assert.equal(withPanel[0].label, "Budget");
  assert.equal(withPanel[1].live, false);
  assert.equal(withPanel[1].opensPanel, undefined);
  assert.equal(r3ToolChips(["budget"], facts).find((c) => c.key === "budget")?.live, false, "no panelKeys ⇒ PR A behavior");
  // PR C: the same exception for Checklist; the suffix comes from the fact, not the panel.
  const withChecklist = r3ToolChips(["checklist"], { ...facts, checklistDue: 3 }, { panelKeys: ["checklist"] });
  assert.equal(withChecklist[0].live, true);
  assert.equal(withChecklist[0].opensPanel, true);
  assert.equal(withChecklist[0].label, "Checklist \u00b7 3 due");
  assert.equal(r3ToolChips(["checklist"], {}, { panelKeys: ["checklist"] })[0].label, "Checklist");
  assert.equal(r3ToolChips(["checklist"], { ...facts, checklistDue: 3 }).find((c) => c.key === "checklist")?.live, false);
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

test("the paid total and spent-vs-budget read real rows only", () => {
  const rows = [
    { id: "a", cost: 100, origin: "traveler" },
    { id: "b", cost: 0 },
    { id: "c", booking: { totalAmount: "250.50" } },
    { id: "d" },
  ];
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
  assert.equal(r3SingleDate("2027-04-10"), "Sat 10 Apr");
  assert.equal(r3SingleDate("2027-12-12"), "Sun 12 Dec");
  assert.equal(r3SingleDate("not-a-date"), "");
});
