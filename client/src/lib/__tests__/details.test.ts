/**
 * V31 - the Details view's rules, once.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DETAILS_ACTION_ORDER,
  authoredByLine,
  descriptionState,
  isPhotoUsable,
  orderedActions,
  photoCounter,
  photoCreditLine,
  splitPinnedActions,
  usablePhotos,
  parseStoredCredit,
  transportFact,
  serviceDescription,
  hostLine,
  paragraphs,
  detailsPlaceLine,
  galleryTiles,
  placePhotoToDetails,
} from "../details";
import { compactCredit } from "../gem-photo-credit";

test("[v31-actions] the board order, filtered to what the item offers", () => {
  const out = orderedActions(["share", "add", "officialSite", "save"]);
  console.log(`[v31-actions] ${out.join(",")}`);
  assert.deepEqual(out, ["add", "save", "share", "officialSite"]);
  assert.deepEqual(DETAILS_ACTION_ORDER, ["add", "ask", "book", "tickets", "plan", "save", "share", "officialSite"]);
});

test("[v31-photos] an uncredited photo is not shown; ours needs no credit", () => {
  assert.equal(isPhotoUsable({ url: "https://x/1.jpg" }), false);
  assert.equal(isPhotoUsable({ url: "https://x/1.jpg", author: "A", source: "Wikimedia Commons", licence: "CC BY 4.0" }), true);
  assert.equal(isPhotoUsable({ url: "https://x/1.jpg", creditRequired: false }), true);
  assert.equal(isPhotoUsable({ url: "" }), false);
  const gallery = usablePhotos([
    { url: "u1", author: "A", licence: "CC BY-SA 4.0" },
    { url: "u2" },
    { url: "u3", author: "B", licence: "CC BY 4.0" },
  ]);
  console.log(`[v31-photos] usable=${gallery.length}`);
  assert.deepEqual(gallery.map((p) => p.url), ["u1", "u3"]);
});

test("[v31-photos] a place-photos attribution becomes the author (Q2)", () => {
  const mapped = placePhotoToDetails({
    url: "https://x/1.jpg",
    attribution: "Aiko Tanaka",
    source: "wikimedia",
    licence: "CC BY-SA 4.0",
  });
  assert.equal(mapped.author, "Aiko Tanaka", "attribution is the photographer");
  assert.equal(isPhotoUsable(mapped), true, "so the credit line can render");
  const explicit = placePhotoToDetails({ url: "https://x/1.jpg", author: "Explicit", attribution: "Fallback" });
  assert.equal(explicit.author, "Explicit", "a real author field wins");
  assert.equal(placePhotoToDetails({ url: "https://x/1.jpg" }).author, null, "nothing invented");
  // P5-4: an attribution already labelled "Photo:" loses the label (any case, following spaces).
  assert.equal(
    placePhotoToDetails({ url: "https://x/1.jpg", attribution: "Photo: Aiko Tanaka" }).author,
    "Aiko Tanaka",
  );
  assert.equal(
    placePhotoToDetails({ url: "https://x/1.jpg", attribution: "PHOTO:   Aiko Tanaka" }).author,
    "Aiko Tanaka",
  );
  const labelledAuthor = placePhotoToDetails({ url: "https://x/1.jpg", author: "Photo: Given", attribution: "Photo: Fallback" });
  assert.equal(labelledAuthor.author, "Photo: Given", "an explicit author is left exactly as given");
});

test("[v31-credit] a stored 'Photo: … via …' line renders exactly on the card and in Details", () => {
  // Pontocho, Leon 2026-12-05: the credit is stored as the exact display line, with the file and
  // licence URLs still present so the parser can name the source and the licence.
  const raw =
    "Photo: Smiley.toerist / CC BY-SA 4.0, via Wikimedia Commons. Source: https://commons.wikimedia.org/wiki/File:Backstreet_with_restaurants_on_the_westside_of_the_Kamo_river_in_Kyoto_2.jpg License: https://creativecommons.org/licenses/by-sa/4.0/";
  const parsed = parseStoredCredit(raw);
  assert.equal(parsed?.author, "Smiley.toerist");
  assert.equal(parsed?.source, "Wikimedia Commons");
  assert.equal(parsed?.licence, "CC BY-SA 4.0");
  assert.equal(
    photoCreditLine({ url: "u", ...parsed }),
    "Photo: Smiley.toerist / CC BY-SA 4.0, via Wikimedia Commons",
    "Details shows the stored line",
  );
  const compact = compactCredit(raw)!;
  assert.equal(
    `${compact.who}, ${compact.licence}`,
    "Photo: Smiley.toerist / CC BY-SA 4.0, via Wikimedia Commons",
    "the tile's compact line is the same words",
  );
});

test("[v31-photos] at most eight, cover first", () => {
  const photos = Array.from({ length: 12 }, (_, i) => ({ url: `u${i}`, author: "A", licence: "CC BY-SA 4.0" }));
  const gallery = usablePhotos(photos);
  console.log(`[v31-photos] capped=${gallery.length} first=${gallery[0].url}`);
  assert.equal(gallery.length, 8);
  assert.equal(gallery[0].url, "u0");
});

test("[v31-text] D1 bands: 240 full, 120 short, below none", () => {
  assert.equal(descriptionState("x".repeat(240)), "full");
  assert.equal(descriptionState("x".repeat(120)), "short");
  assert.equal(descriptionState("x".repeat(119)), "none");
  assert.equal(descriptionState(null), "none");
  console.log("[v31-text] bands ok");
});

test("[v31-counter] n of m, and two pinned actions on the phone", () => {
  assert.equal(photoCounter(0, 5), "1 of 5");
  assert.equal(photoCounter(4, 5), "5 of 5");
  const split = splitPinnedActions(orderedActions(["add", "ask", "save", "share"]));
  console.log(`[v31-counter] pinned=${split.pinned.join(",")} more=${split.more.join(",")}`);
  assert.deepEqual(split.pinned, ["add", "ask"]);
  assert.deepEqual(split.more, ["save", "share"]);
});

test("[v31-credit] the credit line carries only what the record has", () => {
  assert.equal(
    photoCreditLine({ url: "u", source: "Wikimedia Commons", licence: "CC BY-SA 4.0", checkedAt: "2026-11-12T00:00:00Z" }),
    "Photo: Wikimedia Commons \u00b7 CC BY-SA 4.0 \u00b7 checked 12 Nov",
  );
  assert.equal(photoCreditLine({ url: "u", source: "Official site" }), "Photo: Official site");
  assert.equal(photoCreditLine(null), "");
});

test("[v31-byline] the expert line, or nothing at all", () => {
  assert.equal(
    authoredByLine({ name: "Aiko", city: "Kyoto" }, "2026-11-12T00:00:00Z"),
    "Written by Aiko, Kyoto local expert \u00b7 reviewed 12 Nov",
  );
  assert.equal(authoredByLine({ name: "Aiko", city: null }), "Written by Aiko");
  assert.equal(authoredByLine(null), "");
});

test("[v31-credit] a credit needs an author AND a licence", () => {
  console.log(`[v31-credit] author_only=${isPhotoUsable({ url: "u", author: "Wikimedia Commons" })}`);
  assert.equal(isPhotoUsable({ url: "u", author: "Wikimedia Commons" }), false);
  assert.equal(isPhotoUsable({ url: "u", licence: "CC BY-SA 4.0" }), false);
  assert.equal(isPhotoUsable({ url: "u", author: "A", licence: "CC BY-SA 4.0" }), true);
  assert.equal(isPhotoUsable({ url: "u", author: "https://x/y", licence: "CC BY-SA 4.0" }), false);
});

test("[v31-credit] parseStoredCredit returns labels, never a URL", () => {
  const parsed = parseStoredCredit(
    "Aiko Tanaka. Source: https://commons.wikimedia.org/wiki/File:x.jpg License: https://creativecommons.org/licenses/by-sa/4.0/",
  );
  console.log(`[v31-credit] parsed=${JSON.stringify(parsed)}`);
  assert.deepEqual(parsed, {
    author: "Aiko Tanaka",
    source: "Wikimedia Commons",
    licence: "CC BY-SA 4.0",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:x.jpg",
    licenceUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  });
  assert.equal(parseStoredCredit("Source: https://commons.wikimedia.org/wiki/File:x.jpg"), null);
  assert.equal(parseStoredCredit(null), null);
});

test("[v31-text] paragraphs: one block per paragraph", () => {
  const blocks = paragraphs("First line.\n\nSecond paragraph here.\n\n\nThird.");
  console.log(`[v31-text] blocks=${blocks.length}`);
  assert.deepEqual(blocks, ["First line.", "Second paragraph here.", "Third."]);
});

test("[v31-place] TYPE · NEIGHBOURHOOD · CITY with missing parts dropped", () => {
  assert.equal(detailsPlaceLine("Temple", "Higashiyama", "Kyoto"), "Temple \u00b7 Higashiyama \u00b7 Kyoto");
  assert.equal(detailsPlaceLine("Temple", null, "Kyoto"), "Temple \u00b7 Kyoto");
  assert.equal(detailsPlaceLine(null, "Higashiyama", "Kyoto"), "Higashiyama \u00b7 Kyoto");
  assert.equal(detailsPlaceLine(null, null, null), "");
  console.log("[v31-place] separators never dangle");
});

test("[v31-gallery] one large, two thumbnails, the rest counted", () => {
  const five = galleryTiles(Array.from({ length: 5 }, (_, i) => ({ url: `u${i}`, creditRequired: false })));
  const eight = galleryTiles(Array.from({ length: 8 }, (_, i) => ({ url: `u${i}`, creditRequired: false })));
  console.log(`[v31-gallery] five=+${five.more} eight=+${eight.more}`);
  assert.equal(five.thumbs.length, 2);
  assert.equal(five.more, 2);
  assert.equal(eight.more, 5);
});

test("[v31-credit] each licence we accept parses to its own label", () => {
  const cases: Array<[string, string]> = [
    ["by/4.0", "CC BY 4.0"],
    ["by/2.5", "CC BY 2.5"],
    ["by/2.0", "CC BY 2.0"],
    ["by-sa/4.0", "CC BY-SA 4.0"],
    ["by-sa/2.5", "CC BY-SA 2.5"],
    ["by-sa/2.0", "CC BY-SA 2.0"],
    ["publicdomain/zero/1.0", "CC0"],
    ["publicdomain/mark/1.0", "Public Domain Mark"],
  ];
  for (const [path, label] of cases) {
    const parsed = parseStoredCredit(
      `Aiko Tanaka. Source: https://commons.wikimedia.org/wiki/File:x.jpg License: https://creativecommons.org/licenses/${path}/`,
    );
    console.log(`[v31-credit] ${path} -> ${parsed?.licence ?? "null"}`);
    assert.equal(parsed?.licence, label);
  }
  // the CC BY 2.0 shrine photo: a licence the old list did not know, so it used to be dropped
  const shrine = parseStoredCredit(
    "Aiko Tanaka. Source: https://commons.wikimedia.org/wiki/File:shrine.jpg License: https://creativecommons.org/licenses/by/2.0/",
  );
  assert.deepEqual(shrine, {
    author: "Aiko Tanaka",
    source: "Wikimedia Commons",
    licence: "CC BY 2.0",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:shrine.jpg",
    licenceUrl: "https://creativecommons.org/licenses/by/2.0/",
  });
});

test("[v31-credit] the finished rendered line, not just the licence", () => {
  // the stored name already carries "/ Wikimedia Commons, CC BY 2.0" - the author stops at the first " / "
  const shrine = parseStoredCredit(
    "Carles Tomás Martí / Wikimedia Commons, CC BY 2.0. Source: https://commons.wikimedia.org/wiki/File:x.jpg License: https://creativecommons.org/licenses/by/2.0/",
  )!;
  // Dec 10: one Commons form, exact — "Photo: {author} / {licence}, via Wikimedia Commons".
  assert.equal(photoCreditLine({ url: "u", ...shrine, checkedAt: null }), "Photo: Carles Tomás Martí / CC BY 2.0, via Wikimedia Commons");

  const plain = parseStoredCredit(
    "Aiko Tanaka. Source: https://commons.wikimedia.org/wiki/File:y.jpg License: https://creativecommons.org/licenses/by-sa/4.0/",
  )!;
  assert.equal(photoCreditLine({ url: "u", ...plain }), "Photo: Aiko Tanaka / CC BY-SA 4.0, via Wikimedia Commons");

  assert.equal(
    photoCreditLine({ url: "u", author: "Aiko", source: "Wikimedia Commons", licence: "CC BY 4.0", checkedAt: "2026-11-12T00:00:00Z" }),
    "Photo: Aiko / CC BY 4.0, via Wikimedia Commons",
  );
  console.log("[v31-credit] finished lines asserted");
});

test("[v31-text] the host's full description wins, the short one is only the fallback", () => {
  assert.equal(serviceDescription({ description: "FULL one.\n\nFULL two.", shortDescription: "SHORT" }), "FULL one.\n\nFULL two.");
  assert.equal(serviceDescription({ description: "   ", shortDescription: "SHORT" }), "SHORT");
  assert.equal(serviceDescription({ description: null, shortDescription: null }), null);
  assert.equal(hostLine("Fixture Tea House"), "Hosted by Fixture Tea House");
  assert.equal(hostLine("   "), "");
  assert.equal(hostLine(null), "");
  console.log("[v31-text] full-first and host line asserted");
});

test("[v31-facts] transport: pickup_included, meet_at_point, and null draws no row", () => {
  const format = (v: string | null | undefined) => (v === "pickup_included" ? "Pickup included \u2014 the provider collects you" : v === "meet_at_point" ? "Meet at the meeting point \u2014 make your own way there" : null);
  assert.deepEqual(transportFact({ transportProvision: "pickup_included", pickupAddress: "Gion tea house, 4F" }, format), {
    value: "Pickup included \u2014 the provider collects you",
    note: "Gion tea house, 4F",
  });
  assert.deepEqual(transportFact({ transportProvision: "meet_at_point", meetingPoint: "Gion corner" }, format), {
    value: "Meet at the meeting point \u2014 make your own way there",
    note: "Gion corner",
  });
  assert.equal(transportFact({ transportProvision: "not_applicable" }, format), null);
  assert.equal(transportFact({ transportProvision: null }, format), null);
  assert.equal(transportFact(null, format), null);
  console.log("[v31-facts] transport row asserted");
});
