/**
 * Momentum rail captures (ledger `2026-11-29-momentum-commons`).
 *
 * The rail is hidden on a launch with one live market (`liveRailCities`, cities-rail.tsx:12-14 — Kyoto only). The
 * ruling allows a TEST-ONLY stub: `page.route` answers `/api/public/live-markets` with Kyoto + Porto, so the rail
 * renders for the screenshot. No production flag, no code path changed.
 *
 * The city payload is the real one from `/api/travelpulse/cities` (which now serves the module photos and credits),
 * filtered to those two cities so the tiles are the ones this lane changed.
 */
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5005";
const OUT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", "..", "shots", "momentum-rail");
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
for (const width of [1280, 390]) {
  const page = await browser.newPage({ viewport: { width, height: 1400 }, deviceScaleFactor: 1 });

  await page.route("**/api/public/live-markets", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ marketKeys: ["kyoto", "porto"] }) }),
  );
  await page.route("**/api/travelpulse/cities**", async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    const cities = (json.cities ?? []).filter((c) => /^(kyoto|porto)$/i.test(c.cityName));
    await route.fulfill({ response: res, json: { ...json, cities, count: cities.length } });
  });

  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await page.waitForTimeout(3500);
  const rail = page.locator('[data-testid="cities-rail"]').first();
  if ((await rail.count()) === 0) {
    console.log(`MISS rail @${width}`);
    await page.close();
    continue;
  }
  await rail.scrollIntoViewIfNeeded({ timeout: 20_000 });
  await page.waitForTimeout(800);
  await rail.screenshot({ path: path.join(OUT, `rail-${width}.png`) });
  console.log(`ok rail @${width}`);
  await page.close();
}
await browser.close();
