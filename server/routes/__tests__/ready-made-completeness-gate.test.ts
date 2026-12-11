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
   * D1 (Leon, Nov 27 2026): the cover photo is OPTIONAL. Submit passes with no hero; an existing hero still passes.
   */
  it("D1: submit with no hero passes", async () => {
    (db as any).select = queueSelects([{ dayNumber: 1 }, { dayNumber: 2 }]);
    const lines = await assertReadyMadeComplete({ ...completeListing(), heroImageUrl: null, heroImageMeta: null } as any);
    const hero = lines.filter((l) => l.requirement === "hero");
    console.log(`[d1-hero] no_hero hero_lines=${hero.length}`);
    assert.deepEqual(hero, []);
  });

  it("D1: an existing hero still passes", async () => {
    (db as any).select = queueSelects([{ dayNumber: 1 }, { dayNumber: 2 }]);
    const lines = await assertReadyMadeComplete({ ...completeListing() } as any);
    const hero = lines.filter((l) => l.requirement === "hero");
    console.log(`[d1-hero] with_hero hero_lines=${hero.length}`);
    assert.deepEqual(hero, []);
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
