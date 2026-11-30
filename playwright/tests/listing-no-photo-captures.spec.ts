/**
 * Listing no-photo collapse captures (ledger `2026-12-01-listing-no-photo`).
 *
 * The "before" of this pair is in the previous lane's artifact (`seed-sweep-captures-…`, run 46443787750): the 140px
 * placeholder band on every card, and the gradient panel filling half the listing hero. This spec captures the "after".
 *
 * Eight images, at 1280 and 390:
 *   services-grid-<w>.png      the grid, framed so the first card is whole
 *   service-card-<w>.png       that card alone — slim chip + "New" row, no band
 *   wafu-card-<w>.png          the "Wafū" card, the one whose macron drew detached
 *   listing-page-<w>.png       the listing page it opens — title spanning the full width, no gradient panel
 *   wafu-listing-<w>.png       the Wafū listing's title block, at full size
 */
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5000";
const OUT = path.resolve("playwright/seed-photo-collapse");
fs.mkdirSync(OUT, { recursive: true });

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
  test(`listing no-photo collapse at ${width}`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });

    await gotoRoute(page, "/services");
    const firstCard = page.locator('[data-testid^="card-service-"]').first();
    await expect(firstCard).toBeVisible({ timeout: 45_000 });
    await page.waitForTimeout(800);

    // No 140px band: the card is now header-row + body, so it is much shorter than the old band did.
    await firstCard.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `services-grid-${width}.png`), fullPage: false });
    await firstCard.screenshot({ path: path.join(OUT, `service-card-${width}.png`) });

    // The Wafū card, the reason the macron lane exists.
    const wafu = page.locator('[data-testid^="card-service-"]').filter({ hasText: "Waf\u016b" }).first();
    if (await wafu.count()) {
      await wafu.scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      await wafu.screenshot({ path: path.join(OUT, `wafu-card-${width}.png`) });
      const href = await wafu.locator('[data-testid^="link-service-"]').first().getAttribute("href");
      if (href) {
        await gotoRoute(page, href);
        await expect(page.getByTestId("service-hero")).toBeVisible({ timeout: 45_000 });
        await page.waitForTimeout(900);
        await page.screenshot({ path: path.join(OUT, `listing-page-${width}.png`), fullPage: false });
        await page.getByTestId("service-hero").screenshot({ path: path.join(OUT, `wafu-listing-${width}.png`) });
      }
    } else {
      const href = await firstCard.locator('[data-testid^="link-service-"]').first().getAttribute("href");
      await gotoRoute(page, href!);
      await expect(page.getByTestId("service-hero")).toBeVisible({ timeout: 45_000 });
      await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(OUT, `listing-page-${width}.png`), fullPage: false });
      await page.getByTestId("service-hero").screenshot({ path: path.join(OUT, `wafu-listing-${width}.png`) });
    }
  });
}
