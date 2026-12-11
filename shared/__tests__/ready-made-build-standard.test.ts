/**
 * The ready-made build standard (board-ready-made-builder round 2): the 13 items, the quality score out of 100, the
 * minimum from admin config, the round 1 blocks, pets welcome and the buyer preview. Pure and source-pin proofs; no
 * database and no network.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  afterClosingDays,
  evaluateBuildStandard,
  parseMinQualityScore,
  priceSense,
  scoreShortfallLine,
  READY_MADE_MIN_QUALITY_SCORE_DEFAULT,
  STANDARD_MUST_KEYS,
  STANDARD_SCORED_KEYS,
  type BuildStandardInput,
  type BuildStandardStop,
} from "../ready-made-build-standard";
import { readyMadeListingInputFields } from "../ready-made-listing-inputs";
import { petsWelcomeRow, readPetsWelcome } from "../ready-made-extras";
import { z } from "zod";

const WEEK = (close: string) => ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((d) => `${d}: 9:00 AM – ${close}`);

function stop(over: Partial<BuildStandardStop> & { id: string }): BuildStandardStop {
  return { title: over.id, dayNumber: 1, itemType: "activity", latitude: "35.0", longitude: "135.7", startTime: null, endTime: null, durationMinutes: 60, description: "Something to do.", ...over };
}
/** A two-day build that meets every item. */
function full(): BuildStandardInput {
  return {
    listing: {
      durationDays: 2, market: "Kyoto", priceCents: 12000, bestSeason: "Autumn",
      goodToKnow: ["One.", "Two.", "Three."], transportState: "included",
      heroImageUrl: "https://upload.wikimedia.org/a.jpg", heroImageAuthor: "A. Sato", heroImageLicence: "CC BY-SA 4.0", heroImageSource: "Wikimedia Commons",
    },
    stops: [
      stop({ id: "a", startTime: "09:00", endTime: "10:30", durationMinutes: 90 }),
      stop({ id: "lunch", itemType: "meal_on_own", latitude: null, longitude: null, startTime: "12:00", endTime: "13:00", description: null }),
      stop({ id: "b", startTime: "14:00", endTime: "15:00" }),
      stop({ id: "stay", itemType: "hotel", title: "Hotel in Gion", durationMinutes: null }),
      stop({ id: "c", dayNumber: 2, startTime: "10:00", endTime: "11:00" }),
    ],
    legs: [],
    minimumScore: 70,
  };
}
const item = (r: ReturnType<typeof evaluateBuildStandard>, key: string) => r.items.find((i) => i.key === key)!;

