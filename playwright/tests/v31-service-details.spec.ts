/**
 * V31 part 2a - the service (vendor-service) card's Details view, captured from stubbed fixtures. No live data: the
 * Discover payload is fetched once and replayed with one fixture service that carries an image, a description and a
 * website, so the view draws its gallery, place line, text and the full action row.
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://127.0.0.1:5000";
const OUT = path.resolve("playwright/v31-p2a-captures");
const FIXTURE = path.join(path.resolve("playwright/fixtures"), "d1-photo-a.png");
const IMG = `${BASE}/fixtures/d1-photo-a.png`;
const WIDTHS = [1280, 390] as const;

let payloadCache: any = null;

async function stub(page: Page) {
  await page.route("**/fixtures/d1-photo-*.png", async (route) => {
    await route.fulfill({ status: 200, contentType: "image/png", body: fs.readFileSync(FIXTURE) });
  });
  await page.route("**/api/place-photos/**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ photos: [] }) });
  });
  await page.route("**/api/discover/location/**", async (route) => {
    if (!payloadCache) {
      const res = await route.fetch();
      payloadCache = await res.json();
    }
    const json = JSON.parse(JSON.stringify(payloadCache));
    const service = {
      id: "v31-service",
      serviceName: "Fixture Kyoto Tea Ceremony",
      shortDescription:
        "A small tea room in Gion, hosted by a local family. Two seatings a day, six guests each.\n\nThe room is a hundred years old and the host walks you through the whisking.",
      serviceImage: IMG,
      vendorWebsite: "https://example.org/tea",
      city: "Kyoto",
      neighborhoodName: "Gion",
      categoryName: "Tea ceremony",
      price: "4800",
      providerId: "v31-provider",
      providerName: "Fixture Tea House",
      providerHandle: "fixture-tea",
      buyAction: { verb: "book", href: "/services/v31-service" },
      bookingMode: "instant",
    };
    const stamp = (node: any, depth = 0) => {
      if (!node || typeof node !== "object" || depth > 6) return;
      if (Array.isArray(node)) {
        for (const child of node) stamp(child, depth + 1);
        return;
      }
      for (const value of Object.values(node)) if (value && typeof value === "object") stamp(value, depth + 1);
    };
    stamp(json);
    json.services = { data: [service], error: null };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(json) });
  });
}

async function openServiceDetails(page: Page) {
  await page.goto(`${BASE}/discover/location/Kyoto`);
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  const trigger = page.locator('[data-testid^="btn-details-svc-"]').first();
  for (let attempt = 0; attempt < 3 && (await trigger.count()) === 0; attempt++) {
    await page.reload();
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  }
  await expect(trigger).toBeVisible({ timeout: 30_000 });
  await trigger.click();
  const view = page.getByTestId("details-view");
  await expect(view).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => view.evaluate((el) => Number(getComputedStyle(el).opacity)), { timeout: 10_000 }).toBe(1);
  return view;
}

for (const width of WIDTHS) {
  test(`V31 service Details at ${width}`, async ({ page }) => {
    test.setTimeout(120_000);
    fs.mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
    await stub(page);
    const view = await openServiceDetails(page);
    await expect(view.getByTestId("details-title")).toHaveText("Fixture Kyoto Tea Ceremony");
    await expect(view.getByTestId("details-place")).toContainText("Kyoto");
    await expect(view.getByTestId("details-teaser")).toHaveCount(2);
    const slots = await view
      .locator('[data-testid^="details-action-slot-"]')
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")));
    expect(slots).toEqual(expect.arrayContaining(["details-action-slot-add", "details-action-slot-book", "details-action-slot-save"]));
    const overflow = await view.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
    expect(overflow.sw).toBeLessThanOrEqual(overflow.cw);
    await page.screenshot({ path: path.join(OUT, `service-details-${width}.png`) });
  });
}
