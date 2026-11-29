/**
 * V31 part 2a - the service (vendor-service) card's Details view, captured from a stubbed payload. The fixture needs the
 * fields the feed reads to place the card: `neighborhood` (the slug the neighbourhood sections match), `serviceType`, and
 * a provider, plus the image/description/website the view draws.
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://127.0.0.1:5000";
const OUT = path.resolve("playwright/v31-captures");
const FIXTURE = path.join(path.resolve("playwright/fixtures"), "d1-photo-a.png");
const IMG = `${BASE}/images/landing/hero-kyoto-temple.jpg`;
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
    json.services = {
      data: [
        {
          id: "v31-service",
          serviceName: "Fixture Kyoto Tea Ceremony",
          shortDescription: "SHORT-DESC only: a tea room.",
          description:
            "FULL-DESC one: a small tea room in Gion, hosted by a local family, two seatings a day and six guests each.\n\nFULL-DESC two: the room is a hundred years old and the host walks you through the whisking.",
          serviceImage: IMG,
          vendorWebsite: "https://example.org/tea",
          city: "Kyoto",
          neighborhood: "gion",
          neighborhoodName: "Gion",
          serviceType: "tea",
          categoryName: "Tea ceremony",
          providerId: "v31-provider",
          providerName: "Fixture Tea House",
          price: "4800",
          transportProvision: "pickup_included",
          pickupAddress: "Gion tea house, 4F",
        },
      ],
      error: null,
    };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(json) });
  });
}

async function openServiceDetails(page: Page) {
  await page.goto(`${BASE}/discover/location/Kyoto`);
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  const trigger = page.locator('[data-testid^="btn-more-info-svc-"]').first();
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
    await expect(view.getByTestId("details-text")).toHaveCount(2);
    const text = await view.getByTestId("details-text").first().innerText();
    expect(text).toContain("FULL-DESC one");
    expect(await view.getByTestId("details-text").allInnerTexts()).not.toContain("SHORT-DESC only: a tea room.");
    await expect(view.getByTestId("details-place")).toContainText("Hosted by Fixture Tea House");
    const slots = await view
      .locator('[data-testid^="details-action-slot-"]')
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")));
    // the row draws Add and Book at both widths; Save joins it only at 1280 (390 parks the rest under "...")
    // board order: Add, Ask pinned at both widths; Book and Save join them in the 1280 row
    await expect(view.getByTestId("details-facts")).toContainText("Pickup included");
    await expect(view.getByTestId("details-facts")).toContainText("Gion tea house, 4F");
    expect(slots).toEqual(expect.arrayContaining(["details-action-slot-add", "details-action-slot-ask"]));
    if (width === 1280) {
      expect(slots).toContain("details-action-slot-book");
      expect(slots).toContain("details-action-slot-save");
    }
    const overflow = await view.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
    expect(overflow.sw).toBeLessThanOrEqual(overflow.cw);
    await page.screenshot({ path: path.join(OUT, `service-details-${width}.png`) });
  });
}