describe("build standard: the 13 items", () => {
  it("has 3 items that must be met and 10 that are scored", () => {
    const r = evaluateBuildStandard(full());
    assert.equal(STANDARD_MUST_KEYS.length, 3);
    assert.equal(STANDARD_SCORED_KEYS.length, 10);
    assert.equal(r.items.length, 13);
    assert.equal(r.itemCount, 13);
    assert.deepEqual(r.items.map((i) => i.key), [...STANDARD_MUST_KEYS, ...STANDARD_SCORED_KEYS]);
    assert.deepEqual(r.items.filter((i) => !i.scored).map((i) => i.points), [0, 0, 0]);
  });

  it("a build that meets everything scores 100 and blocks nothing", () => {
    const r = evaluateBuildStandard(full());
    assert.deepEqual(r.items.map((i) => i.status), Array(13).fill("met"));
    assert.equal(r.score, 100);
    assert.equal(r.metCount, 13);
    assert.deepEqual(r.blocks, []);
    assert.equal(r.scoreMet, true);
    assert.equal(scoreShortfallLine(r), null);
  });

  it("stop location: a stop off the map is missing and blocks; a meal on your own is never asked", () => {
    const input = full();
    input.stops = [...input.stops, stop({ id: "tea", title: "Tea house in Gion", latitude: null, longitude: null, startTime: "16:00", endTime: "17:00" })];
    const r = evaluateBuildStandard(input);
    assert.equal(item(r, "stop_location").status, "missing");
    assert.deepEqual(r.blocks.map((b) => [b.requirement, b.message, b.itemId]), [["stop_location", "Tea house in Gion is not on the map.", "tea"]]);
    assert.equal(r.blocks.some((b) => b.itemId === "lunch"), false);
  });

  it("licensed cover: no cover, or a cover without its credit, is missing and blocks", () => {
    for (const patch of [{ heroImageUrl: null }, { heroImageAuthor: " " }, { heroImageLicence: null }, { heroImageSource: "" }]) {
      const input = full();
      Object.assign(input.listing, patch);
      const r = evaluateBuildStandard(input);
      assert.equal(item(r, "licensed_cover").status, "missing");
      assert.deepEqual(r.blocks.map((b) => b.message), ["Add a cover photo with its credit."]);
    }
  });

  it("transport answered: empty and Not stated do not count", () => {
    for (const state of [null, "", "not_stated"]) {
      const input = full();
      input.listing.transportState = state;
      const r = evaluateBuildStandard(input);
      assert.equal(item(r, "transport_answered").status, "missing");
      assert.deepEqual(r.blocks.map((b) => b.requirement), ["transport"]);
    }
    const input = full();
    input.listing.transportState = "not_included";
    assert.equal(item(evaluateBuildStandard(input), "transport_answered").status, "met");
  });

  it("the items that must be met are not scored", () => {
    const input = full();
    Object.assign(input.listing, { heroImageUrl: null, transportState: null });
    const r = evaluateBuildStandard(input);
    assert.equal(r.score, 100);
    assert.equal(r.blocks.length, 2);
  });

  it("start and end point: a day whose first or last stop is off the map", () => {
    const input = full();
    input.stops = input.stops.map((s) => (s.id === "c" ? { ...s, latitude: null, longitude: null } : s));
    const r = evaluateBuildStandard(input);
    assert.equal(item(r, "start_end_point").status, "missing");
    assert.deepEqual(item(r, "start_end_point").lines.map((l) => l.message), [
      "Day 2 has no start point. Put its first stop on the map.",
      "Day 2 has no end point. Put its last stop on the map.",
    ]);
  });

  it("stops per day: over 5 timed stops, or under 15 min of room after travel, is a Check worth 5", () => {
    const many = full();
    many.stops = [
      ...many.stops.filter((s) => s.dayNumber === 1),
      ...["08:00", "09:30", "11:00", "12:15", "14:00", "16:00"].map((t, i) => stop({ id: `d${i}`, dayNumber: 2, itemType: i === 3 ? "dining" : "activity", startTime: t, durationMinutes: 30 })),
    ];
    const a = evaluateBuildStandard(many);
    assert.equal(item(a, "stops_per_day").status, "check");
    assert.equal(item(a, "stops_per_day").points, 5);
    assert.equal(item(a, "stops_per_day").lines[0].message, "Day 2 has 6 timed stops. Keep it to 5 so there is room between them.");

    const tight = full();
    tight.stops = tight.stops.map((s) => (s.id === "b" ? { ...s, startTime: "13:20", endTime: "14:20" } : s));
    tight.legs = [{ id: "leg", dayNumber: 1, fromActivityId: "lunch", toActivityId: "b", estimatedDurationMinutes: 10 } as any];
    const b = evaluateBuildStandard(tight);
    assert.equal(item(b, "stops_per_day").status, "check");
    assert.equal(item(b, "stops_per_day").lines[0].message, "Day 1 has less than 15 min between lunch and b after travel.");
    assert.equal(b.score, 95);
  });

  it("meals: a day that runs through lunch with no meal stop is missing; a meal on your own names it", () => {
    const input = full();
    input.stops = input.stops.filter((s) => s.id !== "lunch");
    const r = evaluateBuildStandard(input);
    assert.equal(item(r, "meals").status, "missing");
    assert.deepEqual(item(r, "meals").lines.map((l) => l.message), ["Day 1 has no lunch. Add a meal stop or mark it as on your own."]);
    assert.equal(item(evaluateBuildStandard(full()), "meals").status, "met");
  });

  it("meals: a day with no times is not judged", () => {
    const input = full();
    input.stops = input.stops.filter((s) => s.id !== "lunch").map((s) => ({ ...s, startTime: null, endTime: null }));
    assert.equal(item(evaluateBuildStandard(input), "meals").status, "met");
  });

  it("description and length: each stop without one is named", () => {
    const input = full();
    input.stops = input.stops.map((s) => (s.id === "b" ? { ...s, description: " ", durationMinutes: null, endTime: null } : s));
    const r = evaluateBuildStandard(input);
    assert.deepEqual(item(r, "description").lines.map((l) => l.message), ["b has no description."]);
    assert.deepEqual(item(r, "length").lines.map((l) => l.message), ["b has no length."]);
    assert.equal(r.score, 80);
  });

  it("fixed time: a stop with a stored timed-entry fact and no start time", () => {
    const input = full();
    input.stops = input.stops.map((s) => (s.id === "c" ? { ...s, title: "Katsura Villa", startTime: null, endTime: null } : s));
    input.timedEntryStopIds = new Set(["c"]);
    const r = evaluateBuildStandard(input);
    assert.deepEqual(item(r, "fixed_time").lines.map((l) => l.message), ["Katsura Villa needs a fixed time. It takes timed entry."]);
  });

  it("where to stay: every night but the last day's needs a stay stop", () => {
    const input = full();
    input.stops = input.stops.filter((s) => s.id !== "stay");
    const r = evaluateBuildStandard(input);
    assert.deepEqual(item(r, "where_to_stay").lines.map((l) => l.message), ["Night 1 has no place to stay. Add a stay or name the area."]);
    const oneDay = full();
    oneDay.listing.durationDays = 1;
    oneDay.stops = oneDay.stops.filter((s) => s.dayNumber === 1 && s.id !== "stay");
    assert.equal(item(evaluateBuildStandard(oneDay), "where_to_stay").status, "met");
  });

  it("tips and season note", () => {
    const input = full();
    input.listing.goodToKnow = ["One.", "Two."];
    input.listing.bestSeason = "  ";
    const r = evaluateBuildStandard(input);
    assert.deepEqual(item(r, "tips").lines.map((l) => l.message), ["Add at least 3 tips. You have 2."]);
    assert.deepEqual(item(r, "season_note").lines.map((l) => l.message), ["Add a season or weather note."]);
    assert.equal(r.score, 80);
  });

  it("price sense: a Check when well above or below, and not judged with fewer than 5 plans to compare with", () => {
    assert.equal(priceSense(12000, 2, [1000, 1100, 1200, 1300]), null);
    assert.equal(priceSense(12000, 2, [1000, 1100, 1200, 1300, 1400]), "above");
    assert.equal(priceSense(1000, 2, [1000, 1100, 1200, 1300, 1400]), "below");
    assert.equal(priceSense(2400, 2, [1000, 1100, 1200, 1300, 1400]), "in_line");
    const input = full();
    input.comparablePerDayCents = [1000, 1100, 1200, 1300, 1400];
    const r = evaluateBuildStandard(input);
    assert.equal(item(r, "price_sense").status, "check");
    assert.equal(item(r, "price_sense").points, 5);
    assert.equal(item(r, "price_sense").lines[0].message, "The price is well above similar 2-day plans in Kyoto. Check it.");
    assert.equal(item(evaluateBuildStandard(full()), "price_sense").status, "met");
  });
});

