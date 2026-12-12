import { test } from "node:test";
import assert from "node:assert/strict";
import { provenanceProblem } from "../market-blueprint";

test("provenance guards: missing, lookup, credit, quote, legacy_unknown, passing", () => {
  assert.match(provenanceProblem(null)!, /missing/);
  assert.match(provenanceProblem({ sourceType: "lookup", quote: "copied" })!, /pointer/);
  assert.match(provenanceProblem({ sourceType: "official", photo: true })!, /photo/);
  assert.match(provenanceProblem({ sourceType: "official", text: "hours", quote: "not on page", fetchedText: "page" })!, /not on site/);
  assert.match(provenanceProblem({ sourceType: "official", status: "legacy_unknown", newBuilderRow: true })!, /legacy_unknown/);
  assert.equal(provenanceProblem({ sourceType: "official", text: "hours", quote: "Open 9-5", fetchedText: "Open 9-5 daily" }), null);
});
