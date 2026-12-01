/**
 * P3 mobile polish captures: the listing header, a long stop name on the plan (board + phone) and the Optimize pay
 * sheet. Every capture is preceded by the assertion that the surface has no horizontal overflow and that the control
 * the fix is about is actually on screen.
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { registerAndSignIn } from "../utils/auth";

const BASE = process.env.BASE_URL ?? "http://localhost:5000";
const OUT = process.env.P3_CAPTURE_DIR
  ? path.resolve(process.env.P3_CAPTURE_DIR)
  : path.resolve("playwright/p3-captures");
const LONG_NAME = "KyotoHandicraftMuseumAndTeaCeremonyExperienceWithMasterArtisan";
const LONG_SERVICE_NAME = "KyotoHandicraftMuseumAndTeaCeremonyExperienceWithMasterArtisanStudio";

const iso = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

function shot(page: Page, name: string) {
  fs.mkdirSync(OUT, { recursive: true });
  return page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false });
}

async function expectNoHorizontalOverflow(page: Page, where: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${where} has no horizontal overflow`).toBeLessThanOrEqual(1);
}

for (const width of [1280, 390] as const) {
  test(`P3 listing header at ${width}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    // Seed the rendered title with an unspaced token long enough to force overflow-wrap:anywhere. The seeded
    // catalogue has no such title; the listing is a real public record, and only its title text is replaced so
    // the assertion and the capture exercise the header's wrapping rather than a fixed fixture id.
    const token = LONG_SERVICE_NAME.match(/[A-Za-z]{20,}/)?.[0] ?? "";
    expect(token.length, "the fixture title has a long unspaced token").toBeGreaterThanOrEqual(40);
    const listRes = await page.request.get(`${BASE}/api/services?limit=100`);
    expect(listRes.status(), await listRes.text()).toBe(200);
    const listBody = await listRes.json();
    const rows: Array<{ id: string; serviceName?: string | null }> = Array.isArray(listBody) ? listBody : listBody.services ?? [];
    const source = rows.find((r) => r.id);
    expect(source?.id, "the public listing read offers a service").toBeTruthy();
    await page.goto(`${BASE}/services/${source!.id}`, { waitUntil: "domcontentloaded", timeout: 90_000 });
    await expect(page.getByTestId("text-service-name")).toBeVisible();
    await page.evaluate((title) => {
      const name = document.querySelector('[data-testid="text-service-name"]');
      const crumb = document.querySelector('[data-testid="breadcrumb-service-name"]');
      if (name) name.textContent = title;
      if (crumb) crumb.textContent = title;
    }, LONG_SERVICE_NAME);
    await expect(page.getByTestId("text-service-name")).toHaveText(LONG_SERVICE_NAME);
    await expect(page.getByTestId("breadcrumb-service-name")).toBeVisible();
    await expectNoHorizontalOverflow(page, "the listing header");
    await shot(page, `listing-${width}`);
  });

  test(`P3 long stop name at ${width}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    const email = `e2e-p3-mobile-${width}-${Date.now()}@example.com`;
    await registerAndSignIn(page.request, { email, password: "P3Mobile123!", firstName: "P3", lastName: "Mobile" }, BASE);

    const today = new Date();
    const end = new Date(today.getTime() + 2 * 86_400_000);
    const trip = await page.request.post(`${BASE}/api/trips`, {
      data: { title: "P3 long stop", destination: "Kyoto, Japan", startDate: iso(today), endDate: iso(end) },
    });
    expect(trip.status(), await trip.text()).toBe(201);
    const { id } = await trip.json();
    const stop = await page.request.post(`${BASE}/api/trips/${id}/itinerary-items`, {
      data: {
        title: LONG_NAME,
        dayNumber: 1,
        startTime: "10:00",
        latitude: "34.9671",
        longitude: "135.7727",
      },
    });
    expect([200, 201], await stop.text()).toContain(stop.status());

    await page.goto(`${BASE}/plans/${id}?surface=r3&capture=1`, { waitUntil: "domcontentloaded", timeout: 90_000 });
    await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
    const name = width === 390 ? page.getByTestId("r3-phone-stop-name") : page.getByTestId("r3-stop-name");
    await expect(name.first()).toContainText(LONG_NAME);
    await expectNoHorizontalOverflow(page, "the plan day");
    // The name must stay inside its own card, not just inside the page.
    const inside = await name.first().evaluate((el) => {
      const card = el.closest("article")!;
      return el.getBoundingClientRect().right <= card.getBoundingClientRect().right + 1;
    });
    expect(inside, "the long stop name wraps inside its card").toBe(true);
    await shot(page, `stop-wrap-${width}`);
  });
}

for (const width of [1280, 390] as const) {
  test(`P3 Optimize pay sheet at ${width}`, async ({ page }) => {
    test.setTimeout(120_000);
    // A deliberately short phone/desktop viewport: the sheet must overflow its 100dvh cap, not merely reach it.
    await page.setViewportSize({ width, height: width === 390 ? 200 : 900 });
    const email = `e2e-p3-pay-${width}-${Date.now()}@example.com`;
    await registerAndSignIn(page.request, { email, password: "P3Mobile123!", firstName: "P3", lastName: "Pay" }, BASE);

    const today = new Date();
    const end = new Date(today.getTime() + 2 * 86_400_000);
    const trip = await page.request.post(`${BASE}/api/trips`, {
      data: { title: "P3 payment", destination: "Kyoto, Japan", startDate: iso(today), endDate: iso(end) },
    });
    expect(trip.status(), await trip.text()).toBe(201);
    const { id } = await trip.json();
    await page.request.post(`${BASE}/api/trips/${id}/itinerary-items`, {
      data: { title: "P3 payment stop", dayNumber: 1, startTime: "10:00", latitude: "34.9671", longitude: "135.7727" },
    });

    await page.goto(`${BASE}/plans/${id}?surface=r3&capture=1`, { waitUntil: "domcontentloaded", timeout: 90_000 });
    await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("r3-optimize-cta").click();
    const pay = page.getByTestId("r3-pay-panel");
    await expect(pay).toBeVisible({ timeout: 20_000 });

    // The sheet itself genuinely overflows; the primary CTA is reachable without the page growing sideways.
    if (width === 390) {
      const scroller = pay.locator(":scope > div").first();
      const before = await scroller.evaluate((el) => ({ scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }));
      expect(before.scrollHeight, "the pay sheet genuinely overflows").toBeGreaterThan(before.clientHeight);
    }
    await pay.getByTestId("r3-pay-start").scrollIntoViewIfNeeded();
    await expect(pay.getByTestId("r3-pay-start")).toBeVisible();
    await expectNoHorizontalOverflow(page, "the pay sheet");
    await pay.evaluate((el) => el.scrollTo(0, 0));
    // The short viewport is only the overflow proof; the capture is the real phone viewport.
    if (width === 390) await page.setViewportSize({ width: 390, height: 844 });
    await shot(page, `payment-${width}`);
  });
}
