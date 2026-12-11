/**
 * D2/D5/D6 (design pass 2026-12-05): a Destinations entry lands on the default city feed.
 *
 *   D6  the header group, its Destinations item and the footer item render
 *       "/discover/location/kyoto" with today's settings; both rail tabs do too;
 *   D5  a city feed lights Marketplace;
 *   D2  the pure resolver's four steps.
 *
 * Run: npx tsx --test client/src/lib/__tests__/nav-destinations-default.test.tsx
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import React from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { LIVE_MARKETS_ROUTE } from "@shared/live-markets";
import { defaultCitySlug } from "@shared/ticker";
import { useDefaultCityPath } from "../signup-mode";
import { activeNavGroupName, footerSectionsConfig, navEntryHref, navGroupsConfig } from "../nav-config";

(globalThis as any).React = React;
const ROOT = resolve(import.meta.dirname, "../../../..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

function DefaultCityProbe() {
  const path = useDefaultCityPath();
  return <span data-testid="default-city">{path}</span>;
}

function renderProbe(settings: unknown): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  qc.setQueryData([LIVE_MARKETS_ROUTE], settings);
  return renderToString(
    <QueryClientProvider client={qc}>
      <Router ssrPath="/">
        <DefaultCityProbe />
      </Router>
    </QueryClientProvider>,
  );
}

const FEED = "/discover/location/kyoto";

describe("D2/D5/D6 destinations land on the default city feed", () => {
  it("D2 the pure resolver: live > beta > marquee > kyoto", () => {
    assert.equal(defaultCitySlug({ launch: null, live: [], beta: ["kyoto"], dates: {} }), "kyoto", "today: beta kyoto");
    assert.equal(defaultCitySlug({ launch: null, live: ["porto"], beta: ["kyoto"], dates: {} }), "porto", "live wins");
    assert.equal(defaultCitySlug({ launch: "goa", live: [], beta: [], dates: {} }), "goa", "marquee next");
    assert.equal(defaultCitySlug({ launch: null, live: [], beta: [], dates: {} }), "kyoto", "last resort");
  });

  it("D2 the hook answers with today's settings, and never an empty path", () => {
    assert.match(renderProbe({ marketKeys: ["kyoto"], live: [], launch: null }), new RegExp(FEED));
    assert.match(renderProbe({ marketKeys: [], live: ["porto"], launch: null }), /\/discover\/location\/porto/);
    assert.match(renderProbe({}), new RegExp(FEED), "before/without settings: kyoto, never empty");
  });

  it("D6 the three config entries carry the flag and resolve to the feed", () => {
    const marketplace = navGroupsConfig.find((group) => group.name === "Marketplace")!;
    assert.equal(marketplace.defaultCity, true, "group trigger");
    const leaf = marketplace.sections!.flatMap((s) => s.items).find((item) => item.name === "Destinations")!;
    assert.equal(leaf.defaultCity, true, "dropdown item");
    const footer = footerSectionsConfig
      .flatMap((section) => section.links)
      .find((link) => "href" in link && link.href === "/destinations")!;
    assert.equal("defaultCity" in footer && footer.defaultCity, true, "footer item");

    for (const entry of [
      { href: marketplace.href!, defaultCity: marketplace.defaultCity },
      { href: leaf.href, defaultCity: leaf.defaultCity },
      { href: "/destinations", defaultCity: "defaultCity" in footer ? footer.defaultCity : false },
    ]) {
      assert.equal(navEntryHref(entry.href, entry.defaultCity, FEED), FEED);
    }
    assert.equal(navEntryHref("/services", undefined, FEED), "/services", "an unflagged entry keeps its href");
  });

  it("D6 the layout, both rail tabs and the feed header use the resolved path", () => {
    const layout = read("client/src/components/layout.tsx");
    assert.match(layout, /useDefaultCityPath\(\)/);
    assert.match(layout, /navEntryHref\(/);
    const discover = read("client/src/pages/discover.tsx");
    assert.match(discover, /const defaultCityPath = useDefaultCityPath\(\)/);
    assert.match(discover, /key === "travelpulse" \? defaultCityPath : SURFACE_META\[key\]\.url/);
    const location = read("client/src/pages/discover-location.tsx");
    assert.match(location, /const defaultCityPath = useDefaultCityPath\(\)/);
    assert.match(location, /key === "travelpulse" \? defaultCityPath : url/);
    assert.match(location, /data-testid="link-all-destinations-feed"/);
    // D3 as amended (2026-12-11): the city grid is gone; /destinations replaces to the default city feed.
    const app = read("client/src/App.tsx");
    assert.match(app, /<Route path="\/destinations">\s*<DestinationsRedirect \/>\s*<\/Route>/);
    assert.doesNotMatch(app, /surface="travelpulse"/);
  });

  it("D5 a city feed lights the Marketplace group", () => {
    assert.equal(activeNavGroupName("/destinations"), "Marketplace");
    assert.equal(activeNavGroupName("/discover/location/kyoto"), "Marketplace");
    assert.equal(activeNavGroupName("/discover/location/porto?x=1"), "Marketplace");
    assert.equal(activeNavGroupName("/services"), "Marketplace");
    assert.equal(activeNavGroupName("/"), null);
  });
});
