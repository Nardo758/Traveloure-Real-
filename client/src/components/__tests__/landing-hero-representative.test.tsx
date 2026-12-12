/**
 * Landing hero — the curated billboard and the "Where do you want to begin?" pills (landing
 * reorder, ledger `2026-09-28-landing-reorder`, items 1 and 5).
 *
 * B1 CURATED CASE: the billboard's data file never reads `users` or `provider_services`, and never
 *    says "Demo" (narrowed to the curated case by follow-up 4 — the override reads a live listing).
 * B2 every rendered tile carries a credit resolved from ATTRIBUTION.json; a photo with no entry is
 *    not rendered at all.
 * B3 a tile shows no expert name, price, "Plan with" or avatar — "Representative photo · <market>".
 * B4 the hero no longer paints billboard images from the live payload (provider_services legs).
 * B6 Start this plan opens a new plan with the tile's seeded occasion and market, as door "billboard".
 * B5 a byline-gated expert takes the tile: the initial appears, and only then.
 * P1 the pill set is exactly the old eight-tile set — no destination lost.
 *    (LEGACY-1, Dec 8 2026: Destinations left the nav's BROWSE section, so the derived set is seven.)
 * W1 the Wanted strip still renders from the live payload, and is omitted when coverage is unknown.
 *
 * Run: npx tsx --test client/src/components/__tests__/landing-hero-representative.test.tsx
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToString } from "react-dom/server";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expertAvailabilityUrl } from "@/lib/expert-availability";
import { LandingHeroContent, billboardOverridePlanSource, billboardPlanSource, heroBeginRows, resolveBillboardTiles } from "../landing/landing-hero";
import type { BillboardMarketSelection, BillboardOverride } from "@shared/landing-billboard-override";
import { BILLBOARD_TILES, type PhotoAttribution } from "@shared/landing-billboard";
import type { LandingHeroPayload } from "@shared/landing-hero";

(globalThis as any).React = React;

const ROOT = process.cwd();
const ATTRIBUTION: PhotoAttribution[] = JSON.parse(
  fs.readFileSync(path.join(ROOT, "client/public/images/landing/ATTRIBUTION.json"), "utf8"),
);

const PAYLOAD = {
  city: "Goa",
  trend: 100,
  crowd: "moderate",
  anchorExpert: { name: "Demo Expert", handle: "demo", fromPriceCents: 4500, imageUrl: "/fixture/expert.jpg" } as any,
  gem: { name: "Tito’s Lane", score: 85, imageUrl: "/fixture/gem.jpg" },
  service: { name: "Demo Tour", priceCents: 1200, imageUrl: "/fixture/service.jpg" } as any,
  wanted: [
    { title: "Local City Itinerary", city: "Goa" },
    { title: "Event Photographer", city: "Goa" },
  ],
} satisfies LandingHeroPayload;

function render(
  payload: LandingHeroPayload | null,
  overrides: BillboardOverride[] = [],
  marketSelection?: BillboardMarketSelection,
): string {
  // SH-1 item 11: the hero's "Browse local experts" reads the any-market availability answer, so the
  // render needs a query client; the answer is seeded yes, as the hero rendered before.
  const queryClient = new QueryClient();
  queryClient.setQueryData([expertAvailabilityUrl("any")], { available: true });
  // COPY-1 row 6a: the third slot's "Book on Traveloure" label shows in open mode only; these pins are open mode.
  queryClient.setQueryData(["/api/public/signup-mode"], { mode: "open", launchMarketSlug: "kyoto" });
  return renderToString(
    <QueryClientProvider client={queryClient}>
      <Router ssrPath="/">
        <LandingHeroContent hero={payload} onPlanTrip={() => {}} overrides={overrides} marketSelection={marketSelection} />
      </Router>
    </QueryClientProvider>,
  ).replace(/<!--.*?-->/g, "");
}

describe("landing hero billboard", () => {
  it("B0 the weekend hero line is the approved Dec 9 wording", () => {
    assert.equal(BILLBOARD_TILES.find((t) => t.key === "weekend-away")!.headline, "Two days in Kyoto, walked with a local expert");
  });

  it("B1 the billboard data never comes from users or provider_services, and never says Demo", () => {
    const src = fs.readFileSync(path.join(ROOT, "shared/landing-billboard.ts"), "utf8");
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(code, /from\s+["'][^"']*schema["']/, "the billboard imports no table");
    assert.doesNotMatch(code, /\busers\b|providerServices|provider_services/, "no users / provider_services read");
    assert.doesNotMatch(src, /Demo/, "no demo listing");
    for (const tile of BILLBOARD_TILES) {
      assert.match(tile.imagePath, /^\/images\/landing\/[\w-]+\.jpg$/, `${tile.key} uses a repo photo`);
      assert.doesNotMatch(JSON.stringify(tile), /Demo|\$\d|Plan with/);
    }
  });

  it("B2 every tile renders with a credit from ATTRIBUTION.json; an uncredited photo is not used", () => {
    const tiles = resolveBillboardTiles(ATTRIBUTION);
    assert.equal(tiles.length, BILLBOARD_TILES.length, "every curated tile has an ATTRIBUTION.json entry");
    const html = render(PAYLOAD);
    for (const tile of tiles) {
      const entry = ATTRIBUTION.find((a) => tile.imagePath.endsWith(a.file))!;
      assert.ok(html.includes(`data-testid="hero-billboard-${tile.key}"`), `${tile.key} renders`);
      assert.ok(html.includes(`Photo: ${entry.creator} · Pexels`), `${tile.key} is credited to ${entry.creator}`);
    }
    // A photo with no entry is dropped, not rendered uncredited.
    const withoutOne = ATTRIBUTION.filter((a) => a.file !== "hero-fushimi-inari.jpg");
    assert.deepEqual(
      resolveBillboardTiles(withoutOne).map((t) => t.key),
      BILLBOARD_TILES.filter((t) => !t.imagePath.endsWith("hero-fushimi-inari.jpg")).map((t) => t.key),
    );
  });

  it("B3 a curated tile names no expert, price or avatar — it says it is a representative photo", () => {
    const html = render(PAYLOAD);
    assert.ok(html.includes("Representative photo · Kyoto"));
    for (const tile of BILLBOARD_TILES) {
      assert.ok(html.includes(tile.headline), `${tile.key} retains its original headline`);
      for (const line of tile.lines) assert.ok(!html.includes(line), `${tile.key} has no extra itinerary/details in the compact template`);
      const actionTag = html.match(new RegExp(`<a[^>]+data-testid="hero-billboard-start-${tile.key}"[^>]*>Start a plan</a>`));
      assert.ok(actionTag, `${tile.key} has one planning action`);
      assert.ok(html.includes(tile.imagePath), `${tile.key} retains its credited photo`);
      assert.ok(html.includes(`hero-billboard-label-${tile.key}`), `${tile.key} has its slot label`);
    }
    assert.ok(html.includes("LOCAL EXPERT · KYOTO"));
    assert.ok(!html.includes("HIDDEN GEM"), "SH-1 item 1: no hidden-gem claim on the gem slot");
    assert.ok(html.includes("BOOK ON TRAVELOURE"));
    assert.ok(!html.includes("<details"), "no expandable details on the template");
    const startButtons = html.match(/<a[^>]+data-testid="hero-billboard-start-[^"]+"[^>]*>/g) ?? [];
    assert.equal(startButtons.length, 3, "one planning action per curated tile");
    for (const tag of startButtons) assert.ok(tag.includes("background:var(--coral-fill)"), "each curated plan action uses the compact primary treatment");
    assert.ok(!html.includes("Plan with"));
    assert.ok(!html.includes("from $"));
    assert.ok(!html.includes('data-testid="hero-billboard-price-'));
    assert.ok(!html.includes('data-testid="hero-billboard-gem-score-'));
    assert.ok(!html.includes('data-testid="hero-billboard-view-listing-'));
    assert.ok(!html.includes("Demo"));
    assert.ok(!html.includes('data-testid="hero-billboard-expert-'), "no initial without a real expert");
  });

  it("B4 a curated tile paints no image from the live payload, and its code reads no listing", () => {
    const html = render(PAYLOAD);
    for (const url of ["/fixture/expert.jpg", "/fixture/gem.jpg", "/fixture/service.jpg"]) {
      assert.ok(!html.includes(url), `${url} must not be painted`);
    }
    const src = fs.readFileSync(path.join(ROOT, "client/src/components/landing/landing-hero.tsx"), "utf8");
    // The live hero payload's old billboard legs are never read, by either tile.
    assert.doesNotMatch(src, /anchorExpert|hero\?\.gem|hero\?\.service/, "no live billboard leg is read");
    // Narrowed to the curated case: the curated tile's own code names no listing, price or expert.
    const start = src.indexOf("function CuratedTileCard(");
    const end = src.indexOf(" * An OVERRIDDEN tile");
    assert.ok(start > 0 && end > start, "the curated and override tiles are separate components");
    assert.doesNotMatch(src.slice(start, end), /listing|price|handle|imageUrl|override/i, "a curated tile reads no listing data");
  });

  const OVERRIDE: BillboardOverride = {
    tileKey: "early-start",
    marketKey: "kyoto",
    handle: "aiko",
    roleLabel: "Local expert",
    listing: {
      id: "svc-1",
      title: "Dawn at Fushimi Inari with Aiko",
      lines: ["Up the mountain before the tour buses, with tea after."],
      price: "120",
      priceType: "fixed",
      pricingUnit: null,
      showPrice: true,
      imageUrl: "/fixture/listing.jpg",
    },
  };

  it("B5 an override renders the expert's live listing on THAT tile; the rest stay curated", () => {
    const html = render(PAYLOAD, [OVERRIDE]);
    // Tiles render in order weekend-away, early-start, date-night: the early-start tile's markup is
    // everything from its own wrapper to the next tile's.
    const from = html.indexOf('data-testid="hero-billboard-early-start"');
    const to = html.indexOf('data-testid="hero-billboard-date-night"');
    assert.ok(from > 0 && to > from);
    const tileHtml = html.slice(from, to);
    assert.ok(tileHtml.includes('data-override="listing"'));
    assert.ok(tileHtml.includes("LOCAL EXPERT · KYOTO"));
    assert.ok(tileHtml.includes("Dawn at Fushimi Inari with Aiko"));
    assert.ok(!tileHtml.includes("Up the mountain before the tour buses, with tea after."), "real cards keep the screenshot's compact title-and-action format");
    assert.ok(tileHtml.includes("Plan with @aiko"));
    const planButton = tileHtml.slice(tileHtml.indexOf('data-testid="hero-billboard-plan-with-early-start"'), tileHtml.indexOf("</button>"));
    assert.ok(planButton.includes("$120"), "the storefront-derived price appears in the Plan with action");
    assert.ok(tileHtml.includes('href="/s/aiko"'), "View listing goes to the storefront");
    assert.ok(tileHtml.includes("/fixture/listing.jpg"), "the listing's own photo");
    assert.ok(!tileHtml.includes("Photo: "), "the owner's own photo carries no third-party credit");
    assert.ok(!tileHtml.includes("Demo"));
    // Per tile: the other Kyoto tiles are still curated and still credited.
    assert.ok(html.includes('data-testid="hero-billboard-weekend-away"'));
    assert.equal((html.match(/Representative photo · Kyoto/g) ?? []).length, 2);
    // No listing photo ⇒ the tile keeps its repo photo AND that photo's credit.
    const noPhoto = render(PAYLOAD, [{ ...OVERRIDE, listing: { ...OVERRIDE.listing, imageUrl: null } }]);
    assert.ok(noPhoto.includes('data-testid="hero-billboard-credit-early-start"'));
    assert.ok(noPhoto.includes("Representative photo · Kyoto"), "credited fallback photos retain their truthful market label");
    // A listing that hides its price shows none.
    const hidden = render(PAYLOAD, [{ ...OVERRIDE, listing: { ...OVERRIDE.listing, showPrice: false } }]);
    assert.ok(!hidden.includes('data-testid="hero-billboard-price-early-start"'));
  });

  const DISPATCH_OVERRIDE: BillboardOverride = {
    ...OVERRIDE,
    tileKey: "weekend-away",
    listing: { ...OVERRIDE.listing, title: "Dispatch slot one listing" },
  };
  const DISPATCH: BillboardMarketSelection = {
    market: { key: "kyoto", cityName: "Kyoto" },
    constraint: "kyoto-curated-photos",
    slots: [
      { slot: 1, marketKey: "kyoto", override: DISPATCH_OVERRIDE },
      {
        slot: 2,
        marketKey: "kyoto",
        handle: "hana",
        gem: {
          id: "gem-1",
          name: "Tito’s Lane",
          score: 87,
          image: { url: "/fixture/gem-attributed.jpg", attribution: "Mina Sato" },
        },
      },
      {
        slot: 3,
        marketKey: "kyoto",
        handle: "ren",
        listing: {
          id: "service/with space",
          title: "Tea ceremony in a machiya",
          lines: ["A quiet afternoon with a local host."],
          price: "145",
          priceType: "fixed",
          pricingUnit: null,
          showPrice: true,
          imageUrl: "/fixture/bookable-listing.jpg",
        },
        nextOpenSlot: { date: "2027-03-18", startTime: "10:30" },
      },
    ],
  };

  it("renders the complete three-slot dispatch from each slot's own data", () => {
    const html = render(PAYLOAD, [OVERRIDE], DISPATCH);
    for (const action of ["hero-billboard-plan-gem-early-start", "hero-billboard-book-date-night"]) {
      const actionTag = html.match(new RegExp(`<[^>]+data-testid="${action}"[^>]*>`))?.[0];
      assert.ok(actionTag, `${action} renders`);
      assert.ok(actionTag.includes("background:var(--coral-fill)"), `${action} matches the primary expert action`);
    }
    assert.ok(html.includes("LOCAL EXPERT · KYOTO"));
    assert.ok(html.includes("Plan with @aiko"));
    assert.ok(html.includes('href="/s/aiko"'));
    assert.ok(!html.includes("HIDDEN GEM"), "SH-1 item 1: no hidden-gem claim on the gem slot");
    assert.ok(html.includes("Tito’s Lane"));
    assert.ok(!html.includes('aria-label="Score 87"'), "SH-1 item 1: the gem slot shows no score");
    assert.ok(!html.includes('data-testid="hero-billboard-gem-score-'));
    assert.ok(html.includes("Plan around this gem"));
    assert.ok(html.includes("/fixture/gem-attributed.jpg"));
    assert.ok(html.includes("Photo: Mina Sato"));
    assert.ok(html.includes("BOOK ON TRAVELOURE"));
    assert.ok(html.includes("Tea ceremony in a machiya"));
    assert.ok(html.includes("$145"));
    assert.ok(html.indexOf('data-testid="hero-billboard-price-date-night"') < html.indexOf("Tea ceremony in a machiya"), "the bookable price is a top-right badge");
    // CAP-2 Phase 3 (sanctioned edit): the listing's Book is PlanActions' "Check availability" (its booking mode is the
    // detail page's to decide).
    assert.ok(html.includes("Check availability"));
    assert.ok(!html.includes("A quiet afternoon with a local host."), "live cards keep the screenshot's compact label-title-action hierarchy");
    assert.ok(html.includes("/fixture/bookable-listing.jpg"));
    assert.ok(html.includes('href="/services/service%2Fwith%20space"'));
    assert.ok(!html.includes("Dawn at Fushimi Inari with Aiko"), "legacy overrides don't replace dispatched slots");

    const dispatchGem = DISPATCH.slots[1];
    if (dispatchGem.slot !== 2) throw new Error("Expected the second dispatch slot to be a gem.");
    const uncreditedGem = {
      ...DISPATCH,
      slots: [DISPATCH.slots[0], { ...dispatchGem, gem: { ...dispatchGem.gem, image: undefined } }, DISPATCH.slots[2]],
    };
    const fallbackPhotoHtml = render(PAYLOAD, [], uncreditedGem);
    assert.ok(!fallbackPhotoHtml.includes("/fixture/gem-attributed.jpg"));
    assert.ok(fallbackPhotoHtml.includes('data-testid="hero-billboard-credit-early-start"'));
  });

  it("falls back independently for empty slots in an anchored dispatch", () => {
    const selection: BillboardMarketSelection = {
      market: DISPATCH.market,
      constraint: DISPATCH.constraint,
      slots: [DISPATCH.slots[0]],
    };
    const html = render(PAYLOAD, [], selection);
    assert.ok(html.includes("LOCAL EXPERT · KYOTO"));
    assert.ok(html.includes('data-testid="hero-billboard-weekend-away"'));
    assert.ok(html.includes('data-testid="hero-billboard-early-start"'));
    assert.ok(html.includes('data-testid="hero-billboard-date-night"'));
    assert.equal((html.match(/Representative photo · Kyoto/g) ?? []).length, 2);
    assert.ok(html.includes('data-testid="hero-billboard-label-early-start">KYOTO'), "SH-1 item 1: the gem slot's eyebrow is its city");
    assert.ok(html.includes('data-testid="hero-billboard-label-date-night">BOOK ON TRAVELOURE'));
    assert.equal((html.match(/data-testid="hero-billboard-start-[^"]+"[^>]*>Start a plan<\/a>/g) ?? []).length, 2);
    assert.ok(!html.includes("Plan details"));
  });

  /** The HTML of one tile: the balanced <div> carrying data-testid="hero-billboard-<key>". */
  function tileHtml(html: string, key: string): string {
    const open = html.indexOf(`data-testid="hero-billboard-${key}"`);
    assert.ok(open > 0, `tile ${key} renders`);
    const start = html.lastIndexOf("<div", open);
    let depth = 0;
    const re = /<div\b|<\/div>/g;
    re.lastIndex = start;
    for (let m = re.exec(html); m; m = re.exec(html)) {
      depth += m[0] === "</div>" ? -1 : 1;
      if (depth === 0) return html.slice(start, m.index + 6);
    }
    throw new Error(`tile ${key} never closes`);
  }
  /** The visible text of every action (button or link) on a tile, excluding its photo credit. */
  function actions(tile: string): string[] {
    const out: string[] = [];
    for (const m of Array.from(tile.matchAll(/<(button|a)\b([^>]*)>([\s\S]*?)<\/\1>/g))) {
      if (/data-testid="hero-billboard-credit-/.test(m[2])) continue;
      out.push(m[3].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim());
    }
    return out;
  }
  /** The top-right badge's text, or null when the tile has none. */
  function badge(tile: string): string | null {
    const m = tile.match(/<span[^>]*class="absolute right-2\.5 top-2\.5[^"]*"[^>]*>([\s\S]*?)<\/span>/);
    return m ? m[1].replace(/<[^>]+>/g, "").trim() : null;
  }

  it("R1 each REAL card shows exactly its own buttons and badge (dispatch fixture)", () => {
    const html = render(PAYLOAD, [OVERRIDE], DISPATCH);
    const [one, two, three] = BILLBOARD_TILES.map((t) => tileHtml(html, t.key));
    assert.deepEqual(actions(one), ["Plan with @aiko · $120", "View listing"], "expert: plan (coral, with price) + view listing");
    assert.equal(badge(one), null, "the expert card carries no badge");
    assert.ok(one.includes("LOCAL EXPERT · KYOTO"));
    assert.deepEqual(actions(two), ["Plan around this gem"], "gem: one action");
    assert.equal(badge(two), null, "SH-1 item 1: the gem card carries no score");
    assert.ok(!two.includes("HIDDEN GEM") && two.includes("KYOTO"), "SH-1 item 1: the gem slot's eyebrow is its city");
    // CAP-2 Phase 3 (sanctioned edit): the listing's one action is PlanActions' Book, "Check availability".
    assert.deepEqual(actions(three), ["Check availability"], "listing: one action");
    assert.equal(badge(three), "$145", "listing: its own price, top right");
    assert.ok(three.includes("BOOK ON TRAVELOURE"));
    assert.ok(three.includes('href="/services/service%2Fwith%20space"'), "the Book goes to the listing's own booking path");
    for (const tile of [one, two, three]) assert.ok(!tile.includes("Start this plan"), "a real card never offers the curated action");
    // The listing's and the gem's own photos: no representative label, no repo credit.
    assert.ok(!one.includes("Representative photo") && !one.includes("hero-billboard-credit-"), "expert card on its listing's own photo");
    assert.ok(!three.includes("Representative photo") && !three.includes("hero-billboard-credit-"), "listing card on its own photo");
    assert.ok(two.includes("Photo: Mina Sato") && !two.includes("Representative photo"), "gem card credits the gem's own photo");
  });

  it("R2 each CURATED card shows only Start this plan — no handle, price, score or second action", () => {
    const html = render(PAYLOAD, [], undefined);
    for (const t of BILLBOARD_TILES) {
      const tile = tileHtml(html, t.key);
      assert.deepEqual(actions(tile), ["Start a plan"], `${t.key}: exactly one action`);
      assert.equal(badge(tile), null, `${t.key}: no badge`);
      assert.ok(!/@\w/.test(tile.replace(/<[^>]+>/g, "")), `${t.key}: no handle`);
      assert.ok(!/\$\d/.test(tile.replace(/<[^>]+>/g, "")), `${t.key}: no price`);
      assert.ok(tile.includes("Representative photo · Kyoto"), `${t.key}: says the photo is representative`);
      assert.ok(tile.includes(`hero-billboard-credit-${t.key}`), `${t.key}: credits its photo`);
    }
  });

  it("uses credited curated cards when dispatch has no anchored market", () => {
    const selection: BillboardMarketSelection = {
      market: null,
      constraint: DISPATCH.constraint,
      slots: DISPATCH.slots,
    };
    const html = render(PAYLOAD, [OVERRIDE], selection);
    assert.equal((html.match(/Representative photo · Kyoto/g) ?? []).length, 3);
    assert.ok(html.includes("LOCAL EXPERT · KYOTO"));
    assert.ok(!html.includes("HIDDEN GEM"), "SH-1 item 1: no hidden-gem claim on the gem slot");
    assert.ok(html.includes("BOOK ON TRAVELOURE"));
    assert.equal((html.match(/data-testid="hero-billboard-start-[^"]+"[^>]*>Start a plan<\/a>/g) ?? []).length, 3);
    assert.ok(!html.includes("Plan with"));
  });
});

const OVERRIDE_FOR_SOURCE: BillboardOverride = {
  tileKey: "early-start",
  marketKey: "kyoto",
  handle: "aiko",
  roleLabel: "Local expert",
  listing: { id: "x", title: "T", lines: [], price: null, priceType: null, pricingUnit: null, showPrice: true, imageUrl: null },
};

describe("billboard doors", () => {
  it("B6 each tile's planning action opens a NEW plan with its seeded occasion and market pre-set", () => {
    for (const tile of BILLBOARD_TILES) {
      const source = billboardPlanSource(tile);
      assert.ok(source, `${tile.key} resolves to a market`);
      assert.equal(source!.door, "billboard", "the billboard names its funnel door");
      assert.equal(source!.experienceSlug, tile.occasionSlug);
      assert.equal(source!.city, "Kyoto");
      assert.equal(source!.country, "Japan");
      assert.equal(source!.tripId, undefined, "a new plan, never an existing one");
    }
  });

  it("B6b Plan with @handle opens a new plan, finished with that expert, as door billboard", () => {
    const tile = BILLBOARD_TILES.find((t) => t.key === "early-start")!;
    const source = billboardOverridePlanSource(tile, OVERRIDE_FOR_SOURCE)!;
    assert.equal(source.door, "billboard");
    assert.equal(source.experienceSlug, tile.occasionSlug);
    assert.equal(source.city, "Kyoto");
    assert.equal(source.branch, "local", "finished as plan-with-a-local, which mints the slip first");
    assert.deepEqual(source.returnTo, { kind: "expert", handle: "aiko" }, "returned to that expert by handle");
    assert.equal(source.tripId, undefined, "a new plan");
  });

  it("B7 every occasion a landing door pre-sets is a seeded slug (billboard tiles and Plan around it's show)", () => {
    const seed = fs.readFileSync(path.join(ROOT, "server/seeds/experience-template-tabs.seed.ts"), "utf8");
    for (const slug of Array.from(new Set([...BILLBOARD_TILES.map((t) => t.occasionSlug), "show"]))) {
      assert.match(seed, new RegExp(`slug: "${slug}"`), `"${slug}" must be seeded`);
    }
  });
});

describe("hero pills", () => {
  it("P1 the pill set equals the old eight-tile set — no destination lost", () => {
    const rows = heroBeginRows();
    assert.deepEqual(rows.map((r) => r.key), ["browse", "findHelp"]);
    assert.deepEqual(
      rows.flatMap((r) => r.items.map((i) => i.href)),
      // LEGACY-1 (Dec 8 2026) retired Destinations from the nav's BROWSE section; the pills derive from it.
      [
        "/events",
        "/ready-made",
        "/services",
        "/providers",
        "/experts?role=local_expert",
        "/experts?role=travel_expert",
        "/experts?role=event_planner",
      ],
    );
    const html = render(PAYLOAD);
    assert.ok(html.includes("Where do you want to begin?"));
    for (const item of rows.flatMap((r) => r.items)) {
      // The Destinations pill opens the default city feed (the city grid is gone, 2026-12-11); the others keep their own address.
      if (item.defaultCity) {
        const pill = html.match(/<a\b[^>]*data-testid="hero-pill-destinations"[^>]*>/)?.[0] ?? "";
        assert.match(pill, /href="\/discover\/location\/[a-z-]+"/, "Destinations opens a city feed");
        continue;
      }
      assert.ok(html.includes(`href="${item.href.replace(/&/g, "&amp;")}"`), `${item.href} is a pill`);
    }
    assert.ok(!html.includes('href="/destinations"'), "no pill opens the old grid");
  });
});

describe("hero wanted strip (unchanged)", () => {
  it("W1 renders from the live payload and is omitted when coverage is unknown", () => {
    const html = render(PAYLOAD);
    assert.ok(html.includes("Wanted in Goa"));
    assert.ok(html.includes('href="/earn"'));
    assert.ok(!render({ ...PAYLOAD, wanted: null }).includes('data-testid="hero-tile-wanted"'));
  });
});
