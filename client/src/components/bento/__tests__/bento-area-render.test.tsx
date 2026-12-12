/**
 * Batch 4 — the PAGE-LEVEL bento render.
 *
 * Renders the real `BentoArea` the discover-location page uses, with a fixture of 1 expert, 2 gems,
 * 1 ready-made and 1 event, and asserts what a traveler actually sees:
 *   B1 every non-anchor tile draws Add to plan + Book (or Get tickets) + Details;
 *   B2 the event tile's badge is EVENT and no event shows a READY-MADE badge;
 *   B3 Book is never filtered out: the very same action component is used for S, W and F.
 *
 * Run: npx tsx --test client/src/components/bento/__tests__/bento-area-render.test.tsx
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
// tsconfig keeps `jsx: preserve`; under tsx the classic runtime needs React in scope.
(globalThis as any).React = React;
import { BentoArea } from "../BentoArea";
import { BentoCardActions } from "../BentoCardActions";
import { layoutBento } from "../../../lib/bento-spans";
import { prepareBentoGroup } from "../../../lib/bento-group-prep";
import { recruitAnchorCover } from "../../../lib/recruit-anchor-covers";

const expert = {
  kind: "expert",
  id: "expert-aiko",
  data: { id: "expert-aiko", firstName: "Aiko", lastName: "Fixture", bio: "Kyoto-born food guide.", profileImageUrl: "https://example.test/aiko.jpg" },
};
const gem1 = { kind: "loose-gem", id: "gem-1", data: { id: "gem-1", placeName: "Fushimi Inari Torii Tunnel", imageUrl: "https://example.test/torii.jpg", imageAuthor: "Aiko", imageLicense: "CC BY-SA 4.0", imageCredit: "Aiko / Wikimedia Commons, CC BY-SA 4.0. Source: https://example.test/aiko-source License: https://example.test/aiko-licence" } };
const gem2 = { kind: "loose-gem", id: "gem-2", data: { id: "gem-2", placeName: "Tofuku-ji Temple", imageUrl: "https://example.test/tofukuji.jpg", imageAuthor: "Aiko", imageLicense: "CC BY-SA 4.0", imageCredit: "Aiko / Wikimedia Commons, CC BY-SA 4.0. Source: https://example.test/aiko-source License: https://example.test/aiko-licence" } };
const readyMade = { kind: "package", id: "package-1", data: { id: "package-1", title: "Temples and tea in three days", imageUrl: "https://example.test/package.jpg", nights: 3, imageAuthor: "Aiko", imageLicense: "CC BY-SA 4.0", imageCredit: "Aiko / Wikimedia Commons, CC BY-SA 4.0. Source: https://example.test/aiko-source License: https://example.test/aiko-licence" } };
const event = { kind: "event", id: "event-1", data: { id: "event-1", title: "Autumn evenings at Kodai-ji", imageUrl: "https://example.test/kodaiji.jpg", date: "2026-11-01", description: "The temple opens after dark for a week of evening viewing.", imageAuthor: "Aiko", imageLicense: "CC BY-SA 4.0", imageCredit: "Aiko / Wikimedia Commons, CC BY-SA 4.0. Source: https://example.test/aiko-source License: https://example.test/aiko-licence" } };

const fixtures = [expert, gem1, gem2, readyMade, event].map((item) => ({
  item,
  readyMade: item.kind === "package",
  hasPhoto: Boolean((item.data as any).imageUrl),
}));

describe("stored photo credits", () => {
  it("draws the old card's linked credit on every photo tile", () => {
    const html = renderArea();
    assert.match(html, /data-testid="bento-photo-credit-gem-1"/);
    assert.match(html, /Aiko \/ Wikimedia Commons/);
    assert.match(html, /CC BY-SA 4\.0/);
    assert.match(html, /href="https:\/\/example\.test\/aiko-source"/);
    assert.match(html, /href="https:\/\/example\.test\/aiko-licence"/);
    const credits = (html.match(/data-testid="bento-photo-credit-/g) ?? []).length;
    assert.equal(credits, 4, "one credit on every photo tile");
  });
});

function renderArea(): string {
  const placements = layoutBento(fixtures as any);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  qc.setQueryData(["/api/public/signup-mode"], { mode: "open" });
  qc.setQueryData(["/api/auth/user"], null);
  return renderToString(
    <QueryClientProvider client={qc}>
      <Router ssrPath="/discover/location/Kyoto">
        <BentoArea
          area="Fushimi"
          slug="fushimi"
          title="Southern Kyoto"
          count={fixtures.length}
          placements={placements as any}
          actionsFor={(item, kind) => (
            <BentoCardActions item={item} kind={kind} city="Kyoto" areaName="Fushimi" onAdd={() => {}} onDetails={() => {}} />
          )}
        />
      </Router>
    </QueryClientProvider>,
  );
}

/** P5-6c: the Pontocho recruit anchor uses its Unsplash cover, never the gem's Smiley.toerist photo. */
const SMILEY_STEM = "Backstreet_with_restaurants_on_the_westside_of_the_Kamo_river_in_Kyoto_2.jpg";
const PONTOCHO_COVER = "photo-1758781929323-7c1b1dd380cb";
const smileyGem = {
  kind: "loose-gem",
  id: "pontocho-gem",
  data: {
    id: "pontocho-gem",
    placeName: "Pontocho Alley Stroll",
    imageUrl:
      "https://upload.wikimedia.org/wikipedia/commons/7/7f/Backstreet_with_restaurants_on_the_westside_of_the_Kamo_river_in_Kyoto_2.jpg",
    imageAuthor: "Smiley.toerist",
    imageLicense: "CC BY-SA 4.0",
  },
};
const smileyFillers = [gem1, gem2, event].map((item) => ({
  item,
  readyMade: false,
  hasPhoto: Boolean((item.data as any).imageUrl),
}));

