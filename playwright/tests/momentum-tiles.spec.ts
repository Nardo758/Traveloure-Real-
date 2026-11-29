/**
 * Momentum tiles — the crop check and the no-photo rule (ledger `2026-11-29-momentum-commons`, Claude review 2).
 *
 * The rail only draws OPERATING MARKET cities, so Barcelona / Paris / Lisbon / Tokyo / Dubai can never appear on a
 * rail tile. `/capture/momentum-tiles` is a dev-only page that renders one tile per city straight from
 * `shared/city-photos.ts`; this spec asserts the two things the review asked for:
 *
 *   T1  a city WITH a photo draws the image block, the credit and the Commons file link
 *   T2  a city with NO photo follows #2135 — no image element, no photo block, no band: the name is the whole tile
 */
import { test, expect } from "@playwright/test";

const BASE = process.env.BASE_URL || "http://localhost:5000";
const WITH_PHOTO = ["barcelona", "paris", "lisbon", "tokyo"];
// Dubai is the remaining no-photo tile: no daytime exterior Commons photo has passed review yet.
const NO_PHOTO = ["dubai"];

test.describe("momentum tiles", () => {
  test.beforeEach(async ({ page }) => {
    // Only / is served for the SPA in every environment this spec runs in; navigate client-side instead.
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 120_000 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      history.pushState({}, "", "/capture/momentum-tiles");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.waitForSelector('[data-testid^="capture-tile-"]', { timeout: 30_000 });
  });

  for (const slug of WITH_PHOTO) {
    test(`T1 ${slug} draws its Commons photo and credit`, async ({ page }) => {
      const tile = page.getByTestId(`capture-tile-${slug}`);
      await expect(tile.getByTestId(`city-compact-${slug}-photo`)).toBeVisible();
      await expect(tile.locator("img")).toHaveCount(1);
      const credit = tile.getByTestId(`city-compact-${slug}-photo-credit`);
      await expect(credit).toBeVisible();
      await expect(credit).toContainText("/ Wikimedia Commons,");
      await expect(credit.locator("a")).toHaveAttribute("href", /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    });
  }

  for (const slug of NO_PHOTO) {
    test(`T2 ${slug} draws no photo and no band`, async ({ page }) => {
      const tile = page.getByTestId(`capture-tile-${slug}`);
      await expect(tile.getByTestId(`city-compact-${slug}-photo`)).toHaveCount(0);
      await expect(tile.locator("img")).toHaveCount(0);
      await expect(tile.getByTestId(`city-compact-${slug}-photo-credit`)).toHaveCount(0);
      // The name is the whole tile: the only text is the city name, and nothing reserves a photo frame.
      await expect(tile.locator("h4")).toHaveText(new RegExp(slug === "tokyo" ? "Tokyo" : "Dubai"));
      await expect(tile.locator("[class*='h-40'], [class*='h-24']")).toHaveCount(0);
    });
  }

  test("T3 no tile draws an Unsplash address", async ({ page }) => {
    const html = await page.locator('[data-testid^="capture-tile-"]').allInnerTexts();
    expect(html.join(" ")).not.toMatch(/unsplash/i);
    const srcs = await page.locator('[data-testid^="capture-tile-"] img').evaluateAll((imgs) =>
      imgs.map((i) => (i as HTMLImageElement).src),
    );
    for (const src of srcs) expect(src).toContain("upload.wikimedia.org");
  });
});
