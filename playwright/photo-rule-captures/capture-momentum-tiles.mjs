/**
 * Momentum tile captures (ledger `2026-11-29-momentum-commons`, Claude review 2).
 *
 * One file per changed city per width: `rail-<width>-<city>.png`, taken from the dev-only
 * `/capture/momentum-tiles` page at 1280 and 390. The page renders each tile straight from
 * `shared/city-photos.ts`, because the rail itself can only draw operating-market cities.
 * Tokyo and Dubai have no entry, so their tiles are captured in the no-photo state (#2135).
 */
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5007";
const OUT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", "..", "shots", "momentum-rail");
fs.mkdirSync(OUT, { recursive: true });

const CITIES = ["barcelona", "paris", "lisbon", "tokyo", "dubai"];

const browser = await chromium.launch();
for (const width of [1280, 390]) {
  const page = await browser.newPage({ viewport: { width, height: 1200 }, deviceScaleFactor: 1 });
  // The dev server answers only / for the SPA, so navigate client-side (wouter listens to popstate).
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await page.waitForTimeout(2000);
  await page.evaluate(() => {
    history.pushState({}, "", "/capture/momentum-tiles");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.waitForSelector('[data-testid^="capture-tile-"]', { timeout: 30_000 });
  await page.waitForTimeout(1200);
  for (const city of CITIES) {
    const tile = page.getByTestId(`capture-tile-${city}`);
    if ((await tile.count()) === 0) {
      console.log(`MISS ${city} @${width}`);
      continue;
    }
    await tile.scrollIntoViewIfNeeded({ timeout: 20_000 });
    await page.waitForTimeout(300);
    await tile.screenshot({ path: path.join(OUT, `rail-${width}-${city}.png`) });
    console.log(`ok ${city} @${width}`);
  }
  await page.close();
}
await browser.close();
