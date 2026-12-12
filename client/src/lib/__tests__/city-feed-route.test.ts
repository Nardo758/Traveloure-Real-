/**
 * B3: ONE canonical city-feed URL (`/discover/location/:city`). The short form and `/city/:slug`
 * redirect to it with the query string; both letter cases are the same feed (the server canonicalises
 * the city); `/discover` alone keeps its tab redirect.
 *
 * Run: npx tsx --test client/src/lib/__tests__/city-feed-route.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CITY_FEED_BASE, cityFeedHref, cityFeedRedirectTarget } from "../city-feed-route";

test("B3 canonical href", () => {
  assert.equal(CITY_FEED_BASE, "/discover/location");
  assert.equal(cityFeedHref("Kyoto"), "/discover/location/Kyoto");
  assert.equal(cityFeedHref("kyoto"), "/discover/location/kyoto");
});

test("B3 legacy forms keep the query string", () => {
  assert.equal(cityFeedRedirectTarget("kyoto"), "/discover/location/kyoto");
  assert.equal(cityFeedRedirectTarget("Kyoto", "gem=abc&tab=1"), "/discover/location/Kyoto?gem=abc&tab=1");
  assert.equal(cityFeedRedirectTarget("Kyoto", "?gem=abc"), "/discover/location/Kyoto?gem=abc");
});

test("B3 App routes: canonical page, short-form redirect, city-slug redirect, /discover intact", () => {
  const app = readFileSync("client/src/App.tsx", "utf8");
  assert.match(app, /path="\/discover\/location\/:city"[\s\S]{0,80}<DiscoverLocationPage \/>/);
  assert.match(app, /path="\/discover\/:city"[\s\S]{0,120}<LegacyCityFeedRedirect city=\{params\.city\}/);
  assert.match(app, /path="\/city\/:slug"[\s\S]{0,120}<LegacyCityFeedRedirect city=\{params\.slug\}/);
  assert.match(app, /path="\/discover"[\s\S]{0,80}<DiscoverRedirect \/>/);
  assert.ok(
    app.indexOf('path="/discover/location/:city"') < app.indexOf('path="/discover/:city"'),
    "the specific city route is matched before the short form",
  );
  assert.ok(
    app.indexOf('path="/discover"') < app.indexOf('path="/discover/:city"'),
    "the exact /discover tab redirect is not swallowed by the short form",
  );
});
