/**
 * CMS-1 Launch (ledger `2026-11-04-cms1-launch-screens`), client half.
 *
 *   T3 (client) a stock fallback photo renders its credit on the gem card; a photo with no credit renders none; the hook
 *      drops a fallback photo that came without a credit.
 *   T5 (client) /places is the page's route and /hidden-gems redirects to it; the heading names the city (HELD).
 *   T1/T2/T6 (client) the approve card sends the photo tick; the cover editor sends it; the partner editor reaches the
 *      admin routes.
 *   T7 never-say-baseline.json carries no launch-waitlist.tsx block.
 *
 * Run: npx tsx --test client/src/components/plancard/__tests__/row-cms1.test.tsx
 */
import { describe, it } from "node:test";
import "../../__tests__/node-navigator";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import React from "react";
import { renderToString } from "react-dom/server";
import { GemImageCredit } from "../../city-feed-card";
import { partnerItemsUrl } from "../../admin/PartnerEditorialPanel";

(globalThis as any).React = React;

const ROOT = resolve(import.meta.dirname, "../../../../..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

const WIKI =
  "Asturio Cantabrio / Wikimedia Commons, CC BY-SA 4.0. Source: https://commons.wikimedia.org/wiki/File:Yoshida_Sanso_ac.JPG License: https://creativecommons.org/licenses/by-sa/4.0/";

describe("CMS-1 — client", () => {
  it("T3 the gem card renders a stock photo's credit; no credit, no line", () => {
    const stock = { name: "Jane Doe", source: "Unsplash", licenseUrl: "https://unsplash.com/license", link: "https://unsplash.com/photos/abc" };
    const html = renderToString(<GemImageCredit gem={{ id: "g1" }} photoUrl="https://images.unsplash.com/p" stockCredit={stock} />);
    assert.match(html, /data-testid="gem-stock-credit-g1"/);
    assert.match(html, /href="https:\/\/unsplash.com\/photos\/abc"[^>]*>Jane Doe</);
    assert.match(html, /href="https:\/\/unsplash.com\/license"[^>]*>Unsplash</);
    assert.equal(renderToString(<GemImageCredit gem={{ id: "g2" }} photoUrl="https://images.unsplash.com/p" />), "");
    const stored = renderToString(<GemImageCredit gem={{ id: "g3", imageCredit: WIKI }} photoUrl="https://upload.wikimedia.org/x.jpg" stockCredit={stock} />);
    assert.match(stored, /gem-image-credit-g3/);
    assert.doesNotMatch(stored, /Jane Doe/, "the record's stored credit wins");
    const hook = read("client/src/hooks/use-gem-photo.ts");
    // D1 (Leon, Nov 27 2026): the stock fallback is gone, so there is no stock answer to police.
    assert.equal(hook.includes("/api/media/place-photo"), false, "the hook asks for no stock photo");
    assert.match(hook, /photoUrl: existingImageUrl \?\? null/, "the record image passes through");
  });

  it("T5 /places and /hidden-gems redirect to the city feed", () => {
    const app = read("client/src/App.tsx");
    // G1 (design pass 2026-12-05): the /places pages are gone; both old addresses replace to
    // /discover/location/{city}, or the default city when none is named.
    assert.match(app, /<Route path="\/places\/:city">\s*\{\(params: any\) => <Redirect to=\{`\/discover\/location\/\$\{params\.city\}`\} replace \/>\}/);
    assert.match(app, /<Route path="\/places">\s*<PlacesCityRedirect \/>\s*<\/Route>/);
    assert.match(app, /<Route path="\/hidden-gems">\s*<PlacesCityRedirect \/>\s*<\/Route>/);
    assert.equal(app.includes('import("@/pages/places")'), false, "the page is deleted");
    assert.ok(read("shared/client-routes.generated.ts").includes('"/places"'), "old links still resolve to a route");
    // G5: the server's permanent redirects stay; only the client page was removed.
    assert.match(read("server/routes/seo.routes.ts"), /"\/places",/);
  });

  it("the launch-waitlist page carries none of the five never-say phrases", () => {
    const page = read("client/src/pages/launch-waitlist.tsx");
    for (const phrase of [/\bcrowds?\b/i, /most loved/i, /\bpacked\b/i]) assert.doesNotMatch(page, phrase);
    // The marquee market's name comes from its key (WAIT-1), never a literal.
    assert.ok(page.includes("const marqueeCity = waitlistCityName(launchMarket) ?? launchMarket;"));
    assert.ok(page.includes("description={`Closed days, last entry, timed tickets: plan ${marqueeCity} around the days that don't work. Join the ${marqueeCity} list.`}"));
    assert.ok(page.includes("Closed days, last entry, timed tickets. Most {marqueeCity} plans break on a detail"));
    assert.ok(page.includes("In autumn, small details can sink a Kyoto day:"));
    assert.ok(page.includes("<strong>Some entries are timed.</strong> A few places sell tickets for a set slot, and a missed slot can't be used later."));
    assert.ok(page.includes("Put it together across a few full days and one mistake costs you an afternoon."));
  });

  it("T1/T2/T6 the consoles send the tick and reach the editor routes", () => {
    const approvals = read("client/src/pages/admin/template-approvals.tsx");
    // The approval card's tick and actions moved into the review panel (ready-made builder part 4).
    assert.match(approvals, /<ReadyMadeReviewPanel id=\{l\.id\} onDone=\{rmInvalidate\} \/>/);
    const panel = read("client/src/components/admin/ready-made-review-panel.tsx");
    assert.match(panel, /send\("POST", `\$\{base\}\/approve`, \{ photoRightsTicked: ticked \}\)/);
    assert.match(panel, /data-testid=\{`checkbox-rm-photo-rights-\$\{id\}`\}/);
    const cover = read("client/src/components/backoffice/handle-claim-card.tsx");
    assert.match(cover, /\{ coverImageUrl: next\.trim\(\), photoRightsTicked: coverRightsTicked \}/);
    assert.equal(partnerItemsUrl("hotel_cache", " Kyoto ", ""), "/api/admin/partner-items?table=hotel_cache&city=Kyoto");
    assert.match(read("client/src/pages/admin/affiliate-partners.tsx"), /<TabsContent value="editorial">\s*<PartnerEditorialPanel \/>/);
  });

  it("T7 the waitlist page's baseline allowance is gone", () => {
    const baseline = JSON.parse(read("scripts/never-say-baseline.json"));
    assert.equal(baseline["client/src/pages/launch-waitlist.tsx"], undefined);
  });
});
