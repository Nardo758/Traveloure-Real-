/**
 * H (2026-12-05): a waitlist city shows ONLY the waitlist state — no tiles, no Details, no events.
 *
 * The live payloads already reduce every non-open operating market (Porto, Goa, Edinburgh, Bogotá,
 * Mumbai, Jaipur, Cartagena) to empty sections; this pins the client half so a future feed change
 * cannot draw content on those pages again.
 *
 * Run: npx tsx --test client/src/lib/__tests__/waitlist-city-feed.test.tsx
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { ClosedMarketCityView } from "@/components/waitlist/WaitlistMarkets";
import { cityFeedGate } from "../market-gate";

(globalThis as any).React = React;

const SETTINGS = { launch: "kyoto", live: [], beta: ["kyoto"], dates: {} };

test("H the gate: only an operating market that is not open is a waitlist city", () => {
  assert.equal(cityFeedGate({ marketOpen: false, market: "porto" }), "waitlist");
  assert.equal(cityFeedGate({ marketOpen: true, market: "kyoto" }), "feed");
  assert.equal(cityFeedGate({ marketOpen: false, market: null }), "feed", "outside the operating markets is not a waitlist city");
  assert.equal(cityFeedGate(null), "feed");
});

test("H a waitlist city renders the waitlist state and no tiles, Details or events", () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  const html = renderToString(
    <QueryClientProvider client={qc}>
      <Router ssrPath="/discover/location/Porto">
        <ClosedMarketCityView market="porto" cityName="Porto" settings={SETTINGS} />
      </Router>
    </QueryClientProvider>,
  );
  assert.match(html, /data-testid="city-market-closed"/);
  assert.match(html, /href="\/waitlist\/porto"/);
  assert.equal(html.includes("data-bento-container"), false, "no tiles");
  assert.equal(html.includes("details-view"), false, "no Details");
  assert.equal(html.includes("bento-tile-event"), false, "no events");
});

test("H the page's gate branch returns the waitlist state itself", () => {
  const page = readFileSync("client/src/pages/discover-location.tsx", "utf8");
  const branch = page.indexOf('cityFeedGate(data) === "waitlist"');
  assert.ok(branch > 0, "the gate is used");
  const block = page.slice(branch, branch + 700);
  assert.match(block, /<ClosedMarketCityView/, "the branch returns the waitlist state");
  assert.doesNotMatch(block, /<BentoArea|<BentoDetails/, "no feed surface is in that branch");
});
