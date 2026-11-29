/**
 * F2: /events and the landing strip at 1280 and 390, including each event's add.
 * CI artifact only; no assertions beyond the surfaces rendering.
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:5000";
const OUT = path.resolve("playwright/f2-captures");
fs.mkdirSync(OUT, { recursive: true });

async function mask(page: Page) {
  await page.addStyleTag({ content: 'input[type="email"], [data-testid="sidebar-user-email"] { color: transparent !important; }' });
}

for (const width of [1280, 390] as const) {
  test(`F2 /events at ${width}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto(`${BASE_URL}/events`, { waitUntil: "domcontentloaded" });
    await expect(page.locator('[data-testid="global-calendar"]')).toBeVisible({ timeout: 45_000 });
    await page.waitForTimeout(800);
    await mask(page);
    await page.screenshot({ path: path.join(OUT, `events-${width}.png`), fullPage: true });
    console.log(`[f2-events] width=${width} add_buttons=${await page.locator('[data-testid^="events-add-"]').count()}`);
  });

  test(`F2 landing strip at ${width}`, async ({ page }) => {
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
    console.log(`[f2-strip] width=${width} add_buttons=${await strip.locator('[data-testid^="city-event-add-"]').count()}`);
  });
}

test("F2 one event after Add shows Added", async ({ page }) => {
  test.setTimeout(90_000);
  const base = {
    city: "Kyoto", marketKey: "kyoto", neighbourhood: null, venue: "G1 Hall",
    startsAt: "2027-01-10T10:00:00.000Z", endsAt: null, nights: 1, daysUntil: 40,
    firstDate: "2027-01-10", lastDate: "2027-01-10", startTime: null, ticketUrl: null,
    blurb: null, imagePath: null, vertical: null, venueLocality: "Kyoto", series: null, seriesKey: null,
  };
  const events = [
    { ...base, id: "g1-added", sourceId: "g1-added-event", title: "G1 Added Event" },
    { ...base, id: "g1-b", sourceId: "g1-b-event", title: "G1 Second Event", firstDate: "2027-01-11", lastDate: "2027-01-11", daysUntil: 41 },
    { ...base, id: "g1-c", sourceId: "g1-c-event", title: "G1 Third Event", firstDate: "2027-01-12", lastDate: "2027-01-12", daysUntil: 42 },
    { ...base, id: "g1-d", sourceId: "g1-d-event", title: "G1 Fourth Event", firstDate: "2027-01-13", lastDate: "2027-01-13", daysUntil: 43 },
  ];
  await page.route("**/api/city-events/upcoming", (route) => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ windowDays: 180, total: events.length, events }),
  }));
  await page.route("**/api/auth/user", (route) => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ id: "g1-user", email: "g1@example.com", role: "traveler", firstName: "G1", lastName: "User", emailVerified: new Date().toISOString() }),
  }));
  await page.route("**/api/plans/saved-refs", (route) => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ keys: ["city_event:g1-added-event"], refs: [{ key: "city_event:g1-added-event", planId: "g1-plan", dayNumber: 1 }] }),
  }));
  await page.route("**/api/guest-plans/current", (route) => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({
      plan: { id: "g1-plan", title: "G1", destination: "Kyoto", startDate: "2027-01-01", endDate: "2027-01-31", datesConfirmed: true, adults: null, kids: null, numberOfTravelers: null, eventType: null },
      items: [{ contentType: "city_event", contentId: "g1-added-event" }],
      days: [],
    }),
  }));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
  const strip = page.locator('[data-testid="section-city-events"]');
  await expect(strip).toBeVisible({ timeout: 45_000 });
  const add = strip.locator('[data-testid="city-event-add-g1-added"]');
  await expect(add).toContainText("Added ✓", { timeout: 25_000 });
  const card = add.locator("xpath=ancestor::article[1]");
  // Wait for the card's own photo to load; a failed image hides the whole block (EventRow onError).
  const img = card.locator("img").first();
  if (await img.count()) {
    await expect(img).toHaveJSProperty("complete", true);
    expect(await img.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
  await card.screenshot({ path: path.join(OUT, "event-added-1280.png") });
  console.log(`[f2-added] label=${(await add.innerText()).trim()}`);
});
