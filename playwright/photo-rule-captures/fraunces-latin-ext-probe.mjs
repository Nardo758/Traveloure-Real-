/**
 * Fraunces latin-ext probe (ledger `2026-11-30-listing-no-photo`).
 *
 * Ruling: load Fraunces WITH the latin-ext subset first and re-capture the Wafū card. Only if the macron still comes from
 * a fallback glyph do we report and switch fonts. This proves which font file actually rendered the ū, from the
 * browser's own font-loading log, and captures the card at 3x so the mark is unambiguous.
 */
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5012";
const OUT = path.resolve("playwright/seed-photo-collapse/fraunces-latin-ext");
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 3 });

// Record every font file the browser fetches, so the report names the actual subset and URL.
const fonts = [];
page.on("response", (r) => {
  if (/fonts\.gstatic\.com/.test(r.url())) fonts.push({ url: r.url(), status: r.status() });
});

await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
await page.evaluate(() => {
  history.pushState({}, "", "/services");
  dispatchEvent(new PopStateEvent("popstate"));
});
await page.waitForTimeout(3500);
// Force the exact characters, then wait for the font faces to settle.
await page.evaluate(async () => {
  await document.fonts.load('15px Fraunces', 'Waf\u016b \u014dsaka');
  await document.fonts.ready;
});
await page.waitForTimeout(1200);

const info = await page.evaluate(() => {
  const faces = [...document.fonts]
    .filter((f) => /fraunces/i.test(f.family))
    .map((f) => ({ family: f.family, weight: f.weight, style: f.style, status: f.status, unicodeRange: f.unicodeRange }));
  return { faces, loadedCheck: document.fonts.check('15px Fraunces') };
});

const card = page.locator('[data-testid^="card-service-"]').filter({ hasText: "Waf\u016b" }).first();
let captured = false;
if (await card.count()) {
  await card.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await card.locator("h4").screenshot({ path: path.join(OUT, "wafu-card-title-after-latin-ext-3x.png") });
  await card.screenshot({ path: path.join(OUT, "wafu-card-after-latin-ext-3x.png") });
  captured = true;
}

fs.writeFileSync(
  path.join(OUT, "probe.json"),
  JSON.stringify({ base: BASE, captured, fonts, faces: info.faces, loadedCheck: info.loadedCheck }, null, 1),
  "utf8",
);
console.log(JSON.stringify({ captured, fontFiles: fonts.length, latinExt: fonts.filter((f) => /latin-ext|0100/.test(f.url)).length, faces: info.faces.length }, null, 1));
console.log(fonts.map((f) => f.url).join("\n"));
await browser.close();
