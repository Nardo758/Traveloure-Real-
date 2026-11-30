/**
 * Momentum rail captures: all 21 city tiles at 1280 and 390, plus the stubbed no-photo state.
 */
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5000";
const OUT = path.resolve("playwright/momentum-captures");
fs.mkdirSync(OUT, { recursive: true });

for (const width of [1280, 390] as const) {
  test(`momentum rail at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto(`${BASE}/capture/momentum-tiles`, { waitUntil: "networkidle", timeout: 90_000 });
    await expect(page.getByTestId("capture-tile-bali")).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < height; y += 500) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      await page.waitForTimeout(120);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, `rail-${width}.png`), fullPage: true });
    await page.getByTestId("capture-tile-no-photo").screenshot({ path: path.join(OUT, `no-photo-${width}.png`) });
  });
}
