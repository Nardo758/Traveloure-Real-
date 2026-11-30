/**
 * The offered fixture is the real product-details response for 407697P2 (fetched from the sandbox).
 * The not-offered and absent fixtures are derived from that same response with only the pickup block
 * changed, pending Replit's real files. Product search returns 500 and never carries pickup.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { withViatorTransport } from "../services/viator.service";

const fixture = (name: string) =>
  JSON.parse(readFileSync(path.join(process.cwd(), "server/__tests__/fixtures", name), "utf8"));

test("real 407697P2 product details: pickup offered, LOC ref not resolved", () => {
  const product = withViatorTransport(fixture("viator-407697P2.json"));
  assert.deepEqual(product.transport, { provided: "yes", pickupPoint: null, dropOffPoint: null });
});

test("derived from 407697P2: no pickup locations and no custom pickup -> provided no", () => {
  const product = withViatorTransport(fixture("viator-407697P2-derived-not-offered.json"));
  assert.deepEqual(product.transport, { provided: "no", pickupPoint: null, dropOffPoint: null });
});

test("derived from 407697P2: travelerPickup absent -> all-null", () => {
  const product = withViatorTransport(fixture("viator-407697P2-derived-absent.json"));
  assert.deepEqual(product.transport, { provided: null, pickupPoint: null, dropOffPoint: null });
});