describe("build standard: quality score and the minimum", () => {
  it("ten items, 10 points each, a Check counts 5 (the board's 40)", () => {
    const input = full();
    // 3 met (30) + 2 checks (10) + 5 missing (0) = 40.
    input.listing.goodToKnow = [];
    input.listing.bestSeason = null;
    input.comparablePerDayCents = [1000, 1100, 1200, 1300, 1400];
    input.stops = [
      stop({ id: "a", startTime: "09:00", endTime: "10:30", description: "" }),
      stop({ id: "b", startTime: "14:00", endTime: "15:00" }),
      ...["08:00", "09:30", "11:00", "14:30", "16:00", "17:15"].map((t, i) => stop({ id: `d${i}`, dayNumber: 2, startTime: t, durationMinutes: 30 })),
    ];
    const r = evaluateBuildStandard(input);
    const by = (s: string) => r.items.filter((i) => i.scored && i.status === s).map((i) => i.key);
    assert.deepEqual(by("check"), ["stops_per_day", "price_sense"]);
    assert.deepEqual(by("missing"), ["meals", "description", "where_to_stay", "tips", "season_note"]);
    assert.deepEqual(by("met"), ["start_end_point", "length", "fixed_time"]);
    assert.equal(r.score, 40);
    assert.equal(r.maxScore, 100);
    assert.equal(r.scoreMet, false);
    assert.deepEqual(scoreShortfallLine(r), { requirement: "quality_score", message: "Quality score 40 of 100. You need 70 to submit." });
  });

  it("the minimum is admin config's, and 70 when config holds none or holds nonsense", () => {
    assert.equal(READY_MADE_MIN_QUALITY_SCORE_DEFAULT, 70);
    for (const raw of [null, undefined, "", "abc", "70.5", "-1", "101", {}, NaN]) assert.equal(parseMinQualityScore(raw), 70);
    assert.equal(parseMinQualityScore("85"), 85);
    assert.equal(parseMinQualityScore(60), 60);
    assert.equal(parseMinQualityScore("0"), 0);
  });

  it("a score at the minimum passes, one under it does not, and a higher admin minimum moves the line", () => {
    const input = full();
    input.listing.goodToKnow = [];
    input.listing.bestSeason = null;
    input.stops = input.stops.filter((s) => s.id !== "stay");
    const at70 = evaluateBuildStandard(input);
    assert.equal(at70.score, 70);
    assert.equal(at70.scoreMet, true);
    assert.equal(evaluateBuildStandard({ ...input, minimumScore: 75 }).scoreMet, false);
    assert.equal(evaluateBuildStandard({ ...input, minimumScore: 75 }).minimumScore, 75);
    assert.equal(evaluateBuildStandard({ ...input, minimumScore: undefined }).minimumScore, 70);
  });

  it("the server reads the minimum from admin config under one key", () => {
    const src = fs.readFileSync("server/services/ready-made-build-standard.service.ts", "utf8");
    assert.ok(src.includes("FROM platform_settings WHERE setting_key = ${READY_MADE_MIN_QUALITY_SCORE_SETTING}"));
    assert.ok(src.includes("parseMinQualityScore("));
  });
});

