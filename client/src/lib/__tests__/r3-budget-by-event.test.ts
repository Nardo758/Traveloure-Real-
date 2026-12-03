/**
 * "Budget, by event" is derived from the plancard's events and each event's linked rows
 * (ledger `2026-12-03-r3-occasion-layouts-pr-b`). D4: a budgeted event with no priced row prints
 * `of {budget}` alone, never `$0 of {budget}`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { r3BudgetByEvent } from "../r3-budget-by-event";

const events = [
  { id: "e1", title: "Ceremony", budget: "4000.00" },
  { id: "e2", title: "Dinner", budget: null },
  { id: "e3", title: "Brunch", budget: "1000" },
];
const items = [
  { id: "a", userExperienceId: "e1", cost: 800 },
  { id: "b", userExperienceId: "e1", cost: 2400 },
  { id: "c", userExperienceId: "e2", cost: 300 },
  { id: "u", cost: 500 },
];

test("rows: stated budget + linked priced rows, of-form, not set, trailing Unassigned", () => {
  const model = r3BudgetByEvent(events, items, "USD");
  assert.deepEqual(
    model.rows.map((r) => r.id),
    ["e1", "e2", "e3", "r3-unassigned"],
    "server order, then the stamped Unassigned row",
  );
  assert.equal(model.rows[0].text, "$3,200 of $4,000");
  assert.equal(model.rows[0].state, "set");
  assert.equal(model.rows[1].text, "not set");
  assert.equal(model.rows[1].state, "not_set");
  assert.equal(model.rows[2].text, "of $1,000", "D4: no priced row, never $0 of $1,000");
  assert.equal(model.rows[3].title, "Unassigned");
  assert.equal(model.rows[3].text, "$500 \u00b7 not set");
  assert.equal(model.rows[3].state, "not_set");
  assert.equal(model.total?.text, "$3,700 of $5,000");
});

test("total: budgeted events plus the unassigned sum; unbudgeted events stay out", () => {
  const model = r3BudgetByEvent(events, items, "USD");
  assert.equal(model.total?.estimate, 3700, "the strip's $3,500-equivalent includes Unassigned");
  assert.equal(model.total?.budget, 5000);
  // No budgeted event at all ⇒ no Plan total row.
  assert.equal(r3BudgetByEvent(events.map((e) => ({ ...e, budget: null })), items).total, null);
});

test("an unassigned row is only drawn when the plan has events", () => {
  assert.deepEqual(r3BudgetByEvent([], [{ id: "u", cost: 500 }], "USD").rows, []);
});

test("statedEventBudget rejects every NOT-STATED spelling", () => {
  const model = r3BudgetByEvent(
    [
      { id: "a", budget: null },
      { id: "b", budget: "" },
      { id: "c", budget: "abc" },
    ],
    [],
    "USD",
  );
  assert.deepEqual(model.rows.map((r) => r.state), ["not_set", "not_set", "not_set"]);
  assert.deepEqual(model.rows.map((r) => r.text), ["not set", "not set", "not set"]);
  assert.equal(model.total, null);
});

test("an estimate with no budgeted events never prints a total", () => {
  const model = r3BudgetByEvent([{ id: "e", title: "Event", budget: null }], [{ id: "i", userExperienceId: "e", cost: 100 }], "USD");
  assert.equal(model.rows[0].text, "not set");
  assert.equal(model.total, null);
});

test("money uses r3FormatMoney and the plan's currency", () => {
  const model = r3BudgetByEvent([{ id: "e", title: "Event", budget: "4000" }], [{ id: "i", userExperienceId: "e", cost: 3200 }], "EUR");
  assert.equal(model.rows[0].text, "\u20ac3,200 of \u20ac4,000");
  assert.equal(model.total?.text, "\u20ac3,200 of \u20ac4,000");
});

test("no events ⇒ no rows and no total (the caller draws no panel)", () => {
  assert.deepEqual(r3BudgetByEvent([], items, "USD"), { rows: [], total: null });
});
