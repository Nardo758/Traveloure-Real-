/**
 * Ready-Made submit/approval completeness gate.
 *
 * These tests invoke the real route handlers with the shared Drizzle instance
 * mocked at its boundary. They prove that submit and approval use the same
 * completeness definition, without creating database fixtures.
 *
 * Run with:
 *   npx tsx --test server/routes/__tests__/ready-made-completeness-gate.test.ts
 */
import { after, afterEach, before, describe, it, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

process.env.DATABASE_URL ||= "postgresql://test:test@localhost:5432/test";
process.env.STRIPE_SECRET_KEY = "sk_test_ready_made_completeness_gate";

const { db } = await import("../../db.js");
const readyMadeRouter = (await import("../ready-made.routes.js")).default;
const { assertReadyMadeComplete, applyListingInputRules, READY_MADE_HERO_REFUSAL, readyMadeHeroRefusal, readyMadeHeroSource } = await import("../ready-made.routes.js");
const inputs = await import("../../../shared/ready-made-listing-inputs.js");
const stops = await import("../../../shared/ready-made-stop-rules.js");
const { readyMadeLegLines } = await import("../../services/trip-transport-legs.service.js");
const adminRouter = (await import("../admin.routes.js")).default;
const { READY_MADE_PLACEHOLDER_TITLE } = await import("../ready-made.routes.js");

const AUTHOR_ID = "author-1";
const ADMIN = { id: "admin-1", role: "admin" };
const LISTING_ID = "listing-1";

function makeChain(rows: unknown): any {
  const chain: any = {};
  const promise = Promise.resolve(rows);
  for (const method of ["from", "leftJoin", "where", "limit", "groupBy", "orderBy", "set"]) {
    chain[method] = () => chain;
  }
  chain.then = promise.then.bind(promise);
  chain.catch = promise.catch.bind(promise);
  chain[Symbol.toStringTag] = "Promise";
  return chain;
}

function queueSelects(...responses: unknown[]) {
  return () => makeChain(responses.shift() ?? []);
}

function getPostHandler(router: any, path: string): (req: any, res: any) => Promise<void> {
  const layer = router.stack.find(
    (candidate: any) => candidate.route?.path === path && candidate.route?.methods?.post,
  );
  assert.ok(layer, `could not find POST ${path}`);
  return layer.route.stack.at(-1).handle;
}

function makeReq(userId: string, listingId = LISTING_ID, body: Record<string, unknown> = {}) {
  return {
    user: { id: userId },
    isAuthenticated: () => true,
    params: { id: listingId },
    body,
    ip: "127.0.0.1",
    get: () => null,
  };
}

function makeRes() {
  const captured = { status: 200, body: null as any };
  const res = {
    status(status: number) {
      captured.status = status;
      return res;
    },
    json(body: any) {
      captured.body = body;
      return res;
    },
  };
  return { captured, res };
}

function completeListing(status: "draft" | "submitted" = "submitted") {
  return {
    id: LISTING_ID,
    sourceTripId: "trip-1",
    title: "Kyoto temple mornings",
    planType: "city_itinerary",
    heroImageUrl: "https://images.unsplash.com/photo-1",
    heroImageMeta: { photographer: "Traveloure photographer" },
    // FIXTURE EDIT (Leon, Dec 11 2026): a cover with its credit is needed to publish, so a complete listing has one.
    heroImageAuthor: "Aiko Tanaka",
    heroImageLicence: "CC BY-SA 4.0",
    heroImageSource: "Wikimedia Commons",
    priceCents: 12000,
    market: "Kyoto",
    durationDays: 2,
    // FIXTURE EDIT (Leon, Dec 11 2026): transport must be answered to publish, so a complete listing answers it.
    transportState: "included",
    status,
  };
}

const submitHandler = getPostHandler(
  readyMadeRouter,
  "/api/expert/ready-made/:id/submit",
);
const approveHandler = getPostHandler(
  adminRouter,
  "/api/admin/ready-made/:id/approve",
);

let originalSelect: typeof db.select;
let originalUpdate: typeof db.update;
let originalInsert: typeof db.insert;
let updateCalls = 0;

before(() => {
  originalSelect = db.select.bind(db);
  originalUpdate = db.update.bind(db);
  originalInsert = db.insert.bind(db);
});

afterEach(() => {
  (db as any).select = originalSelect;
  (db as any).update = originalUpdate;
  (db as any).insert = originalInsert;
  updateCalls = 0;
});

after(() => {
  (db as any).select = originalSelect;
  (db as any).update = originalUpdate;
  (db as any).insert = originalInsert;
});

describe("Ready-Made completeness gate", () => {
  it("submit rejects the placeholder title and returns the exact missing-field message", async () => {
    const listing = { ...completeListing(), title: READY_MADE_PLACEHOLDER_TITLE };
    (db as any).select = queueSelects([listing], [{ dayNumber: 1 }, { dayNumber: 2 }]);

    const { captured, res } = makeRes();
    await submitHandler(makeReq(AUTHOR_ID), res);

    assert.equal(captured.status, 400);
    assert.equal(captured.body?.message, "Not ready to submit");
    assert.deepEqual(captured.body?.missing, [
      { requirement: "title", message: "Give the trip a real title." },
    ]);
  });

  it("approval rejects an incomplete submitted listing before the approval update", async () => {
    const listing = { ...completeListing(), title: READY_MADE_PLACEHOLDER_TITLE };
    (db as any).select = queueSelects(
      [ADMIN],
      [listing],
      [{ dayNumber: 1 }, { dayNumber: 2 }],
    );
    (db as any).update = () => {
      updateCalls += 1;
      return makeChain([]);
    };

    const { captured, res } = makeRes();
    await approveHandler(makeReq(ADMIN.id), res);

    assert.equal(captured.status, 400);
    assert.equal(captured.body?.message, "Not ready to approve");
    assert.equal(captured.body?.missing?.[0]?.requirement, "title");
    assert.equal(updateCalls, 0, "invalid listings must not reach the approval update");
  });

  it("approval rejects a draft listing with 409", async () => {
    (db as any).select = queueSelects([ADMIN], [completeListing("draft")]);
    (db as any).update = () => {
      updateCalls += 1;
      return makeChain([]);
    };

    const { captured, res } = makeRes();
    await approveHandler(makeReq(ADMIN.id), res);

    assert.equal(captured.status, 409);
    assert.equal(captured.body?.message, "Only submitted listings can be approved");
    assert.equal(updateCalls, 0);
  });

  it("approval accepts a complete submitted listing", async () => {
    const listing = completeListing();
    // Approval now freezes the build it approved (ready-made builder part 4). The copy needs a database, so the
    // route's own seam stands in for it here; the frozen copy itself is pinned in shared/__tests__/ready-made-live-edit.test.ts.
    const { liveCopy } = await import("../../services/ready-made-live-copy.service");
    liveCopy.make = async () => "frozen-trip-fixture";
    (db as any).select = queueSelects(
      [ADMIN],
      [listing],
      [{ dayNumber: 1 }, { dayNumber: 2 }],
      [{ itemType: "activity", count: 2 }],
      [{ dayNumber: 1 }, { dayNumber: 2 }],
    );
    (db as any).update = () => {
      updateCalls += 1;
      const chain: any = makeChain([{ ...listing, status: "approved" }]);
      chain.returning = () => Promise.resolve([{ ...listing, status: "approved" }]);
      return chain;
    };
    (db as any).insert = () => ({ values: () => Promise.resolve({}) });

    const { captured, res } = makeRes();
    // FIXTURE EDIT (CMS-1 brief §4a, ledger `2026-11-04-cms1-launch-screens`): approval now needs the admin's
    // photo-rights tick; the completeness gate still runs first and is unchanged.
    await approveHandler(makeReq(ADMIN.id, LISTING_ID, { photoRightsTicked: true }), res);

    assert.equal(captured.status, 200);
    assert.equal(captured.body?.success, true);
    assert.equal(captured.body?.listing?.status, "approved");
    assert.equal(updateCalls, 1);
  });

  /**
   * Cover (Leon, Dec 11 2026, replacing D1's "the cover photo is optional"): a listing needs a cover with its
   * photographer, license and source to be submitted or approved.
   */
  const COVER_LINE = { requirement: "hero", message: "Add a cover photo with its credit." };

  it("cover: a listing with no cover is refused", async () => {
    (db as any).select = queueSelects([{ dayNumber: 1 }, { dayNumber: 2 }]);
    const lines = await assertReadyMadeComplete({ ...completeListing(), heroImageUrl: null, heroImageMeta: null } as any);
    assert.deepEqual(lines, [COVER_LINE]);
  });

  for (const gone of ["heroImageAuthor", "heroImageLicence", "heroImageSource"]) {
    it(`cover: a cover without ${gone} is refused`, async () => {
      (db as any).select = queueSelects([{ dayNumber: 1 }, { dayNumber: 2 }]);
      const lines = await assertReadyMadeComplete({ ...completeListing(), [gone]: "  " } as any);
      assert.deepEqual(lines, [COVER_LINE]);
    });
  }

  it("cover: a credited cover passes", async () => {
    (db as any).select = queueSelects([{ dayNumber: 1 }, { dayNumber: 2 }]);
    const lines = await assertReadyMadeComplete({ ...completeListing() } as any);
    assert.deepEqual(lines.filter((l) => l.requirement === "hero"), []);
  });

  it("cover: submit is refused with no cover, and nothing is written", async () => {
    const listing = { ...completeListing("draft"), heroImageUrl: null };
    (db as any).select = queueSelects([listing], [{ dayNumber: 1 }, { dayNumber: 2 }]);
    (db as any).update = () => { updateCalls += 1; return makeChain([]); };
    const { captured, res } = makeRes();
    await submitHandler(makeReq(AUTHOR_ID), res);
    assert.equal(captured.status, 400);
    assert.deepEqual(captured.body?.missing, [COVER_LINE]);
    assert.equal(updateCalls, 0);
  });

  it("cover: approval is refused without the credit, before the approval update", async () => {
    const listing = { ...completeListing(), heroImageLicence: null };
    (db as any).select = queueSelects([ADMIN], [listing], [{ dayNumber: 1 }, { dayNumber: 2 }]);
    (db as any).update = () => { updateCalls += 1; return makeChain([]); };
    const { captured, res } = makeRes();
    await approveHandler(makeReq(ADMIN.id, LISTING_ID, { photoRightsTicked: true }), res);
    assert.equal(captured.status, 400);
    assert.deepEqual(captured.body?.missing, [COVER_LINE]);
    assert.equal(updateCalls, 0);
  });

  it("cover: the admin approval reads the credit it judges", () => {
    const src = fs.readFileSync("server/routes/admin.routes.ts", "utf8");
    const at = src.indexOf("const missing = await assertReadyMadeComplete(listing);");
    const select = src.slice(at - 1100, at);
    for (const col of ["heroImageAuthor", "heroImageLicence", "heroImageSource"]) assert.ok(select.includes(`${col}: readyMadeTrips.${col}`), col);
  });
});


test("D1: the unused hero-search route is gone", () => {
  const src = fs.readFileSync("server/routes/ready-made.routes.ts", "utf8");
  assert.equal(src.includes("/api/expert/ready-made/hero-search"), false);
  assert.equal(src.includes("[ready-made] hero-search error"), false);
});

test("D1: own upload, official source with credit, and Commons with licence pass", () => {
  assert.equal(readyMadeHeroRefusal("https://storage.googleapis.com/traveloure-uploads/a.jpg", null), null);
  assert.equal(
    readyMadeHeroRefusal("https://www.shokoku-ji.jp/en/ginkakuji/photo.jpg", {
      photographer: "Ginkaku-ji", profileUrl: "https://www.shokoku-ji.jp/en/ginkakuji/",
    }),
    null,
  );
  assert.equal(
    readyMadeHeroRefusal("https://upload.wikimedia.org/wikipedia/commons/a/ab/x.jpg", {
      photographer: "A. Author", profileUrl: "https://commons.wikimedia.org/wiki/File:X.jpg", license: "CC BY-SA 4.0",
    }),
    null,
  );
});

test("D1: Commons without a licence fails", () => {
  assert.equal(
    readyMadeHeroRefusal("https://upload.wikimedia.org/wikipedia/commons/a/ab/x.jpg", {
      photographer: "A. Author", profileUrl: "https://commons.wikimedia.org/wiki/File:X.jpg",
    }),
    READY_MADE_HERO_REFUSAL,
  );
});

test("D1: Unsplash and Pexels are refused", () => {
  assert.equal(readyMadeHeroSource("https://images.unsplash.com/photo-1"), null);
  assert.equal(readyMadeHeroSource("https://plus.unsplash.com/premium_photo-1"), null);
  assert.equal(readyMadeHeroSource("https://images.pexels.com/photos/1/a.jpg"), null);
  assert.equal(
    readyMadeHeroRefusal("https://images.pexels.com/photos/1/a.jpg", {
      photographer: "A", profileUrl: "https://www.pexels.com/@a",
    }),
    READY_MADE_HERO_REFUSAL,
  );
});

test("D1: the refusal is the DRAFT photo-rule sentence", () => {
  assert.equal(
    READY_MADE_HERO_REFUSAL,
    "Use your own photo, an official source's photo with its credit, or a Wikimedia Commons image with its licence.",
  );
  assert.doesNotMatch(READY_MADE_HERO_REFUSAL, /picker/i);
});

// ── The listing panel's author inputs (Leon, Dec 11 2026) ────────────────────────────────────────────────────────────

const TRANSPORT_LINE = { requirement: "transport", message: "Say whether transport between stops is included." };

describe("Transport must be answered to publish", () => {
  for (const state of ["not_stated", null, undefined, ""]) {
    it(`submit is refused while transport is ${JSON.stringify(state)}`, async () => {
      const listing = { ...completeListing("draft"), transportState: state };
      (db as any).select = queueSelects([listing], [{ dayNumber: 1 }, { dayNumber: 2 }]);
      (db as any).update = () => { updateCalls += 1; return makeChain([]); };
      const { captured, res } = makeRes();
      await submitHandler(makeReq(AUTHOR_ID), res);
      assert.equal(captured.status, 400);
      assert.equal(captured.body?.message, "Not ready to submit");
      assert.deepEqual(captured.body?.missing, [TRANSPORT_LINE]);
      assert.equal(updateCalls, 0, "nothing is written");
    });
  }

  it("approval is refused while transport is Not stated, before the approval update", async () => {
    const listing = { ...completeListing(), transportState: "not_stated" };
    (db as any).select = queueSelects([ADMIN], [listing], [{ dayNumber: 1 }, { dayNumber: 2 }]);
    (db as any).update = () => { updateCalls += 1; return makeChain([]); };
    const { captured, res } = makeRes();
    await approveHandler(makeReq(ADMIN.id, LISTING_ID, { photoRightsTicked: true }), res);
    assert.equal(captured.status, 400);
    assert.equal(captured.body?.message, "Not ready to approve");
    assert.deepEqual(captured.body?.missing, [TRANSPORT_LINE]);
    assert.equal(updateCalls, 0);
  });

  it("Included and Not included both pass the transport line", async () => {
    for (const state of ["included", "not_included"]) {
      (db as any).select = queueSelects([{ dayNumber: 1 }, { dayNumber: 2 }]);
      const lines = await assertReadyMadeComplete({ ...completeListing(), transportState: state } as any);
      assert.deepEqual(lines.filter((l) => l.requirement === "transport"), [], state);
    }
  });

  it("the admin approval reads the transport answer it judges", () => {
    const src = fs.readFileSync("server/routes/admin.routes.ts", "utf8");
    const at = src.indexOf("const missing = await assertReadyMadeComplete(listing);");
    assert.match(src.slice(at - 900, at), /transportState: readyMadeTrips\.transportState/);
  });
});

const STORED = {
  heroImageUrl: null, heroImageAuthor: null, heroImageLicence: null, heroImageSource: null,
  transportState: null, transportPickupType: null, transportNote: null, transportPickupPlace: null, goodToKnow: null,
};
const OWN_PHOTO = "https://storage.googleapis.com/traveloure-uploads/cover.jpg";
const COMMONS_PHOTO = "https://upload.wikimedia.org/wikipedia/commons/a/ab/x.jpg";
const CREDIT = { heroImageAuthor: "Aiko Tanaka", heroImageLicence: "CC BY-SA 4.0", heroImageSource: "Wikimedia Commons" };

describe("Listing save: transport", () => {
  it("Included keeps the pickup type, place and note", () => {
    const r = applyListingInputRules(
      { transportState: "included", transportPickupType: "hotel", transportPickupPlace: " Hotel lobby ", transportNote: "Driver waits at 08:40." },
      STORED,
    );
    assert.ok(r.ok);
    assert.deepEqual(
      { s: r.patch.transportState, t: r.patch.transportPickupType, p: r.patch.transportPickupPlace, n: r.patch.transportNote },
      { s: "included", t: "hotel", p: "Hotel lobby", n: "Driver waits at 08:40." },
    );
  });

  it("Not included and Not stated clear the pickup type, place and note, sent or stored", () => {
    const stored = { ...STORED, transportState: "included", transportPickupType: "station", transportPickupPlace: "Kyoto Station", transportNote: "North exit" };
    for (const state of ["not_included", "not_stated"]) {
      const r = applyListingInputRules({ transportState: state, transportPickupType: "hotel", transportNote: "x" }, stored);
      assert.ok(r.ok);
      assert.deepEqual(
        [r.patch.transportState, r.patch.transportPickupType, r.patch.transportPickupPlace, r.patch.transportNote],
        [state, null, null, null],
      );
    }
  });

  it("a save of the note alone is judged against the stored answer", () => {
    const included = applyListingInputRules({ transportNote: "Meet at the gate." }, { ...STORED, transportState: "included", transportPickupType: "shuttle" });
    assert.ok(included.ok);
    assert.deepEqual([included.patch.transportState, included.patch.transportPickupType, included.patch.transportNote], ["included", "shuttle", "Meet at the gate."]);
    const notIncluded = applyListingInputRules({ transportNote: "Meet at the gate." }, { ...STORED, transportState: "not_included" });
    assert.ok(notIncluded.ok);
    assert.equal(notIncluded.patch.transportNote, null);
  });

  it("a save that sends no transport field leaves transport alone", () => {
    const r = applyListingInputRules({ title: "Kyoto" }, { ...STORED, transportState: "included" });
    assert.ok(r.ok);
    assert.equal("transportState" in r.patch, false);
  });

  it("the request shape refuses an unknown answer, an unknown pickup type and a note over the limit", () => {
    const shape = inputs.readyMadeListingInputFields;
    assert.equal(shape.transportState.safeParse("sometimes").success, false);
    assert.equal(shape.transportPickupType.safeParse("helicopter").success, false);
    assert.equal(shape.transportNote.safeParse("n".repeat(281)).success, false);
    assert.equal(shape.transportNote.safeParse("n".repeat(280)).success, true);
    assert.equal(shape.transportPickupPlace.safeParse("p".repeat(201)).success, false);
    for (const ok of ["included", "not_included", "not_stated", null]) assert.equal(shape.transportState.safeParse(ok).success, true);
  });
});

describe("Listing save: Good to know", () => {
  it("six tips of 140 characters are stored, trimmed, in order", () => {
    const tips = ["  First  ", "Second", "Third", "Fourth", "Fifth", "x".repeat(140)];
    const r = applyListingInputRules({ goodToKnow: tips }, STORED);
    assert.ok(r.ok);
    assert.deepEqual(r.patch.goodToKnow, ["First", "Second", "Third", "Fourth", "Fifth", "x".repeat(140)]);
  });

  it("a seventh tip is refused, never dropped", () => {
    const r = applyListingInputRules({ goodToKnow: ["1", "2", "3", "4", "5", "6", "7"] }, STORED);
    assert.deepEqual(r, { ok: false, message: "Good to know takes up to 6 tips. You have 7." });
  });

  it("a tip of 141 characters is refused, never cut", () => {
    const r = applyListingInputRules({ goodToKnow: ["Fine", "y".repeat(141)] }, STORED);
    assert.deepEqual(r, { ok: false, message: "Tip 2 is 141 characters. Keep each tip to 140." });
  });

  it("empty lines are dropped, and an empty list stores as none", () => {
    const some = applyListingInputRules({ goodToKnow: ["Bring cash.", "   ", ""] }, STORED);
    assert.ok(some.ok);
    assert.deepEqual(some.patch.goodToKnow, ["Bring cash."]);
    const none = applyListingInputRules({ goodToKnow: [] }, STORED);
    assert.ok(none.ok);
    assert.equal(none.patch.goodToKnow, null);
    assert.equal(inputs.READY_MADE_TIP_MAX_COUNT, 6);
    assert.equal(inputs.READY_MADE_TIP_MAX_CHARS, 140);
  });
});

describe("Listing save: cover credit", () => {
  it("a cover with a photographer, a licence and a source is stored", () => {
    const r = applyListingInputRules({ heroImageUrl: COMMONS_PHOTO, ...CREDIT }, STORED);
    assert.ok(r.ok);
    assert.equal(r.patch.heroImageUrl, COMMONS_PHOTO);
    assert.deepEqual([r.patch.heroImageAuthor, r.patch.heroImageLicence, r.patch.heroImageSource], ["Aiko Tanaka", "CC BY-SA 4.0", "Wikimedia Commons"]);
  });

  for (const gone of ["heroImageAuthor", "heroImageLicence", "heroImageSource"] as const) {
    it(`a cover without ${gone} is refused`, () => {
      const absent = applyListingInputRules({ heroImageUrl: OWN_PHOTO, ...CREDIT, [gone]: undefined }, STORED);
      assert.deepEqual(absent, { ok: false, message: "A cover needs a photographer, a license and a source." });
      const blank = applyListingInputRules({ heroImageUrl: OWN_PHOTO, ...CREDIT, [gone]: "   " }, STORED);
      assert.deepEqual(blank, { ok: false, message: "A cover needs a photographer, a license and a source." });
    });
  }

  it("a new photo link does not inherit the stored photo's credit", () => {
    const stored = { ...STORED, heroImageUrl: COMMONS_PHOTO, ...CREDIT };
    const r = applyListingInputRules({ heroImageUrl: OWN_PHOTO }, stored);
    assert.deepEqual(r, { ok: false, message: "A cover needs a photographer, a license and a source." });
  });

  it("blanking one credit on the stored cover is refused", () => {
    const stored = { ...STORED, heroImageUrl: COMMONS_PHOTO, ...CREDIT };
    assert.equal(applyListingInputRules({ heroImageLicence: null }, stored).ok, false);
  });

  it("the source rule still holds: a link from elsewhere is refused, and Commons needs a CC or public domain licence", () => {
    assert.deepEqual(applyListingInputRules({ heroImageUrl: "https://images.unsplash.com/photo-1", ...CREDIT }, STORED), { ok: false, message: READY_MADE_HERO_REFUSAL });
    assert.deepEqual(
      applyListingInputRules({ heroImageUrl: COMMONS_PHOTO, ...CREDIT, heroImageLicence: "All rights reserved" }, STORED),
      { ok: false, message: READY_MADE_HERO_REFUSAL },
    );
  });

  it("removing the cover clears every credit field", () => {
    const r = applyListingInputRules({ heroImageUrl: null }, { ...STORED, heroImageUrl: COMMONS_PHOTO, ...CREDIT });
    assert.ok(r.ok);
    for (const k of ["heroImageMeta", "heroImageAuthor", "heroImageAuthorUrl", "heroImageLicence", "heroImageLicenceUrl", "heroImageSource", "heroImageSourceUrl"]) {
      assert.equal(r.patch[k], null, k);
    }
  });

  it("the picker's rule: Use this photo needs all three", () => {
    assert.deepEqual(inputs.missingCoverCredits({ author: "A", licence: "", source: null }), ["licence", "source"]);
    assert.equal(inputs.coverCreditComplete({ author: "A", licence: "CC0", source: "Commons" }), true);
    assert.equal(inputs.coverCreditComplete({ author: "A", licence: "CC0", source: " " }), false);
  });
});

test("the listing PATCH runs the one set of input rules and re-reviews transport and tips on a live listing", () => {
  const src = fs.readFileSync("server/routes/ready-made.routes.ts", "utf8");
  assert.match(src, /const ruled = applyListingInputRules\(parsed\.data, existing as Record<string, any>\);/);
  assert.match(src, /if \(!ruled\.ok\) return res\.status\(400\)\.json\(\{ message: ruled\.message \}\);/);
  const material = src.slice(src.indexOf("const MATERIAL_FIELDS = ["), src.indexOf("] as const;", src.indexOf("const MATERIAL_FIELDS = [")));
  for (const f of ["transportState", "transportPickupType", "transportNote", "transportPickupPlace", "goodToKnow"]) assert.ok(material.includes(`"${f}"`), f);
});

// ── The builder's stops and days (Leon, Dec 11 2026) ─────────────────────────────────────────────────────────────────

describe("Stop form: change any one of Starts, Time here and Ends and the other two follow", () => {
  const t = (start: string | null, length: number | null, end: string | null) => ({
    start: stops.clockToMinutes(start), length, end: stops.clockToMinutes(end),
  });
  const show = (x: { start: number | null; length: number | null; end: number | null }) =>
    [stops.minutesToClock(x.start), x.length, stops.minutesToClock(x.end)];

  it("a new start keeps the length and moves the end", () => {
    assert.deepEqual(show(stops.syncStopTimes(t("09:00", 90, "10:30"), "start", 600)), ["10:00", 90, "11:30"]);
  });
  it("a new length keeps the start and moves the end", () => {
    assert.deepEqual(show(stops.syncStopTimes(t("09:00", 90, "10:30"), "length", 45)), ["09:00", 45, "09:45"]);
  });
  it("a new end keeps the start and changes the length", () => {
    assert.deepEqual(show(stops.syncStopTimes(t("09:00", 90, "10:30"), "end", 660)), ["09:00", 120, "11:00"]);
  });
  it("with two values the third is filled in", () => {
    assert.deepEqual(show(stops.syncStopTimes(t("09:00", null, null), "length", 60)), ["09:00", 60, "10:00"]);
    assert.deepEqual(show(stops.syncStopTimes(t("09:00", null, null), "end", 615)), ["09:00", 75, "10:15"]);
    assert.deepEqual(show(stops.syncStopTimes(t(null, 30, null), "end", 600)), ["09:30", 30, "10:00"]);
  });
  it("an end at or before the start, or past midnight, is left empty and never guessed", () => {
    assert.deepEqual(show(stops.syncStopTimes(t("09:00", 60, "10:00"), "end", 500)), ["09:00", null, "08:20"]);
    assert.deepEqual(show(stops.syncStopTimes(t("23:00", null, null), "length", 120)), ["23:00", 120, null]);
  });
  it("a typed length is read in the usual ways, and shown one way", () => {
    for (const [typed, minutes] of [["90", 90], ["45 min", 45], ["1 hr", 60], ["1 hr 30 min", 90], ["1h 30m", 90], ["1:30", 90], ["1.5 hr", 90]] as const) {
      assert.equal(stops.parseStopLength(typed), minutes, typed);
    }
    for (const bad of ["", "soon", "0", "-5", "25 hr"]) assert.equal(stops.parseStopLength(bad), null, bad);
    assert.equal(stops.stopLengthText(90), "1 hr 30 min");
    assert.equal(stops.stopLengthText(null), "");
  });
});

describe("Stop save: start, length and end stay consistent", () => {
  const STORED_STOP = { startTime: "09:00", durationMinutes: 90, endTime: "10:30" };

  it("a save that names no time changes none", () => {
    assert.deepEqual(stops.resolveStopTimes({ title: "x" } as any, STORED_STOP), { ok: true, values: {} });
  });
  it("all three sent and agreeing are stored", () => {
    assert.deepEqual(stops.resolveStopTimes({ startTime: "09:00", durationMinutes: 90, endTime: "10:30" }, null), {
      ok: true, values: { startTime: "09:00", durationMinutes: 90, endTime: "10:30" },
    });
  });
  it("all three sent and disagreeing are refused", () => {
    assert.deepEqual(stops.resolveStopTimes({ startTime: "09:00", durationMinutes: 60, endTime: "10:30" }, STORED_STOP), { ok: false, message: stops.STOP_TIMES_DISAGREE });
  });
  it("one sent: the other two follow from the stored row", () => {
    assert.deepEqual(stops.resolveStopTimes({ startTime: "10:00" }, STORED_STOP).values, { startTime: "10:00", durationMinutes: 90, endTime: "11:30" });
    assert.deepEqual(stops.resolveStopTimes({ durationMinutes: 30 }, STORED_STOP).values, { startTime: "09:00", durationMinutes: 30, endTime: "09:30" });
    assert.deepEqual(stops.resolveStopTimes({ endTime: "11:00" }, STORED_STOP).values, { startTime: "09:00", durationMinutes: 120, endTime: "11:00" });
  });
  it("two sent: the third is worked out, on create and on edit", () => {
    assert.deepEqual(stops.resolveStopTimes({ startTime: "14:00", endTime: "15:15" }, null).values, { startTime: "14:00", durationMinutes: 75, endTime: "15:15" });
    assert.deepEqual(stops.resolveStopTimes({ startTime: "14:00", durationMinutes: 45 }, STORED_STOP).values, { startTime: "14:00", durationMinutes: 45, endTime: "14:45" });
    assert.deepEqual(stops.resolveStopTimes({ durationMinutes: 30, endTime: "12:00" }, null).values, { startTime: "11:30", durationMinutes: 30, endTime: "12:00" });
  });
  it("a start on its own is stored on its own", () => {
    assert.deepEqual(stops.resolveStopTimes({ startTime: "08:15" }, null).values, { startTime: "08:15", durationMinutes: null, endTime: null });
  });
  it("an end before the start, a stop past midnight and a bad value are refused", () => {
    assert.deepEqual(stops.resolveStopTimes({ startTime: "10:00", endTime: "09:00" }, null), { ok: false, message: stops.STOP_TIMES_SAME_DAY });
    assert.deepEqual(stops.resolveStopTimes({ startTime: "23:30", durationMinutes: 60 }, null), { ok: false, message: stops.STOP_TIMES_SAME_DAY });
    assert.deepEqual(stops.resolveStopTimes({ startTime: "9am" }, null), { ok: false, message: stops.STOP_TIME_SHAPE });
    assert.deepEqual(stops.resolveStopTimes({ durationMinutes: "long" }, null), { ok: false, message: stops.STOP_LENGTH_SHAPE });
  });
  it("the stop save takes every field of the form", () => {
    const r = stops.applyAuthoredStopRules(
      { title: "Fushimi Inari Shrine", description: "Walk the lower gates.", startTime: "09:00", durationMinutes: 90, endTime: "10:30", pickupPoint: " Kyoto Station ", dropOffPoint: "" },
      null,
    );
    assert.deepEqual(r, { ok: true, set: { startTime: "09:00", durationMinutes: 90, endTime: "10:30", pickupPoint: "Kyoto Station", dropOffPoint: null } });
    const columns = fs.readFileSync("shared/schema.ts", "utf8");
    const omit = columns.slice(columns.indexOf("export const insertItineraryItemSchema"), columns.indexOf("\n", columns.indexOf("export const insertItineraryItemSchema")));
    for (const field of ["description", "startTime", "endTime", "durationMinutes", "pickupPoint", "dropOffPoint"]) {
      assert.equal(omit.includes(`${field}: true`), false, `${field} is admitted by the stop create`);
    }
  });
  it("both stop save routes run the one rule on the author's build", () => {
    const create = fs.readFileSync("server/routes.ts", "utf8");
    assert.match(create, /if \(authored\) \{\s*const ruled = applyAuthoredStopRules\(itemData as Record<string, unknown>, null\);/);
    const edit = fs.readFileSync("server/routes/trips.routes.ts", "utf8");
    assert.match(edit, /if \(authorMayMutate\) \{\s*const ruled = applyAuthoredStopRules\(safeBody as Record<string, unknown>, existing as Record<string, unknown>\);\s*if \(!ruled\.ok\) return res\.status\(400\)/);
  });
});

describe("Meal on your own", () => {
  const meal = { id: "m", title: "Lunch on your own", dayNumber: 1, itemType: stops.MEAL_ON_YOUR_OWN_TYPE, latitude: null, longitude: null };
  const a = { id: "a", title: "Fushimi Inari Shrine", dayNumber: 1, itemType: "activity", latitude: "34.9671", longitude: "135.7727" };
  const c = { id: "c", title: "Tofuku-ji Temple", dayNumber: 1, itemType: "activity", latitude: "34.9763", longitude: "135.7738" };

  it("takes no map location: a save clears any that was sent or stored", () => {
    const r = stops.applyAuthoredStopRules({ itemType: stops.MEAL_ON_YOUR_OWN_TYPE, locationName: "Somewhere", latitude: "35.0", longitude: "135.7" }, null);
    assert.ok(r.ok);
    for (const k of ["locationName", "locationAddress", "latitude", "longitude", "googlePlaceId"]) assert.equal(r.set[k], null, k);
    const edited = stops.applyAuthoredStopRules({ title: "Lunch on your own" }, { itemType: stops.MEAL_ON_YOUR_OWN_TYPE, latitude: "35.0" });
    assert.ok(edited.ok);
    assert.equal(edited.set.latitude, null);
    const other = stops.applyAuthoredStopRules({ itemType: "activity", locationName: "Gion" }, null);
    assert.ok(other.ok);
    assert.equal("locationName" in other.set, false);
  });

  it("passes the map check: no blocking line and no 'has no location' line", () => {
    const lines = readyMadeLegLines([a, meal, c] as any, []);
    assert.deepEqual(lines.blocking, []);
    assert.deepEqual(lines.advisory, []);
  });

  it("an ordinary stop with no location is still reported", () => {
    const lines = readyMadeLegLines([a, { ...meal, itemType: "activity", title: "Tea house in Gion" }, c] as any, []);
    assert.deepEqual(lines.advisory.map((l: any) => l.message), ["Day 1: Tea house in Gion has no location"]);
  });

  it("reads as a meal on the plan, flagged so no leg is asked of it", () => {
    const plan = fs.readFileSync("server/services/trip-plan.service.ts", "utf8");
    assert.match(plan, /meal_on_own: "dining",/);
    assert.match(plan, /\.\.\.\(isMealOnYourOwn\(item\) \? \{ mealOnYourOwn: true \} : \{\}\),/);
    const days = fs.readFileSync("client/src/components/plan/WorkstationDays.tsx", "utf8");
    assert.match(days, /if \(from\.mealOnYourOwn \|\| to\.mealOnYourOwn\) return MEAL_ON_YOUR_OWN_GAP_LINE;/);
  });

  it("names the day's meal gap", () => {
    assert.equal(stops.dayNamesMealGap([a, meal]), true);
    assert.equal(stops.dayNamesMealGap([a, c]), false);
    assert.equal(stops.stopNeedsMapPoint(meal), false);
    assert.equal(stops.stopNeedsMapPoint(a), true);
  });
});

describe("Day list: Add a day and Remove this day", () => {
  it("Remove this day shows only on an empty last day, and never on the only day", () => {
    assert.equal(stops.canRemoveLastDay(3, 0), true);
    assert.equal(stops.canRemoveLastDay(3, 2), false);
    assert.equal(stops.canRemoveLastDay(1, 0), false);
  });
  it("the server refuses to remove a day that still holds a stop", () => {
    assert.equal(stops.dayCountRefusal(2, [1, 2, 3]), "Day 3 still has stops. Move or remove them before you remove the day.");
    assert.equal(stops.dayCountRefusal(2, [1, 2]), null);
    assert.equal(stops.dayCountRefusal(4, [1, 2, 3]), null);
    assert.equal(stops.dayCountRefusal(1, [null, 1]), null);
  });
  it("the listing save checks the day list before it shortens the listing", () => {
    const src = fs.readFileSync("server/routes/ready-made.routes.ts", "utf8");
    assert.match(src, /parsed\.data\.durationDays < existing\.durationDays[\s\S]{0,500}?const refusal = dayCountRefusal\(parsed\.data\.durationDays, used\.map\(\(r\) => r\.dayNumber\)\);\s*if \(refusal\) return res\.status\(400\)/);
  });
  it("a stop on a later day grows the listing, from both stop save routes", () => {
    assert.match(fs.readFileSync("server/routes.ts", "utf8"), /await followBuildDayCount\(tripId, itemData\.dayNumber\);/);
    assert.match(fs.readFileSync("server/routes/trips.routes.ts", "utf8"), /await followBuildDayCount\(tripId, \(safeBody as any\)\.dayNumber\);/);
    const svc = fs.readFileSync("server/services/ready-made-day-count.ts", "utf8");
    assert.match(svc, /lt\(readyMadeTrips\.durationDays, dayNumber\)/);
  });
  it("the workspace draws both controls from the one day count writer", () => {
    const src = fs.readFileSync("client/src/pages/expert/workspace.tsx", "utf8").replace(/\r\n/g, "\n");
    assert.match(src, /canRemoveLastDay\(dayCount, day\?\.activities\.length \?\? 0\)/);
    assert.match(src, /dayCountMutation\.mutate\(dayCount - 1\)[\s\S]{0,300}?Remove this day/);
    assert.match(src, /dayCountMutation\.mutate\(dayCount \+ 1[\s\S]{0,400}?Add a day/);
    assert.match(src, /apiRequest\("PATCH", `\/api\/expert\/ready-made\/\$\{listingId\}`, \{ durationDays \}\)/);
  });
});

test("adding a stop and editing a stop are the one form", () => {
  const src = fs.readFileSync("client/src/pages/expert/workspace.tsx", "utf8").replace(/\r\n/g, "\n");
  assert.match(src, /function InlineAddItemForm\([^)]*\)[^{]*\{\s*return <StopForm /);
  assert.match(src, /<StopForm tripId=\{tripId\} dayNumber=\{item\.dayNumber\} item=\{item\}/);
  for (const piece of ["syncStopTimes(times, field, value)", "Pickup point", "Drop-off point", "STOP_FORM_TIMES_HINT", "MEAL_ON_YOUR_OWN_LABEL"]) assert.ok(src.includes(piece), piece);
});

test("the panel says so when there is no cover", () => {
  const src = fs.readFileSync("client/src/components/expert/ready-made-listing-panel.tsx", "utf8");
  assert.match(src, /!listing\.heroImageUrl && !coverOpen \? \([\s\S]{0,200}?READY_MADE_NO_COVER_YET/);
  assert.equal(inputs.READY_MADE_NO_COVER_YET, "No cover yet. You need one to publish.");
});
