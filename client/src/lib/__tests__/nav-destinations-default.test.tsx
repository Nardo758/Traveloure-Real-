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

  it("D6 the Destinations entry is retired from the header and footer", () => {
    const marketplace = navGroupsConfig.find((group) => group.name === "Marketplace")!;
    assert.equal(
      marketplace.sections!.flatMap((s) => s.items).some((item) => item.name === "Destinations"),
      false,
      "no Destinations dropdown item",
    );
    assert.equal(
      footerSectionsConfig.flatMap((section) => section.links).some((link) => "href" in link && link.href === "/destinations"),
      false,
      "no Destinations footer item",
    );
    assert.equal(navEntryHref("/services", undefined, FEED), "/services", "an unflagged entry keeps its href");
  });

  it("D6 the retired URL is a redirect, and the rail no longer links a Destinations tab", () => {
    const discover = read("client/src/pages/discover.tsx");
    assert.doesNotMatch(discover, /\{ key: "travelpulse", label: "Destinations" \}/);
    const location = read("client/src/pages/discover-location.tsx");
    assert.match(location, /const defaultCityPath = useDefaultCityPath\(\)/);
    assert.match(location, /data-testid="link-all-destinations-feed"/);
    // The Marketplace rail was taken off this page by LEGACY-PAGES L9b, so its tab config is gone. The header's
    // "All destinations" link is what still reaches the default city feed, and the two assertions above pin it.
    assert.doesNotMatch(location, /\{ key: "travelpulse", label: "Destinations"/);
    // D3 as amended (2026-12-11): the city grid is gone; /destinations replaces to the default city feed.
    const app = read("client/src/App.tsx");
    assert.match(app, /<Route path="\/destinations">\s*<DestinationsRedirect \/>\s*<\/Route>/);
    assert.doesNotMatch(app, /surface="travelpulse"/);
    // One DestinationsRedirect: the in-file component reading destinationsRedirectTarget. The lazy page twin is
    // deleted, so a city-less /destinations answers the default city feed and never home.
    assert.match(app, /function DestinationsRedirect\(\) \{/);
    assert.doesNotMatch(app, /import\("@\/pages\/destinations-redirect"\)/);
  });

  it("D5 a city feed lights the Marketplace group", () => {
    assert.equal(activeNavGroupName("/destinations"), null, "the retired URL lights no nav entry");
    assert.equal(activeNavGroupName("/discover/location/kyoto"), "Marketplace");
    assert.equal(activeNavGroupName("/discover/location/porto?x=1"), "Marketplace");
    assert.equal(activeNavGroupName("/services"), "Marketplace");
    assert.equal(activeNavGroupName("/"), null);
  });
});
