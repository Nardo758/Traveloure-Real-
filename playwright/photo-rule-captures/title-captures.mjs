/**
 * Title captures for the macron fallback (ledger `2026-11-30-listing-no-photo`): the Wafū card, a PLAN title and a
 * READY-MADE title carrying ō/ū, at 1280 and 390. Written into playwright/seed-photo-collapse/.
 */
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5012";
const OUT = path.resolve("playwright/seed-photo-collapse");
fs.mkdirSync(OUT, { recursive: true });
const TRIP = process.env.KYOTO_TRIP_ID;
const READY = process.env.READY_ID;

const browser = await chromium.launch();
for (const width of [1280, 390]) {
  const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, deviceScaleFactor: 2, storageState: "playwright/.auth/traveler.json" });
  const page = await ctx.newPage();
  const go = async (route) => {
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1000);
    await page.evaluate((r) => { history.pushState({}, "", r); dispatchEvent(new PopStateEvent("popstate")); }, route);
    await page.waitForTimeout(2500);
    await page.evaluate(async () => { await document.fonts.ready; });
  };

  if (TRIP) {
    await go(`/plans/${TRIP}`);
    const h = page.locator("h1, h2, [data-testid*='title']").filter({ hasText: /Ky\u014dto/ }).first();
    if (await h.count()) await h.screenshot({ path: path.join(OUT, `plan-title-${width}.png`) });
    await page.screenshot({ path: path.join(OUT, `plan-page-${width}.png`) });
  }
  if (READY) {
    await go(`/ready-made/${READY}`);
    const h = page.locator("h1, h2, strong").filter({ hasText: /Kyoto|Ky\u014dto/ }).first();
    if (await h.count()) await h.screenshot({ path: path.join(OUT, `ready-made-title-${width}.png`) });
    await page.screenshot({ path: path.join(OUT, `ready-made-page-${width}.png`) });
  }
  await ctx.close();
}
await browser.close();
console.log("title captures written");
