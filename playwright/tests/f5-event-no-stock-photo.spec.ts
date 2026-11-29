/**
 * F5: event cards draw no photo when the only available image is a stock city photo.
 * Captures /events and the landing strip at 1280 and 390.
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:5000";
const OUT = path.resolve("playwright/f5-captures");
fs.mkdirSync(OUT, { recursive: true });

async function mask(page: Page) {
  await page.addStyleTag({ content: 'input[type="email"], [data-testid="sidebar-user-email"] { color: transparent !important; }' });
}

for (const width of [1280, 390] as const) {
  test(`F5 landing rail at ${width} — no allowed photo ⇒ the whole rail is hidden`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.route("**/api/public/live-markets", (route) => route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({ marketKeys: ["kyoto", "porto"], launch: "kyoto", live: ["porto"], beta: [], dates: {} }),
    }));
    await page.route("**/api/travelpulse/cities", (route) => route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({
        cities: ["Kyoto", "Tokyo", "Osaka", "Porto", "Mumbai", "Bogota", "Edinburgh", "Goa"].map((cityName, i) => ({
          cityName, country: "X", trendingScore: 90 - i,
          imageUrl: i % 2 ? "https://images.pexels.com/photos/1/a.jpg" : "https://images.unsplash.com/photo-1",
        })),
      }),
    }));
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    await expect(page.locator('[data-testid="section-cities-rail"]')).toHaveCount(0);
  });
}