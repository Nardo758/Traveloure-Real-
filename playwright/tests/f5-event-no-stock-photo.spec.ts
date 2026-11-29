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
  test(`F5 /events at ${width}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto(`${BASE_URL}/events`, { waitUntil: "domcontentloaded" });
    await expect(page.locator('[data-testid="global-calendar"]')).toBeVisible({ timeout: 45_000 });
    await page.waitForTimeout(700);
    await mask(page);
    await page.screenshot({ path: path.join(OUT, `events-${width}.png`), fullPage: true });
    console.log(`[f5-events] width=${width} whats_on_imgs=${await page.locator('[data-testid^="events-row-"] img').count()}`);
  });

  test(`F5 landing strip at ${width}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    const strip = page.locator('[data-testid="section-city-events"]');
    await expect(strip).toBeVisible({ timeout: 45_000 });
    await strip.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    if (width === 390) await page.addStyleTag({ content: 'header, [class*="sticky"][class*="top-0"] { display: none !important; }' });
    await mask(page);
    await strip.screenshot({ path: path.join(OUT, `landing-strip-${width}.png`) });
    console.log(`[f5-strip] width=${width} imgs=${await strip.locator("img").count()}`);
  });
}

test("F5 an event's own Wikimedia photo keeps its credit", async ({ page }) => {
  test.setTimeout(90_000);
  const base = {
    city: "Kyoto", marketKey: "kyoto", neighbourhood: null, venue: "G1 Hall",
    startsAt: "2027-01-10T10:00:00.000Z", endsAt: null, nights: 1, daysUntil: 40,
    firstDate: "2027-01-10", lastDate: "2027-01-10", startTime: null, ticketUrl: null,
    blurb: null, vertical: null, venueLocality: "Kyoto", series: null, seriesKey: null, outsideCity: false,
  };
  const commons = "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c8/Romon_Fushimi_Inari-taisha.jpg/960px-Romon_Fushimi_Inari-taisha.jpg";
  await page.route("https://upload.wikimedia.org/**", (route) => route.fulfill({ status: 200, contentType: "image/png", body: fs.readFileSync(path.resolve("playwright/fixtures/d1-photo-a.png")) }));
  await page.route("**/api/city-events/upcoming", (route) => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ windowDays: 180, total: 4, events: [
      { ...base, id: "f5-commons", sourceId: "f5-commons-source", title: "F5 Commons Event", imagePath: commons },
      { ...base, id: "f5-b", sourceId: "f5-b-source", title: "F5 Second", firstDate: "2027-01-11", lastDate: "2027-01-11" },
      { ...base, id: "f5-c", sourceId: "f5-c-source", title: "F5 Third", firstDate: "2027-01-12", lastDate: "2027-01-12" },
      { ...base, id: "f5-d", sourceId: "f5-d-source", title: "F5 Fourth", firstDate: "2027-01-13", lastDate: "2027-01-13" },
    ] }),
  }));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
  const strip = page.locator('[data-testid="section-city-events"]');
  await expect(strip).toBeVisible({ timeout: 45_000 });
  const credit = strip.locator('[data-testid^="city-event-credit-"]').first();
  await expect(credit).toContainText("Wikimedia Commons");
  const card = credit.locator("xpath=ancestor::article[1]");
  const img = card.locator("img").first();
  await expect(img).toHaveJSProperty("complete", true, { timeout: 20_000 });
  expect(await img.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await card.screenshot({ path: path.join(OUT, "event-commons-credit-1280.png") });
  console.log(`[f5-commons-credit] ${(await credit.innerText()).trim()}`);
});


for (const width of [1280, 390] as const) {
  test(`F5 landing rail at ${width}`, async ({ page }) => {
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
    const rail = page.locator('[data-testid="section-cities-rail"]');
    await expect(rail).toBeVisible({ timeout: 45_000 });
    await rail.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    if (width === 390) await page.addStyleTag({ content: 'header, [class*="sticky"][class*="top-0"] { display: none !important; }' });
    await mask(page);
    await rail.screenshot({ path: path.join(OUT, `landing-rail-${width}.png`) });
    console.log(`[f5-rail] width=${width} imgs=${await rail.locator("img").count()}`);
  });
}
