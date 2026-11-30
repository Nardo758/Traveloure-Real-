/**
 * Offered fixture: `407697P2-details.json`, the real product-details response for 407697P2.
 * Provenance: "Produced by GET /products/407697P2 against the Viator sandbox
 * (api.sandbox.viator.com/partner), for a Kyoto product linked in
 * docs/findings/SIX_SIGMA_PROVIDER_PASS.md." Identifiers were removed; nothing else changed.
 *
 * The not-offered and absent fixtures are DERIVED, NOT RECORDED: each is the same response with
 * only the `travelerPickup` block changed or removed. They will be replaced by real recordings.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { withViatorTransport } from "../services/viator.service";

const fixture = (name: string) =>
  JSON.parse(readFileSync(path.join(process.cwd(), "server/__tests__/fixtures", name), "utf8"));

const product = (name: string) => withViatorTransport(fixture(name).response);

test("offered: real 407697P2 product details -> provided yes", () => {
  assert.deepEqual(product("407697P2-details.json").transport, { provided: "yes", pickupPoint: null, dropOffPoint: null });
});

test("offered: LOC- refs leave pickupPoint null, never an invented name/address", () => {
  const transport = product("407697P2-details.json").transport;
  assert.equal(transport.provided, "yes");
  assert.equal(transport.pickupPoint, null);
});

test("derived, not recorded: no locations and no custom pickup -> provided no", () => {
  assert.deepEqual(product("407697P2-details.not-offered.derived.json").transport, {
    provided: "no",
    pickupPoint: null,
    dropOffPoint: null,
  });
});

test("derived, not recorded: travelerPickup absent -> all-null", () => {
  assert.deepEqual(product("407697P2-details.absent.derived.json").transport, {
    provided: null,
    pickupPoint: null,
    dropOffPoint: null,
  });
});
