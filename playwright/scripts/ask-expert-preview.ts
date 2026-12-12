/**
 * Ask an expert preview (screenshots only). Test-only.
 *
 * Intercepts GET /api/expert-availability?city=Kyoto and returns {available:true} for this browser
 * context only. It creates no user, expert, flag or DB row and sends nothing. A real signed-out
 * click stops at the existing sign-in gate; capture that.
 *
 * Run: npx tsx playwright/scripts/ask-expert-preview.ts
 */
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "@playwright/test";

const BASE = process.env.DISCOVER_BASE_URL?.replace(/\/$/, "") || "http://localhost:5055";
const FEED = `${BASE}/discover/location/Kyoto`;
const OUT = "deepseek-rebuild-pack/shots/fix-batch-3/ask-expert-preview";

async function openDetails(page: Page, title: string) {
  const tile = page.locator(`[data-title=${JSON.stringify(title)}]`).first();
  await tile.locator('[data-testid^="bento-details-"]').click();
  await page.waitForSelector('[data-testid="details-view"]', { state: "visible", timeout: 8000 });
  await page.waitForTimeout(500);
}

async function capture(width: number, title: string, suffix: string) {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 } });
  await context.route("**/api/expert-availability*", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ available: true }) });
  });
  const page = await context.newPage();
  await page.goto(FEED, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-bento-container]", { timeout: 30000 });
  await page.waitForTimeout(2000);
  await openDetails(page, title);
  const ask = page
    .locator('[data-testid^="btn-details-ask-"]:visible, [data-testid="event-details-ask"]:visible')
    .first();
  await ask.waitFor({ state: "visible", timeout: 8000 });
  await page.screenshot({ path: `${OUT}/${suffix}-${width}-row.png` });
  await ask.hover();
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/${suffix}-${width}-hover.png` });
  console.log(JSON.stringify({
    width,
    title,
    label: (await ask.textContent())?.trim(),
    testid: await ask.getAttribute("data-testid"),
    className: await ask.getAttribute("class"),
  }));
  await ask.click();
  await page.waitForTimeout(1200);
  const what = await page.evaluate(() => ({
    signIn: !!document.querySelector('[data-testid="modal-sign-in"]'),
    chooser: !!document.querySelector('[data-testid="ask-expert-chooser"]'),
    dialog: !!document.querySelector('[role="dialog"]'),
    body: document.body.innerText.slice(0, 300),
  }));
  console.log(JSON.stringify({ width, title, afterClick: what }));
  await page.screenshot({ path: `${OUT}/${suffix}-${width}-click.png` });
  await browser.close();
}

mkdirSync(OUT, { recursive: true });
await capture(1280, "Tenryu-ji", "ask-place");
await capture(390, "Tenryu-ji", "ask-place");
await capture(1280, "Autumn evenings at Kodai-ji", "ask-event");
await capture(390, "Autumn evenings at Kodai-ji", "ask-event");
console.log("no service tile exists after the fixture purge; nothing to capture for a service");
