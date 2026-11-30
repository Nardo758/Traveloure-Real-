/**
 * Seed photo sweep captures (ledger `2026-11-30-listing-stock-photo-sweep`).
 *
 * The dev server answers only "/" for the SPA, so each page is reached client-side (wouter listens to popstate).
 * Two surfaces: the Kyoto listing cards and ONE listing page whose photo this lane nulled (Bridal Kimono Rental &
 * Dressing). The point of the capture is what does NOT appear — no blank frame, no reserved photo box.
 */
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5010";
const KIMONO_ID = "aa12b52c-4bc2-4f1b-bb5f-f71ccc4df951";
const OUT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", "..", "shots", "seed-photo-sweep");
fs.mkdirSync(OUT, { recursive: true });

async function gotoRoute(page, route) {
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await page.waitForTimeout(1500);
  await page.evaluate((r) => {
    history.pushState({}, "", r);
    dispatchEvent(new PopStateEvent("popstate"));
  }, route);
  await page.waitForTimeout(2500);
}

const browser = await chromium.launch();
for (const width of [1280, 390]) {
  const page = await browser.newPage({ viewport: { width, height: 1400 }, deviceScaleFactor: 1 });

  await gotoRoute(page, "/services");
  const grid = page.locator("main, [data-testid='discover-root']").first();
  await page.screenshot({ path: path.join(OUT, `listing-cards-${width}.png`), fullPage: false });
  console.log(`ok listing cards @${width}`);

  await gotoRoute(page, `/services/${KIMONO_ID}`);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, `listing-page-kimono-${width}.png`), fullPage: false });
  console.log(`ok listing page @${width}`);

  await page.close();
}
await browser.close();
