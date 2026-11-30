/**
 * Momentum tiles — every city now draws an Unsplash photo; the no-photo state is a stubbed row.
 * T1: all 21 city tiles draw an image, an "Author / Unsplash" credit and an unsplash.com photo link.
 * T2: the explicit no-photo stub follows #2135 — no image, no band, no reserved frame.
 */
import { test, expect } from "@playwright/test";

const BASE = process.env.BASE_URL || "http://localhost:5000";
const SLUGS = [
  "bali", "bangkok", "barcelona", "cartagena", "cape-town", "edinburgh", "goa", "jaipur",
  "lisbon", "london", "marrakech", "mumbai", "new-york", "kyoto", "porto", "paris",
  "rome", "sydney", "bogota", "tokyo", "dubai",
];

test.describe("momentum tiles", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${BASE}/capture/momentum-tiles`, { waitUntil: "domcontentloaded", timeout: 120_000 });
    await page.waitForSelector('[data-testid^="capture-tile-"]', { timeout: 30_000 });
  });

  for (const slug of SLUGS) {
    test(`T1 ${slug} draws its Unsplash photo and credit`, async ({ page }) => {
      const tile = page.getByTestId(`capture-tile-${slug}`);
      await expect(tile.getByTestId(`city-compact-${slug}-photo`)).toBeVisible();
      await expect(tile.locator("img")).toHaveCount(1);
      await expect(tile.locator("img")).toHaveAttribute("src", /images\.unsplash\.com/);
      const credit = tile.getByTestId(`city-compact-${slug}-photo-credit`);
      await expect(credit).toBeVisible();
      await expect(credit).toContainText("/ Unsplash");
      await expect(credit.locator("a")).toHaveAttribute("href", /^https:\/\/unsplash\.com\/photos\//);
    });
  }

  test("T2 the stubbed no-photo row draws no photo and no band", async ({ page }) => {
    const tile = page.getByTestId("capture-tile-no-photo");
    await expect(tile.getByTestId("city-compact-test-city-photo")).toHaveCount(0);
    await expect(tile.locator("img")).toHaveCount(0);
    await expect(tile.getByTestId("city-compact-test-city-photo-credit")).toHaveCount(0);
    await expect(tile.locator("h4")).toHaveText("Test City");
    await expect(tile.locator("[class*='h-40'], [class*='h-24']")).toHaveCount(0);
  });

  test("T3 every tile image is an images.unsplash.com address", async ({ page }) => {
    const srcs = await page.locator('[data-testid^="capture-tile-"] img').evaluateAll((imgs) =>
      imgs.map((i) => (i as HTMLImageElement).src),
    );
    expect(srcs.length).toBe(SLUGS.length);
    for (const src of srcs) expect(src).toContain("images.unsplash.com");
  });
});