describe("build standard: the publish blocks", () => {
  it("after closing on all 7 weekdays blocks; on some weekdays it warns and names them", () => {
    assert.deepEqual(afterClosingDays(17 * 60 + 30, WEEK("5:00 PM")).late.length, 7);
    const all = full();
    all.stops = all.stops.map((s) => (s.id === "b" ? { ...s, title: "Kinkaku-ji", startTime: "17:30", endTime: "18:30" } : s));
    all.hoursByStop = new Map([["b", WEEK("5:00 PM")]]);
    const r = evaluateBuildStandard(all);
    assert.deepEqual(r.blocks.map((b) => [b.requirement, b.message]), [["after_closing", "Kinkaku-ji starts at 17:30, after it closes at 17:00."]]);

    const some = full();
    some.stops = some.stops.map((s) => (s.id === "b" ? { ...s, title: "Nishiki Market", startTime: "17:30", endTime: "18:30" } : s));
    some.hoursByStop = new Map([["b", WEEK("6:00 PM").map((l) => (/^(Wednesday|Sunday)/.test(l) ? l.replace("6:00 PM", "5:00 PM") : l))]]);
    const w = evaluateBuildStandard(some);
    assert.deepEqual(w.blocks, []);
    assert.deepEqual(w.warnings.filter((x) => x.requirement === "after_closing_some_days").map((x) => x.message), ["Nishiki Market starts at 17:30, after it closes on Sunday and Wednesday. Buyers traveling on those days will miss it."]);
  });

  it("a stop with no stored hours only warns, and can never trip the closing rule", () => {
    const input = full();
    const r = evaluateBuildStandard(input);
    assert.deepEqual(r.blocks, []);
    assert.ok(r.warnings.some((w) => w.requirement === "hours" && w.message === "a has no opening hours checked. You can still submit."));
    assert.equal(r.warnings.some((w) => w.itemId === "lunch" || w.itemId === "stay"), false);
  });

  it("a leg that can't be made in time blocks", () => {
    const input = full();
    input.stops = input.stops.map((s) => (s.id === "b" ? { ...s, startTime: "13:25", endTime: "14:25" } : s));
    input.legs = [{ id: "leg-1", dayNumber: 1, fromActivityId: "lunch", toActivityId: "b", estimatedDurationMinutes: 40 } as any];
    const r = evaluateBuildStandard(input);
    assert.deepEqual(r.blocks.map((b) => [b.requirement, b.message, b.legId]), [
      ["reachability", "You can't get from lunch to b in time. The leg takes 40 min and there are 25 min between them.", "leg-1"],
    ]);
  });

  it("the gate, the readiness read and the admin approval read the one evaluation", () => {
    const routes = fs.readFileSync("server/routes/ready-made.routes.ts", "utf8");
    assert.ok(routes.includes("return (await readyMadeGate(listing)).missing;"));
    assert.ok(routes.includes("const { missing: blocking, standard, stops: datedStops, legs } = await readyMadeGate(listing);"));
    assert.ok(routes.includes("const shortfall = scoreShortfallLine(standard);"));
    assert.equal(routes.split("await loadBuildStandard(").length - 1, 1);
    const admin = fs.readFileSync("server/routes/admin.routes.ts", "utf8");
    assert.ok(admin.includes("const missing = await assertReadyMadeComplete(listing);"));
    assert.ok(admin.includes("goodToKnow: readyMadeTrips.goodToKnow,"));
  });
});

