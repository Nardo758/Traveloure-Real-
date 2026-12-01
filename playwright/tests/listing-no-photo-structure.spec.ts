/**
 * Listing no-photo structure + macron rendering (ledger `2026-11-30-listing-no-photo`).
 *
 * Structural, not cosmetic: these assertions FAIL if the 140px band comes back on the card, if the gradient panel
 * returns to a listing hero that has no `serviceImage`, or if a title stops using the macron fallback face.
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
  test(`no-photo structure and macron face at ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });

    // ---- card: no band, no photo element, chip row present
    await gotoRoute(page, "/services");
    const card = page.locator('[data-testid^="card-service-"]').first();
    await expect(card).toBeVisible({ timeout: 45_000 });

    await expect(card.locator("img")).toHaveCount(0);
    await expect(card.locator('[data-testid^="chip-service-type-"]')).toHaveCount(1);
    // the band was a fixed 140px block; nothing inside the card may be exactly that tall
    const tall = await card.evaluate((el) =>
      [...el.querySelectorAll("*")].filter((n) => Math.round((n as HTMLElement).getBoundingClientRect().height) === 140).length,
    );
    expect(tall, "no 140px placeholder band inside the card").toBe(0);

    // ---- title stack + the face actually loaded
    const title = card.locator("h4").first();
    const stack = await title.evaluate((el) => getComputedStyle(el).fontFamily);
    expect(stack.startsWith('"Fraunces Macron"'), `title stack starts with the macron face: ${stack}`).toBe(true);
    // The face loads on demand and only when a macron glyph is asked for; force that request before reading its status,
    // so "unloaded" means the asset is broken, not that the first card happened to have no macron in view.
    await page.evaluate(async () => {
      await document.fonts.load('400 16px "Fraunces Macron"', "\u0101");
      await document.fonts.ready;
    });
    const faces = await page.evaluate(() => {
      const f = [...document.fonts].find((x) => x.family.replace(/"/g, "") === "Fraunces Macron");
      return f ? { range: f.unicodeRange, status: f.status } : null;
    });
    expect(faces, "the macron face is registered").not.toBeNull();
    expect(faces!.range).toContain("U+101");
    expect(faces!.status).toBe("loaded");

    // ---- Wafū renders attached: measured width differs from pure Fraunces
    const wafu = page.locator('[data-testid^="card-service-"]').filter({ hasText: "Waf\u016b" }).first();
    if (await wafu.count()) {
      const measured = await wafu.locator("h4").evaluate((el) => {
        const s = getComputedStyle(el);
        const withFallback = el.getBoundingClientRect().width;
        const probe = document.createElement("span");
        probe.style.font = `${s.fontWeight} ${s.fontSize} Fraunces`;
        probe.style.position = "absolute";
        probe.style.visibility = "hidden";
        probe.textContent = el.textContent;
        document.body.appendChild(probe);
        const withoutFallback = probe.getBoundingClientRect().width;
        probe.remove();
        return { withFallback, withoutFallback };
      });
      expect(measured.withFallback).not.toBe(measured.withoutFallback);
      await wafu.screenshot({ path: path.join(OUT, `wafu-card-${width}.png`) });
      await wafu.locator("h4").screenshot({ path: path.join(OUT, `wafu-title-${width}.png`) });
      const href = await wafu.locator('[data-testid^="link-service-"]').first().getAttribute("href");
      if (href) {
        await gotoRoute(page, href);
        const hero = page.getByTestId("service-hero");
        await expect(hero).toBeVisible({ timeout: 45_000 });
        // no photo → no gradient panel: the hero must have exactly one child block (the title column)
        const children = await hero.evaluate((el) => el.children.length);
        expect(children, "hero has no empty photo panel").toBe(1);
        await page.screenshot({ path: path.join(OUT, `listing-page-${width}.png`) });
        await hero.screenshot({ path: path.join(OUT, `wafu-listing-${width}.png`) });
      }
    }
  });
}
