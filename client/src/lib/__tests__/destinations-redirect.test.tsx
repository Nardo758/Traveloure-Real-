/**
 * The /destinations city grid is gone (2026-12-11): the address replaces to the default city feed, and no landing,
 * events or city-page link points at the old grid.
 *
 *   R1  the pure redirect rule: default city, `?city=` hand-off, query string kept;
 *   R2  the route is a redirect and reads the default city resolver, never a typed city;
 *   R3  the landing hero and the cities rail render the default city feed, for whatever the settings say;
 *   R4  no source link on the landing page, the events page or the city page names /destinations.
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
import { destinationsRedirectTarget } from "@shared/places-path";
import { WhereToGo } from "@/components/events/WhereToGo";
import { WhatsOn } from "@/components/events/WhatsOn";

(globalThis as any).React = React;
const ROOT = resolve(import.meta.dirname, "../../../..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

function render(node: React.ReactNode, liveMarkets?: unknown): string {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  if (liveMarkets !== undefined) client.setQueryData([LIVE_MARKETS_ROUTE], liveMarkets);
  return renderToString(
    <QueryClientProvider client={client}>
      <Router ssrPath="/events">{node}</Router>
    </QueryClientProvider>,
  );
}
const hrefs = (html: string) => Array.from(html.matchAll(/href="([^"]+)"/g)).map((m) => m[1]);

describe("/destinations redirects to the default city feed", () => {
  it("R1 the redirect rule", () => {
    assert.equal(destinationsRedirectTarget("", "/discover/location/kyoto"), "/discover/location/kyoto");
    assert.equal(destinationsRedirectTarget(null, "/discover/location/porto"), "/discover/location/porto");
    // The old ?city= hand-off still picks that city's feed, by name or key, and the parameter is spent.
    assert.equal(destinationsRedirectTarget("?city=Porto", "/discover/location/kyoto"), "/discover/location/porto");
    assert.equal(destinationsRedirectTarget("city=kyoto", "/discover/location/porto"), "/discover/location/kyoto");
    // Every other parameter is carried over.
    assert.equal(destinationsRedirectTarget("?q=tea&date=2026-12-19", "/discover/location/kyoto"), "/discover/location/kyoto?q=tea&date=2026-12-19");
    assert.equal(destinationsRedirectTarget("?city=Porto&q=wine", "/discover/location/kyoto"), "/discover/location/porto?q=wine");
    // Never the grid's own address again.
    for (const search of ["", "?city=Porto", "?x=1", "?city="]) {
      assert.doesNotMatch(destinationsRedirectTarget(search, "/discover/location/kyoto"), /^\/destinations/);
    }
  });

  it("R2 the route is a redirect that reads the default city resolver", () => {
    const app = read("client/src/App.tsx");
    assert.match(app, /<Route path="\/destinations">\s*<DestinationsRedirect \/>\s*<\/Route>/);
    const fn = app.slice(app.indexOf("function DestinationsRedirect()"), app.indexOf("function PlacesCityRedirect()"));
    assert.match(fn, /const fallback = useDefaultCityPath\(\)/);
    assert.match(fn, /const search = useSearch\(\)/);
    assert.match(fn, /<Redirect to=\{destinationsRedirectTarget\(search, fallback\)\} replace \/>/);
    assert.doesNotMatch(fn, /kyoto/i);
    // The grid surface is mounted nowhere.
    assert.doesNotMatch(app, /surface="travelpulse"/);
  });

  it("R3 the events page links render a city feed, following the settings", () => {
    const row = { place: { city: "Porto", vibeTags: [] }, eventCount: 0 } as any;
    const porto = render(<WhereToGo monthName="December" rows={[row]} vibe="" onVibe={() => {}} />, { launch: "kyoto", live: [], beta: ["kyoto"], dates: {} });
    assert.ok(hrefs(porto).includes("/discover/location/porto"));
    assert.ok(!hrefs(porto).some((h) => h.startsWith("/destinations")));

    const whatsOn = (settings: unknown) =>
      render(
        <WhatsOn kind="month" title="December" rows={[]} nextId={null} bands={[]} monthName="December" cityLabel="Kyoto" showBack={false} onBack={() => {}} jump={null} onPlanAround={() => {}} />,
        settings,
      );
    const beta = whatsOn({ launch: "kyoto", live: [], beta: ["kyoto"], dates: {} });
    assert.ok(hrefs(beta).includes("/discover/location/kyoto"));
    // A live market wins over a beta one: the link follows the resolver, not a typed city.
    const live = whatsOn({ launch: "kyoto", live: ["porto"], beta: ["kyoto"], dates: {} });
    assert.ok(hrefs(live).includes("/discover/location/porto"));
    assert.ok(!hrefs(live).includes("/discover/location/kyoto"));
    for (const html of [beta, live]) assert.ok(!hrefs(html).some((h) => h.startsWith("/destinations")));
  });

  it("R4 no landing, events or city-page link is written to the old grid", () => {
    const files = [
      "client/src/components/landing/landing-hero.tsx",
      "client/src/components/landing/cities-rail.tsx",
      "client/src/components/landing/events-strip.tsx",
      "client/src/pages/landing.tsx",
      "client/src/components/events/WhatsOn.tsx",
      "client/src/components/events/WhereToGo.tsx",
      "client/src/components/events/EventsCalendar.tsx",
      "client/src/pages/discover-location.tsx",
    ];
    for (const file of files) {
      const code = read(file);
      assert.doesNotMatch(code, /href=["'{`]+\/destinations/, file);
      assert.doesNotMatch(code, /(navigate|setLocation)\(\s*["'`]\/destinations/, file);
    }
    const hero = read("client/src/components/landing/landing-hero.tsx");
    assert.match(hero, /href=\{navEntryHref\(item\.href, item\.defaultCity, defaultCityPath\)\}/);
    assert.match(hero, /href=\{defaultCityPath\}[\s\S]{0,200}HERO_PILL_COPY\.elsewhere/);
    assert.match(read("client/src/components/landing/cities-rail.tsx"), /href: defaultCityPath, testId: "link-all-destinations"/);
    // The city page's own link is not drawn on the default city feed itself.
    assert.match(read("client/src/pages/discover-location.tsx"), /defaultCityPath\.toLowerCase\(\) !== `\/discover\/location\/\$\{city\}`\.toLowerCase\(\)/);
  });
});
