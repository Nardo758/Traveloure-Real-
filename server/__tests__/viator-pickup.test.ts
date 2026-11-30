/** Viator v2 travelerPickup → content-logistics envelope, against recorded product responses. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { toViatorLiveItem } from "../services/viator-live.service";

const fixture = (name: string) =>
  JSON.parse(readFileSync(path.join(process.cwd(), "server/__tests__/fixtures", name), "utf8"));

test("pickup offered maps provided=yes and the first named location", () => {
  const item = toViatorLiveItem(fixture("viator-pickup-offered.json"), "browse")!;
  assert.deepEqual(item.transport, { provided: "yes", pickupPoint: "Kyoto Station", dropOffPoint: null });
});

test("pickup explicitly not offered maps provided=no with no point", () => {
  const item = toViatorLiveItem(fixture("viator-pickup-not-offered.json"), "browse")!;
  assert.deepEqual(item.transport, { provided: "no", pickupPoint: null, dropOffPoint: null });
});

test("absent travelerPickup maps the honest all-null state", () => {
  const item = toViatorLiveItem(fixture("viator-pickup-absent.json"), "browse")!;
  assert.deepEqual(item.transport, { provided: null, pickupPoint: null, dropOffPoint: null });
});