describe("pets welcome", () => {
  const schema = z.object(readyMadeListingInputFields).partial().strict();

  it("the listing save admits true, false and null, and refuses anything else", () => {
    for (const v of [true, false, null]) assert.equal(schema.safeParse({ petsWelcome: v }).success, true);
    for (const v of ["yes", "true", 1, 0, "", {}, []]) assert.equal(schema.safeParse({ petsWelcome: v }).success, false, String(v));
  });

  it("there is no pets note field anywhere on the save or the schema", () => {
    assert.equal(schema.safeParse({ petsNote: "Small dogs only" }).success, false);
    assert.equal(Object.keys(readyMadeListingInputFields).some((k) => /petsNote/i.test(k)), false);
    assert.equal(/pets_note|petsNote/.test(fs.readFileSync("shared/schema.ts", "utf8")), false);
    assert.equal(/pets_note/.test(fs.readFileSync("server/migrations/483_ready_made_live_copy.sql", "utf8").replace(/--.*$/gm, "")), false);
  });

  it("reads back as yes, no or not stated, and a buyer row is drawn only when answered", () => {
    assert.equal(readPetsWelcome(true), true);
    assert.equal(readPetsWelcome(false), false);
    for (const v of [null, undefined, "true", 1, 0, ""]) assert.equal(readPetsWelcome(v), null);
    assert.equal(petsWelcomeRow(null), null);
    assert.deepEqual(petsWelcomeRow(true), { label: "Pets", value: "Pets welcome", note: "Stated by the expert who built this plan. Service animals are not pets." });
    assert.equal(petsWelcomeRow(false)?.value, "No pets");
  });

  it("the store page, the bought plan, the purchase read and the listing save carry it", () => {
    const routes = fs.readFileSync("server/routes/ready-made.routes.ts", "utf8");
    assert.equal(routes.split("petsWelcome: readPetsWelcome(row.petsWelcome),").length - 1, 2);
    assert.ok(routes.includes('"petsWelcome",\n] as const;') || routes.includes('"petsWelcome",\r\n] as const;'));
    assert.ok(fs.readFileSync("client/src/components/plan/ReadyMadePlanCard.tsx", "utf8").includes('data-testid="ready-made-plan-pets"'));
    assert.ok(fs.readFileSync("client/src/lib/details-sections.ts", "utf8").includes("petsRow(input.petsWelcome)"));
    const panel = fs.readFileSync("client/src/components/expert/ready-made-listing-panel.tsx", "utf8");
    assert.ok(panel.includes('petsWelcome: draft.petsWelcome === "" ? null : draft.petsWelcome === "yes",'));
    assert.equal(/<(input|textarea)[^>]*pets/i.test(panel), false);
  });
});

describe("preview as buyer", () => {
  it("the read is author only, writes nothing and carries no price", async () => {
    const routes = fs.readFileSync("server/routes/ready-made.routes.ts", "utf8");
    const at = routes.indexOf('router.get("/api/expert/ready-made/:id/buyer-preview"');
    assert.ok(at > 0);
    const body = routes.slice(at, routes.indexOf("\n});", at));
    assert.ok(body.includes("await loadAuthorListing(req.params.id, userId)"));
    assert.ok(body.includes('res.status(404).json({ message: "Listing not found" })'));
    assert.equal(/\.(insert|update|delete)\(/.test(body), false);
    const fn = routes.slice(routes.indexOf("export function buyerPreviewPayload"), routes.indexOf("/** The build's trip-scoped legs"));
    assert.equal(/price|fee/i.test(fn), false);
    assert.ok(fn.includes("petsWelcome: readPetsWelcome(listing.petsWelcome),"));
  });

  it("the preview draws the bought plan's own card and read-only rows, with no buy action", () => {
    const src = fs.readFileSync("client/src/components/expert/ready-made-buyer-preview.tsx", "utf8");
    assert.ok(src.includes("<ReadyMadePlanCardView listing={data.listing} />"));
    assert.ok(src.includes('mode="read" role="traveler"'));
    assert.ok(src.includes('"Preview as buyer"'));
    assert.ok(src.includes('"This is what a buyer gets after purchase. Nothing here can be changed."'));
    assert.ok(src.includes('"Back to the build"'));
    assert.equal(/checkout|>\s*Book\b|PaymentIntent|onBook|useMutation/.test(src), false);
  });

  it("the builder mounts the meter and the preview button", () => {
    const panel = fs.readFileSync("client/src/components/expert/ready-made-listing-panel.tsx", "utf8");
    assert.ok(panel.includes('data-testid="button-preview-as-buyer"'));
    assert.ok(panel.includes("<BuildStandardMeter standard={readiness.standard} onJump={jumpToStandard} />"));
    const meter = fs.readFileSync("client/src/components/expert/build-standard-meter.tsx", "utf8");
    assert.equal(/evaluateBuildStandard\(/.test(meter), false);
  });
});
