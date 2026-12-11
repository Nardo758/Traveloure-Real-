/**
 * Dec 10 2026 (a ready-made comes complete): the pure readers behind the ready-made page and the bought plan.
 * Run: npx tsx --test shared/__tests__/ready-made-extras.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { heroCreditLine, readDayOutline, readGoodToKnow, readHeroCredit, readReadyMadeTransport, stopLengthLabel } from "../ready-made-extras";
import { insertReadyMadeTripSchema, transportFieldChecks, transportPickupTypeEnum, transportStateEnum } from "../schema";
import { z } from "zod";

describe("migration 482 value sets are enforced in code", () => {
  const checks = z.object(transportFieldChecks);
  it("R1 the two lists are the approved ones", () => {
    assert.deepEqual([...transportStateEnum], ["included", "not_included", "not_stated"]);
    assert.deepEqual([...transportPickupTypeEnum], ["hotel", "station", "meeting_point", "shuttle"]);
  });
  it("R2 a value outside a list is refused, null and absent are admitted", () => {
    assert.equal(checks.safeParse({ transportState: "sometimes" }).success, false);
    assert.equal(checks.safeParse({ transportPickupType: "airport" }).success, false);
    assert.equal(checks.safeParse({ transportState: null, transportPickupType: null }).success, true);
    assert.equal(checks.safeParse({}).success, true);
    assert.equal(checks.safeParse({ transportState: "included", transportPickupType: "station" }).success, true);
  });
  it("R3 the ready-made insert schema carries the checks and the Good to know shape", () => {
    const shape = (insertReadyMadeTripSchema as any).shape;
    assert.equal(shape.transportState.safeParse("free").success, false);
    assert.equal(shape.goodToKnow.safeParse(["Bring cash."]).success, true);
    assert.equal(shape.goodToKnow.safeParse("Bring cash.").success, false);
    assert.equal(shape.goodToKnow.safeParse([""]).success, false);
  });
});

describe("the readers answer null for what nobody stored", () => {
  it("R4 transport: no state or an unknown state is null", () => {
    assert.equal(readReadyMadeTransport(null), null);
    assert.equal(readReadyMadeTransport({ transportState: null, transportNote: "Van" }), null);
    assert.equal(readReadyMadeTransport({ transportState: "maybe" }), null);
    assert.deepEqual(readReadyMadeTransport({ transportState: "included", transportPickupType: "airport", transportNote: " Van all day ", transportPickupPlace: "" }), {
      state: "included",
      pickupType: null,
      note: "Van all day",
      pickupPlace: null,
    });
  });
  it("R5 Good to know: an empty or non-array value is null, blanks are dropped", () => {
    assert.equal(readGoodToKnow(null), null);
    assert.equal(readGoodToKnow("text"), null);
    assert.equal(readGoodToKnow(["", "  "]), null);
    assert.deepEqual(readGoodToKnow([" Bring cash. ", 4, ""]), ["Bring cash."]);
  });
  it("R6 hero credit: no author and no source is null; the line leaves out missing parts", () => {
    assert.equal(readHeroCredit({ heroImageLicence: "CC BY 4.0" }), null);
    const credit = readHeroCredit({ heroImageAuthor: "A. Sato", heroImageLicence: "CC BY 4.0", heroImageSource: "Wikimedia Commons" });
    assert.equal(heroCreditLine(credit), "Photo: A. Sato, CC BY 4.0, via Wikimedia Commons");
    assert.equal(heroCreditLine(readHeroCredit({ heroImageAuthor: "A. Sato" })), "Photo: A. Sato");
    assert.equal(heroCreditLine(null), null);
  });
  it("R7 day outline: one row per titled day, in day order, untitled days left out", () => {
    assert.deepEqual(readDayOutline([{ dayNumber: 2, title: "Tenryu-ji & more" }, { dayNumber: 1, title: " Kiyomizu-dera " }, { dayNumber: 3, title: null }, { dayNumber: 0, title: "x" }]), [
      { dayNumber: 1, title: "Kiyomizu-dera" },
      { dayNumber: 2, title: "Tenryu-ji & more" },
    ]);
    assert.deepEqual(readDayOutline(null), []);
  });
  it("R8 stop length: minutes, hours, both; nothing for zero or missing", () => {
    assert.equal(stopLengthLabel(45), "45 min");
    assert.equal(stopLengthLabel(60), "1 hr");
    assert.equal(stopLengthLabel(90), "1 hr 30 min");
    assert.equal(stopLengthLabel(0), null);
    assert.equal(stopLengthLabel(null), null);
  });
});
