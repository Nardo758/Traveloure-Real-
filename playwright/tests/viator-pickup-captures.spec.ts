/** Viator pickup mapping: the Details view's existing transportFact row, at 1280 and 390. */
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:5000";
const OUT = path.resolve("playwright/viator-pickup-captures");
fs.mkdirSync(OUT, { recursive: true });

for (const width of [1280, 390] as const) {
  test(`Viator details pickup row at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto(`${BASE}/capture/viator-details`, { waitUntil: "networkidle", timeout: 90_000 });
    const view = page.getByTestId("details-view");
    await expect(view).toBeVisible();
    await expect(view).toContainText("Transport");
    await expect(view).toContainText("Pickup included");
    await expect(view).toContainText("Kyoto Station, Karasuma exit");
    await view.screenshot({ path: path.join(OUT, `viator-details-${width}.png`) });
  });
}
