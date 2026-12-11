/**
 * The leg review's hop map (ledger `2026-10-05-leg-review-stepper`; no line, Leon, Dec 11 2026).
 *   H1 inline SVG only: the two ends, numbered, and NO line between them; the caption says so (R45).
 *      No tile layer, no map component, no image, no Google credit
 *   H2 an unlocated stop draws nothing at all (the step asks for a location instead)
 *   H3 the drawer fetches no path: no path endpoint, no Google fetcher, no polyline code anywhere
 *
 * Run: npx tsx --test client/src/components/plancard/__tests__/leg-review-hop-map.test.tsx
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import React from "react";
import { renderToString } from "react-dom/server";
import { HopMap, HOP_MAP_NO_LINE } from "../../plan/LegReviewDrawer";

(globalThis as any).React = React;

const plain = (h: string) => h.replace(/<!-- -->/g, "");

test("H1 two numbered ends, no line, and the caption says no line is drawn", () => {
  const html = plain(
    renderToString(<HopMap from={{ lat: 34.967, lng: 135.773 }} to={{ lat: 34.995, lng: 135.785 }} fromName="Fushimi Inari" toName="Kiyomizu-dera" />),
  );
  assert.match(html, /<svg/);
  assert.equal((html.match(/<circle/g) ?? []).length, 2);
  assert.equal((html.match(/<line/g) ?? []).length, 0);
  assert.equal((html.match(/<polyline/g) ?? []).length, 0);
  assert.equal((html.match(/<path/g) ?? []).length, 0);
  assert.ok(!html.includes("stroke-dasharray"));
  assert.match(html, /1 Fushimi Inari → 2 Kiyomizu-dera/);
  assert.equal(HOP_MAP_NO_LINE, "The map shows both ends. No route line is drawn.");
  assert.ok(html.includes(HOP_MAP_NO_LINE));
  for (const banned of ["leaflet", "tile", "<img", "mapbox", "google"]) {
    assert.ok(!html.toLowerCase().includes(banned), `no ${banned}`);
  }
});

test("H2 an unlocated stop draws no map", () => {
  assert.equal(renderToString(<HopMap from={{ lat: null, lng: null }} to={{ lat: 34.99, lng: 135.78 }} fromName="A" toName="B" />), "");
  assert.equal(renderToString(<HopMap from={{ lat: 0, lng: 0 }} to={{ lat: 34.99, lng: 135.78 }} fromName="A" toName="B" />), "");
});

test("H3 nothing fetches or decodes a route path for the drawer", () => {
  const read = (p: string) => readFileSync(p, "utf8");
  const drawer = read("client/src/components/plan/LegReviewDrawer.tsx");
  assert.ok(!/transport-legs\/\$\{[^}]+\}\/path/.test(drawer), "the drawer reads no path endpoint");
  assert.ok(!/polyline/i.test(drawer.replace(/\/\*[\s\S]*?\*\//g, "")), "no polyline in the drawer's code");
  const routes = read("server/routes/transport-legs.routes.ts");
  assert.ok(!/router\.get\([^)]*\/path"/.test(routes), "the path endpoint is gone");
  assert.ok(!routes.includes("getRoutePathForMode"));
  assert.ok(!read("server/services/routes.service.ts").includes("getRoutePathForMode"), "the Google path fetcher is gone");
  assert.ok(!existsSync("server/services/leg-route-path.service.ts"));
  assert.ok(!existsSync("shared/leg-route-path.ts"));
});
