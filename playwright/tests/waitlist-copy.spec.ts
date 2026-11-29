/**
 * Waitlist copy: three forms, role-specific consent labels, expert send enablement, and both
 * traveler success variants at 1280 and 390.
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:5000";
const OUT = path.resolve("playwright/waitlist-copy-captures");
fs.mkdirSync(OUT, { recursive: true });

async function stub(page: Page) {
  await page.route("**/api/waitlist", (route) => {
    if (route.request().method() === "POST") return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    return route.continue();
  });
  await page.route("**/api/public/live-markets*", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ marketKeys: ["kyoto"], launch: "kyoto", live: ["kyoto"], beta: [], dates: {} }) }),
  );
  await page.route("**/api/experts?location=Kyoto", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
}

async function open(page: Page, width: number) {
  await stub(page);
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.goto(`${BASE_URL}/kyoto`, { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("form-waitlist")).toBeVisible({ timeout: 30_000 });
}

const labelText = async (page: Page, id: string) =>
  (await page.getByTestId(`label-${id}`).locator("..").innerText()).replace(/\s+/g, " ").trim();

for (const width of [1280, 390] as const) {
  test(`waitlist forms, consent labels and expert enablement at ${width}`, async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, width);

    await expect(page.getByTestId("label-waitlist-consent")).toHaveText("Join the Kyoto list.");
    expect(await labelText(page, "waitlist-consent")).toBe("Join the Kyoto list. See our Privacy Policy.");
    await expect(page.getByTestId("label-provider-consent")).toHaveText("Contact me about joining Traveloure.");
    expect(await labelText(page, "provider-consent")).toBe("Contact me about joining Traveloure. See our Privacy Policy.");
    await expect(page.getByTestId("label-expert-consent")).toHaveText("Contact me about joining Traveloure.");
    expect(await labelText(page, "expert-consent")).toBe("Contact me about joining Traveloure. See our Privacy Policy.");
    await expect(page.getByTestId("input-provider-city")).toHaveCount(0);

    await page.addStyleTag({ content: 'header, [class*="sticky"][class*="top-0"] { display: none !important; }' });
    for (const [name, id] of [["traveler", "form-waitlist"], ["provider", "form-provider-waitlist"], ["expert", "form-expert-waitlist"]] as const) {
      await page.getByTestId(id).scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.getByTestId(id).screenshot({ path: path.join(OUT, `waitlist-${name}-form-${width}.png`) });
    }

    const send = page.getByTestId("button-expert-waitlist-send");
    await expect(send).toHaveText("Send application");
    await expect(send).toBeDisabled();
    await page.getByTestId("input-expert-name").fill("Mika Tanaka");
    await page.getByTestId("input-expert-email").fill("mika@example.com");
    await page.getByTestId("input-expert-city").selectOption("kyoto");
    await expect(send).toBeEnabled();
    await page.getByTestId("form-expert-waitlist").screenshot({ path: path.join(OUT, `waitlist-expert-form-enabled-${width}.png`) });
  });

  test(`traveler success without a trip field at ${width}`, async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, width);
    await page.getByTestId("input-waitlist-name").fill("Aiko Mori");
    await page.getByTestId("input-waitlist-email").fill("aiko@example.com");
    await page.getByTestId("button-waitlist-join").click();
    const done = page.getByTestId("text-waitlist-done");
    await expect(done).toBeVisible();
    await expect(done).toHaveText("You're on the Kyoto waitlist.");
    await page.addStyleTag({ content: 'header, [class*="sticky"][class*="top-0"] { display: none !important; }' });
    await done.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await done.screenshot({ path: path.join(OUT, `waitlist-success-short-${width}.png`) });
  });

  test(`traveler short success with the email box ticked at ${width}`, async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, width);
    await page.getByTestId("input-waitlist-name").fill("Aiko Mori");
    await page.getByTestId("input-waitlist-email").fill("aiko@example.com");
    await page.getByTestId("checkbox-waitlist-consent").click();
    await page.getByTestId("button-waitlist-join").click();
    const done = page.getByTestId("text-waitlist-done");
    await expect(done).toHaveText("You're on the Kyoto waitlist. We'll email you when Traveloure opens for Kyoto.");
    await page.addStyleTag({ content: 'header, [class*="sticky"][class*="top-0"] { display: none !important; }' });
    await done.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await done.screenshot({ path: path.join(OUT, `waitlist-success-short-optin-${width}.png`) });
  });

  test(`traveler success with a trip field at ${width}`, async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, width);
    await page.getByTestId("input-waitlist-name").fill("Aiko Mori");
    await page.getByTestId("input-waitlist-email").fill("aiko@example.com");
    await page.getByTestId("input-waitlist-city").fill("Osaka");
    await page.getByTestId("button-waitlist-join").click();
    const done = page.getByTestId("text-waitlist-done");
    await expect(done).toContainText("Thanks for telling us about your trip.");
    await page.addStyleTag({ content: 'header, [class*="sticky"][class*="top-0"] { display: none !important; }' });
    await done.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await done.screenshot({ path: path.join(OUT, `waitlist-success-full-${width}.png`) });
  });
}
