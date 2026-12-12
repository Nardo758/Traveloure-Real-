/**
 * Dec 7 ruling: a board add attaches to the plan's event only when the plan has exactly one.
 * Zero events is the implicit event; two or more is unchanged. One row with no id is no link.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { singlePlanEventId } from "../plan-events";

test("single-event auto-attach: 0 events attaches nothing", () => {
  assert.equal(singlePlanEventId([]), null);
  assert.equal(singlePlanEventId(null), null);
});

test("single-event auto-attach: 1 event attaches its id", () => {
  assert.equal(singlePlanEventId([{ id: "event-1" }]), "event-1");
});

test("single-event auto-attach: 2 events attaches nothing", () => {
  assert.equal(singlePlanEventId([{ id: "event-1" }, { id: "event-2" }]), null);
});

test("single-event auto-attach: one id-less event attaches nothing", () => {
  assert.equal(singlePlanEventId([{}]), null);
});

test("the board add picker sends the one event with its item", () => {
  const root = path.resolve(import.meta.dirname, "../../../..");
  const picker = fs.readFileSync(path.join(root, "client/src/components/r3/AddItemPicker.tsx"), "utf8");
  assert.match(picker, /\.\.\.\(userExperienceId \? \{ userExperienceId \} : \{\}\)/);
});
