/**
 * Momentum rail captures: all 21 city tiles at 1280 and 390, plus the stubbed no-photo state.
 *
 * REVIEW 1 (2026-12-01): every one of the 21 tiles is asserted visible AND its <img> asserted
 * decoded before the screenshot — the rail's whole point is that all 21 resolve, so a capture that
 * only waited for Bali could photograph a rail of broken frames.
 */
import { test, expect } from "@playwright/test";
import { CITY_PHOTOS } from "@shared/city-photos";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5000";
const OUT = path.resolve("playwright/momentum-captures");
fs.mkdirSync(OUT, { recursive: true });

/** The 21 rail cities, in the capture page's own order (slug = citySlug(cityName)). */
const CITY_SLUGS = [
  "bali", "bangkok", "barcelona", "cartagena", "cape-town", "edinburgh", "goa", "jaipur",
  "lisbon", "london", "marrakech", "mumbai", "new-york", "kyoto", "porto", "paris",
  "rome", "sydney", "bogota", "tokyo", "dubai",
] as const;

for (const width of [1280, 390] as const) {
  test(`momentum rail at ${width}`, async ({ page }) => {
    // The capture set must be the WHOLE photo set: a 22nd city cannot land without being asserted here.
    expect(new Set(CITY_SLUGS)).toEqual(new Set(Object.keys(CITY_PHOTOS)));
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto(`${BASE}/capture/momentum-tiles`, { waitUntil: "networkidle", timeout: 90_000 });

    for (const slug of CITY_SLUGS) {
      const tile = page.getByTestId(`capture-tile-${slug}`);
      await expect(tile, `${slug}: tile is on the page`).toBeVisible({ timeout: 30_000 });
      // Lazy images below the fold only decode once they are near the viewport.
      await tile.scrollIntoViewIfNeeded();
      const img = tile.locator("img").first();
      await expect(img, `${slug}: tile carries its photo`).toHaveCount(1);
      await expect
        .poll(async () => img.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0), {
          message: `${slug}: <img> decoded (complete && naturalWidth > 0)`,
          timeout: 15_000,
        })
        .toBe(true);
    }

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, `rail-${width}.png`), fullPage: true });
    await page.getByTestId("capture-tile-no-photo").screenshot({ path: path.join(OUT, `no-photo-${width}.png`) });
  });
}
