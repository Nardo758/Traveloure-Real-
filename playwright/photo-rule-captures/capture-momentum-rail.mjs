/**
 * Momentum rail captures (ledger `2026-11-29-momentum-commons`).
 *
 * The rail is hidden at launch (`liveRailCities` needs more than one live market), so this is a TEST-ONLY stub:
 * `page.route` answers `/api/public/live-markets` with every operating market key and passes the real
 * `/api/travelpulse/cities` payload through. The rail shows four tiles at a time and rotates every 8s, so each
 * width is captured six times — 24 tile-slots covering all 21 cities, which is the crop check Claude review 1 asked
 * for. No production flag, no code path changed.
 */
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5006";
const OUT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", "..", "shots", "momentum-rail");
fs.mkdirSync(OUT, { recursive: true });

const MARKETS = [
  "kyoto", "goa", "mumbai", "jaipur", "edinburgh", "porto", "bogota",
  "bali", "bangkok", "barcelona", "cape-town", "cartagena", "dubai", "goa", "lisbon",
  "london", "marrakech", "new-york", "paris", "rome", "sydney", "tokyo",
];

const browser = await chromium.launch();
for (const width of [1280, 390]) {
  const page = await browser.newPage({ viewport: { width, height: 1400 }, deviceScaleFactor: 1 });
  await page.route("**/api/public/live-markets", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ marketKeys: [...new Set(MARKETS)] }) }),
  );
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await page.waitForTimeout(4000);
  const rail = page.locator('[data-testid="cities-rail"]').first();
  if ((await rail.count()) === 0) {
    console.log(`MISS rail @${width}`);
    await page.close();
    continue;
  }
  await rail.scrollIntoViewIfNeeded({ timeout: 20_000 });
  for (let frame = 1; frame <= 6; frame++) {
    await page.waitForTimeout(frame === 1 ? 800 : 8200);
    await rail.screenshot({ path: path.join(OUT, `rail-${width}-${frame}.png`) });
    console.log(`ok rail @${width} frame ${frame}`);
  }
  await page.close();
}
await browser.close();
