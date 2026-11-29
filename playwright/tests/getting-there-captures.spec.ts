/**
 * G1: the "Getting there" card for each transport-provision answer, at 1280 and 390.
 * Creates throwaway drafts over the owner API and deletes them in the finally block.
 */
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:5000";
const OUT = path.resolve("playwright/g1-getting-there-captures");
fs.mkdirSync(OUT, { recursive: true });

const PROVIDER_EMAIL = "kyoto-interpreter@traveloure.test";
const PROVIDER_PASSWORD = "TestPass123!";
const ANSWERS = ["pickup_included", "pickup_available", "meet_at_point", "not_applicable", "unanswered"] as const;

async function loginProvider(page: Page) {
  const resp = await page.request.post(`${BASE_URL}/api/auth/login`, {
    headers: { "Content-Type": "application/json" },
    data: { email: PROVIDER_EMAIL, password: PROVIDER_PASSWORD },
  });
  expect(resp.ok(), `login failed: ${resp.status()}`).toBeTruthy();
}

async function createFixture(req: APIRequestContext, answer: (typeof ANSWERS)[number]): Promise<string> {
  const provision = answer === "unanswered" ? "" : answer;
  const pickup = provision === "pickup_included" || provision === "pickup_available";
  const res = await req.post(`${BASE_URL}/api/provider/services`, {
    headers: { "Content-Type": "application/json" },
    data: {
      serviceName: `G1 getting-there fixture ${answer}`,
      description: `G1 capture fixture ${answer}`,
      price: "150.00",
      priceType: "fixed",
      deliveryMethod: "in_person",
      meetingPoint: "Kyoto Station, Karasuma exit",
      status: "draft",
      location: "Kyoto",
      ...(provision ? { transportProvision: provision } : {}),
      pickupAvailable: pickup,
      pickupAddress: pickup ? "Kyoto Station, Karasuma exit" : null,
      pickupCoverageMode: pickup ? "radius" : null,
      serviceRadius: pickup ? 20 : 0,
    },
  });
  expect(res.status(), `fixture create failed: ${await res.text()}`).toBe(201);
  return (await res.json()).id as string;
}

for (const answer of ANSWERS) {
  test(`G1 Getting there — ${answer}`, async ({ page }) => {
    test.setTimeout(120_000);
    await loginProvider(page);
    const serviceId = await createFixture(page.request, answer);
    try {
      await page.goto(`${BASE_URL}/provider/services/${serviceId}/edit?step=logistics`, { waitUntil: "networkidle", timeout: 30_000 });
      const step4 = page.getByTestId("button-step-4");
      await expect(step4).toHaveAttribute("data-step-key", "logistics", { timeout: 20_000 });
      await step4.click();
      const card = page.getByTestId("card-getting-there");
      await expect(card).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId("select-transport-provision")).toContainText(
        answer === "pickup_included" ? "Pickup included" : answer === "pickup_available" ? "Pickup available" : answer === "meet_at_point" ? "Meet at the meeting point" : answer === "not_applicable" ? "Not applicable" : "Not answered",
      );
      for (const width of [1280, 390] as const) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await card.scrollIntoViewIfNeeded();
        await page.waitForTimeout(250);
        await card.screenshot({ path: path.join(OUT, `getting-there-${answer}-${width}.png`) });
      }
      console.log(`[g1-getting-there] ${answer} captured`);
    } finally {
      await page.request.delete(`${BASE_URL}/api/provider/services/${serviceId}`).catch(() => {});
    }
  });
}
