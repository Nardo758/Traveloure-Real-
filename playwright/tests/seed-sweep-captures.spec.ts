/**
 * Seed photo sweep captures (ledger `2026-11-30-listing-stock-photo-sweep`, REVIEW 1 item 3).
 *
 * CI-produced, not a local script: the artifact `seed-sweep-captures-<sha>` is uploaded by `.github/workflows/
 * dev-server-gates.yml`, so Claude can open the same images the runner saw.
 *
 * Four images at 1280 and 390:
 *   services-grid-<w>.png      the /services grid, with the first card framed whole
 *   service-card-<w>.png       that ONE card on its own, so the no-photo band is visible at full size
 *   listing-page-<w>.png       the listing page the first card opens
 *   listing-page-top-<w>.png   the listing page's first screen (the panel the title sits beside)
 *
 * The seed sweep emptied the listing photos, so what these document is the NO-PHOTO state: the card's flat band and
 * the listing page's title panel. The next lane removes both; these are the "before" of that change.
 */
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5000";
const OUT = path.resolve("playwright/seed-sweep-captures");
fs.mkdirSync(OUT, { recursive: true });

/** Direct navigation in CI (the production bundle serves SPA routes); client-side when only "/" is served. */
async function gotoRoute(page: import("@playwright/test").Page, route: string) {
  await page.goto(`${BASE}${route}`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.waitForTimeout(1200);
  if ((await page.locator("body").innerText()).trim().length < 40) {
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 90_000 });
    await page.waitForTimeout(1200);
    await page.evaluate((r) => {
      history.pushState({}, "", r);
      dispatchEvent(new PopStateEvent("popstate"));
    }, route);
    await page.waitForTimeout(2000);
  }
}

for (const width of [1280, 390] as const) {
  test(`seed sweep: services grid and one listing page at ${width}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });

    await gotoRoute(page, "/services");
    const firstCard = page.locator('[data-testid^="card-service-"]').first();
    await expect(firstCard).toBeVisible({ timeout: 45_000 });
    // Let the card's own layout settle before framing it.
    await page.waitForTimeout(800);

    // Frame the grid so the FIRST card is whole in the shot: the ruling asks for at least one full card visible.
    await firstCard.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `services-grid-${width}.png`), fullPage: false });
    await firstCard.screenshot({ path: path.join(OUT, `service-card-${width}.png`) });

    const link = firstCard.locator('[data-testid^="link-service-"]').first();
    const href = await link.getAttribute("href");
    expect(href, "the card opens a listing page").toBeTruthy();
    await gotoRoute(page, href!);
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 45_000 });
    await page.waitForTimeout(800);

    await page.screenshot({ path: path.join(OUT, `listing-page-${width}.png`), fullPage: true });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `listing-page-top-${width}.png`), fullPage: false });
  });
}
