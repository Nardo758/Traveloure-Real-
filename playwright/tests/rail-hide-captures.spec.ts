/**
 * DS2: the momentum rail with allowed photos, and the whole rail hidden when no tile has one.
 * Captures at 1280 and 390.
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:5000";
const OUT = path.resolve("playwright/ds2-rail-captures");
fs.mkdirSync(OUT, { recursive: true });

const CITIES = ["Kyoto", "Tokyo", "Osaka", "Porto", "Mumbai", "Bogota", "Edinburgh", "Goa"];
const ALLOWED = (city: string, i: number) => `https://upload.wikimedia.org/wikipedia/commons/${i}/${city.toLowerCase()}.jpg`;
const STOCK = (i: number) => (i % 2 ? `https://images.pexels.com/photos/${i}/a.jpg` : `https://images.unsplash.com/photo-${i}`);

async function stub(page: Page, images: (city: string, i: number) => string) {
  await page.route("https://upload.wikimedia.org/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: fs.readFileSync(path.resolve("playwright/fixtures/d1-photo-a.png")) }),
  );
  await page.route("**/api/public/live-markets", (route) => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ marketKeys: ["kyoto", "porto"], launch: "kyoto", live: ["porto"], beta: [], dates: {} }),
  }));
  await page.route("**/api/travelpulse/cities", (route) => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({
      cities: CITIES.map((cityName, i) => ({ cityName, country: "X", trendingScore: 90 - i, imageUrl: images(cityName, i) })),
    }),
  }));
}

async function hideHeader(page: Page, width: number) {
  if (width === 390) await page.addStyleTag({ content: 'header, [class*="sticky"][class*="top-0"] { display: none !important; }' });
}

for (const width of [1280, 390] as const) {
  test(`DS2 rail with photos at ${width}`, async ({ page }) => {
    test.setTimeout(90_000);
    await stub(page, ALLOWED);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    const rail = page.locator('[data-testid="section-cities-rail"]');
    await expect(rail).toBeVisible({ timeout: 45_000 });
    await rail.scrollIntoViewIfNeeded();
    await hideHeader(page, width);
    await page.waitForTimeout(400);
    await rail.screenshot({ path: path.join(OUT, `rail-with-photos-${width}.png`) });
    console.log(`[ds2-rail] width=${width} imgs=${await rail.locator("img").count()}`);
  });

  test(`DS2 rail hidden with no allowed photo at ${width}`, async ({ page }) => {
    test.setTimeout(90_000);
    await stub(page, STOCK);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    await expect(page.locator('[data-testid="section-cities-rail"]')).toHaveCount(0);
    await hideHeader(page, width);
    await page.screenshot({ path: path.join(OUT, `rail-hidden-${width}.png`), fullPage: true });
    console.log(`[ds2-hidden] width=${width} rail=0`);
  });
}