function renderAnchor(slug: string): string {
  const placements = layoutBento([{ item: smileyGem, readyMade: false, hasPhoto: true }, ...smileyFillers] as any);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  qc.setQueryData(["/api/public/signup-mode"], { mode: "open" });
  qc.setQueryData(["/api/auth/user"], null);
  return renderToString(
    <QueryClientProvider client={qc}>
      <Router ssrPath="/discover/location/Kyoto">
        <BentoArea
          area="Pontocho"
          slug={slug}
          title="Pontocho"
          count={4}
          placements={placements as any}
          actionsFor={(item, kind) => (
            <BentoCardActions item={item} kind={kind} city="Kyoto" areaName="Pontocho" onAdd={() => {}} onDetails={() => {}} />
          )}
        />
      </Router>
    </QueryClientProvider>,
  );
}

/** Split the rendered grid into one string per placed tile (each tile is one `bento-cell`). */
function tileChunks(html: string): string[] {
  return html.split('<div class="bento-cell"').slice(1);
}

describe("B4 bento area render", () => {
  const html = renderArea();
  const chunks = tileChunks(html);
  const nonAnchor = chunks.filter((chunk) => !chunk.includes('data-bento-container="A"'));
  const eventChunk = chunks.find((chunk) => chunk.includes("Autumn evenings at Kodai-ji")) ?? "";
  const readyChunk = chunks.find((chunk) => chunk.includes("Temples and tea in three days")) ?? "";

  it("B0 places the five fixture tiles (one 2x2 anchor, no dropped tile)", () => {
    assert.equal(chunks.length, 5, "every placement renders — no hole in the grid");
    assert.equal(chunks.filter((chunk) => chunk.includes('data-bento-container="A"')).length, 1);
    assert.equal(nonAnchor.length, 4);
  });

  it("B1 every non-anchor tile draws Add to plan + Book (or Get tickets) + Details", () => {
    for (let index = 0; index < nonAnchor.length; index++) {
      const chunk = nonAnchor[index];
      // Dec 10 2026: a ready-made comes complete, so its tile has Book and Details and no Add to plan.
      if (chunk === readyChunk) assert.doesNotMatch(chunk, /Add to plan/, "the ready-made tile has no Add to plan");
      else assert.match(chunk, /Add to plan/, `tile ${index}: Add to plan`);
      assert.ok(
        /(^|[^a-z])Book([^a-z]|$)/.test(chunk) || chunk.includes("Get tickets"),
        `tile ${index}: Book or Get tickets`,
      );
      assert.match(chunk, /Details/, `tile ${index}: Details`);
    }
    // The two gems and the ready-made say "Book"; the event says "Get tickets".
    assert.equal((html.match(/>Book</g) ?? []).length, 3, "Book on the gems and the ready-made");
    assert.equal((html.match(/>Get tickets</g) ?? []).length, 1, "Get tickets on the event");
  });

  it("B2 the event badge reads EVENT and no event shows READY-MADE", () => {
    assert.ok(eventChunk.length > 0, "the event tile rendered");
    assert.match(eventChunk, /EVENT/);
    assert.doesNotMatch(eventChunk, /READY-MADE/);
    assert.doesNotMatch(eventChunk, />Book</, "an event books through Get tickets");
    // Exactly one READY-MADE badge on the page: the ready-made tile's.
    assert.equal((html.match(/READY-MADE/g) ?? []).length, 1);
    assert.match(readyChunk, /READY-MADE/);
  });

  it("P5 the five-body area ends with the full-width F tile", () => {
    const fChunk = chunks.find((chunk) => chunk.includes('data-bento-container="F"')) ?? "";
    assert.ok(fChunk.length > 0, "the F placement rendered");
    assert.match(fChunk, /--bento-col:1/, "starts at col 1");
    assert.match(fChunk, /--bento-col-span:4/, "spans all four columns");
    assert.match(fChunk, /data-bento-full="true"/, "the tile takes the full treatment");
    assert.match(fChunk, /min-\[1024px\]:w-\[60%\]/, "photo is 60% of the tile at desktop (G7)");
    assert.match(fChunk, /flex-1/, "the text takes the remaining width");
    assert.match(fChunk, /line-clamp-2/, "the F hook clamps to two lines");
    assert.match(fChunk, /data-testid="bento-hook"/, "the F carries a hook");
  });

  it("P5-6c the Pontocho recruit anchor never borrows the Smiley.toerist photo", () => {
    const pontochoAnchor =
      tileChunks(renderAnchor("pontocho")).find((chunk) => chunk.includes('data-bento-container="A"')) ?? "";
    assert.ok(pontochoAnchor.length > 0, "the anchor rendered");
    const pontochoArticle = /<article[^>]*data-testid="bento-anchor"[^>]*>/.exec(pontochoAnchor)?.[0] ?? "";
    assert.match(pontochoArticle, /data-photo="photo"/, "Pontocho shows its cover");
    assert.ok(pontochoArticle.includes(PONTOCHO_COVER), "the Unsplash cover URL is used");
    assert.equal(pontochoArticle.includes(SMILEY_STEM), false, "the gem photo is not borrowed");
    // An area with no own cover uses the plain navy fallback, never the gem photo.
    const otherAnchor =
      tileChunks(renderAnchor("no-cover-area")).find((chunk) => chunk.includes('data-bento-container="A"')) ?? "";
    const otherArticle = /<article[^>]*data-testid="bento-anchor"[^>]*>/.exec(otherAnchor)?.[0] ?? "";
    assert.match(otherArticle, /data-photo="fallback"/);
    assert.equal(otherArticle.includes(SMILEY_STEM), false, "a recruit ad never borrows a place photo");
  });

  it("P5-7 Wikimedia covers use 1920px thumbnails and keep their credits", () => {
    const rows = [
      ["arashiyama", "Hyougushi from Arashiyama, Kyoto", "CC BY-SA 2.0"],
      ["fushimi", "663highland", "CC BY 2.5"],
      ["ginkaku-ji-philosophers-path", "KimonBerlin", "CC BY-SA 2.0"],
      ["kawaramachi-sanjo", "nobu3withfoxy from Iga, Mie, Japan", "CC BY 2.0"],
      ["kurama-kibune", "nagi usano", "CC BY 4.0"],
    ] as const;
    for (const [slug, author, licence] of rows) {
      const cover = recruitAnchorCover(slug);
      assert.ok(cover, `${slug}: cover exists`);
      assert.match(cover!.url, /\/thumb\/.+\/1920px-/, `${slug}: 1920px thumbnail`);
      assert.equal(cover!.creditPrefix, "Photo: ", `${slug}: prefix`);
      assert.equal(cover!.creditAuthor, author, `${slug}: author text`);
      assert.equal(cover!.creditSeparator, " / ", `${slug}: separator`);
      assert.equal(cover!.creditLicence, licence, `${slug}: licence text`);
      assert.equal(cover!.creditSuffix, ", via Wikimedia Commons", `${slug}: suffix`);
      assert.equal(cover!.url.includes("/wikipedia/commons/thumb/"), true, `${slug}: thumb path`);
    }
  });

  it("P5-6c the Pontocho cover credit is linked author + licence", () => {
    const anchor =
      tileChunks(renderAnchor("pontocho")).find((chunk) => chunk.includes('data-bento-container="A"')) ?? "";
    assert.match(anchor, /Thien Nguyen/);
    assert.match(anchor, /href="https:\/\/unsplash\.com\/@th1ennguyen"/);
    assert.match(anchor, /Unsplash License/);
    assert.match(anchor, /href="https:\/\/unsplash\.com\/license"/);
    assert.equal(anchor.includes("Smiley.toerist"), false);
  });

  it("P5-6 six picked covers render with their exact credits and links", () => {
    const covers = [
      ["arashiyama", "Togetsukyo_east_side_view_and_Arashiyama_by_Hyougushi.jpg", "Hyougushi from Arashiyama, Kyoto", "CC BY-SA 2.0", "https://www.flickr.com/photos/hyougushi/", "https://creativecommons.org/licenses/by-sa/2.0"],
      ["fushimi", "Kyoto_Fushimi_Horikawa01s4592.jpg", "663highland", "CC BY 2.5", "https://commons.wikimedia.org/wiki/User:663highland", "https://creativecommons.org/licenses/by/2.5"],
      ["ginkaku-ji-philosophers-path", "Path_of_Philosophy_%283613021118%29.jpg", "KimonBerlin", "CC BY-SA 2.0", "https://www.flickr.com/people/81943113@N00", "https://creativecommons.org/licenses/by-sa/2.0"],
      ["higashiyama", "photo-1780761424314-ba31d4cef72f", "EMANUELE Ricciardi", "Unsplash", "https://unsplash.com/@manuricc2_kl", "https://unsplash.com/license"],
      ["kawaramachi-sanjo", "Sanjo_Ohashi_%2822402221530%29.jpg", "nobu3withfoxy from Iga, Mie, Japan", "CC BY 2.0", "https://www.flickr.com/people/62164829@N03", "https://creativecommons.org/licenses/by/2.0"],
      ["kurama-kibune", "Kurama_Temple_%2855081975762%29.jpg", "nagi usano", "CC BY 4.0", "https://www.flickr.com/people/cafetricot/", "https://creativecommons.org/licenses/by/4.0"],
    ] as const;
    for (const [slug, image, author, licence, authorUrl, licenceUrl] of covers) {
      const anchor = tileChunks(renderAnchor(slug)).find((chunk) => chunk.includes('data-bento-container="A"')) ?? "";
      assert.ok(anchor.includes(image), `${slug}: image`);
      assert.ok(anchor.includes(author), `${slug}: author`);
      assert.ok(anchor.includes(licence), `${slug}: licence`);
      assert.ok(anchor.includes(authorUrl), `${slug}: author link`);
      assert.ok(anchor.includes(licenceUrl), `${slug}: licence link`);
      assert.equal(new RegExp(`<img[^>]+${SMILEY_STEM}`).test(anchor), false, `${slug}: no borrowed place photo`);
      assert.equal(anchor.includes('data-photo-donor="true"'), false, `${slug}: no donor`);
    }
  });

  it("A a no-expert area has an empty recruit anchor and one tile per organic item", () => {
    const items = [gem1, gem2, event];
    const tagged = items.map((item, order) => ({ item, order }));
    const prep = prepareBentoGroup(tagged as any, { name: "Pontocho", slug: "pontocho", gems: [gem1, gem2] }, "Kyoto");
    assert.ok(prep);
    assert.equal(prep!.layoutItems[0].item, null, "the recruit anchor has no item");
    assert.deepEqual(prep!.layoutItems.slice(1).map((t) => t.item.id), items.map((i) => i.id));
    const placements = layoutBento(prep!.layoutItems as any);
    assert.equal(placements[0].container, "A");
    assert.equal(placements[0].item, null);
    assert.equal(placements.filter((p) => p.container !== "A").length, items.length);
  });

  it("A a recruit ad never borrows a place photo, so the place keeps its own image", () => {
    const items = [gem1, gem2, event];
    const tagged = items.map((item, order) => ({ item, order }));
    const prep = prepareBentoGroup(tagged as any, { name: "Arashiyama", slug: "no-cover-area", gems: [gem1, gem2] }, "Kyoto")!;
    const placements = layoutBento(prep.layoutItems as any);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
    qc.setQueryData(["/api/public/signup-mode"], { mode: "open" });
    qc.setQueryData(["/api/auth/user"], null);
    const html = renderToString(
      <QueryClientProvider client={qc}>
        <Router ssrPath="/discover/location/Kyoto">
          <BentoArea
            area="Arashiyama"
            slug="no-cover-area"
            title="Arashiyama"
            count={items.length}
            placements={placements as any}
            actionsFor={(item, kind) => (
              <BentoCardActions item={item} kind={kind} city="Kyoto" areaName="Arashiyama" onAdd={() => {}} onDetails={() => {}} />
            )}
          />
        </Router>
      </QueryClientProvider>,
    );
    assert.equal((html.match(/<img[^>]+src="https:\/\/example\.test\/torii\.jpg"/g) ?? []).length, 1);
    assert.equal(html.includes('data-photo-donor="true"'), false);
    assert.match(html, /data-testid="bento-anchor"[\s\S]{0,200}data-photo="fallback"/);
  });

  it("B3 Book is drawn by the shared three-slot row, not by the engine's mode filter", () => {
    assert.match(html, /data-testid="bento-book-gem-1"/);
    assert.match(html, /data-testid="bento-book-gem-2"/);
    assert.match(html, /data-testid="bento-book-package-1"/);
    assert.match(html, /data-testid="bento-event-tickets-event-1"/);
  });
});
