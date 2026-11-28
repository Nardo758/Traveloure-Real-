/**
 * Kyoto gem covers (ledger `2026-11-28-kyoto-gem-commons-covers`): three cards whose photo and credit migration 446
 * rewrote on this database — Kibune, Kibune Shrine and Tofuku-ji Temple, all seeded by the gem_id overlay.
 * Captured at 1280 and 390 from the running dev server, whose boot applied 446.
 */
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5004";
const OUT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", "..", "shots", "kyoto-covers");
fs.mkdirSync(OUT, { recursive: true });

const CARDS = [
  { title: "Kibune", slug: "kibune" },
  { title: "Kibune Shrine", slug: "kibune-shrine" },
  { title: "Tofuku-ji Temple", slug: "tofukuji" },
];

const browser = await chromium.launch();
for (const width of [1280, 390]) {
  const page = await browser.newPage({ viewport: { width, height: 1200 }, deviceScaleFactor: 1 });
  await page.goto(`${BASE}/discover/location/Kyoto`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await page.waitForTimeout(3500);
  for (const card of CARDS) {
    const heading = page.locator("h3", { hasText: card.title }).first();
    if ((await heading.count()) === 0) {
      console.log(`MISS ${card.slug} @${width}`);
      continue;
    }
    const box = heading.locator("xpath=ancestor::div[contains(@class,'rounded')][1]");
    const target = (await box.count()) > 0 ? box : heading;
    await target.scrollIntoViewIfNeeded({ timeout: 20_000 });
    await page.waitForTimeout(500);
    await target.screenshot({ path: path.join(OUT, `${card.slug}-${width}.png`) });
    console.log(`ok ${card.slug} @${width}`);
  }
  await page.close();
}
await browser.close();
