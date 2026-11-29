/**
 * U8b / board V8a - the pay step over the plan, in flight.
 *
 * Proves the money rules: ONE press makes exactly ONE gate request, and BOTH controls (the card's CTA and the panel's
 * button) are disabled while the charge is in flight. The gate is intercepted and delayed so the in-flight state can be
 * photographed; no charge is completed in the test.
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { registerAndSignIn } from "../utils/auth";

const BASE = process.env.BASE_URL || "http://127.0.0.1:5000";
const OUT = path.resolve("playwright/v31-captures");
const uid = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

async function seededTrip(page: Page): Promise<string> {
  await registerAndSignIn(
    page.request,
    { email: `e2e-u8b-${uid()}@example.com`, password: "PayStep123!", firstName: "Pay", lastName: "Step" },
    BASE,
  );
  const trip = await page.request.post(`${BASE}/api/trips`, {
    data: { title: "Kyoto in spring", destination: "Kyoto, Japan", startDate: "2027-04-01", endDate: "2027-04-03" },
  });
  expect(trip.status(), await trip.text()).toBe(201);
  const { id } = await trip.json();
  for (const stop of [
    { title: "Fushimi Inari Shrine", dayNumber: 1, startTime: "09:00", latitude: "34.9671", longitude: "135.7727" },
    { title: "Kiyomizu-dera", dayNumber: 2, startTime: "09:00", latitude: "34.9949", longitude: "135.785" },
  ]) {
    const res = await page.request.post(`${BASE}/api/trips/${id}/itinerary-items`, { data: stop });
    expect([200, 201], await res.text()).toContain(res.status());
  }
  return id as string;
}

for (const width of [1280, 390] as const) {
  test(`U8b pay step at ${width}: one press, one gate request, both controls off in flight`, async ({ page }) => {
    test.setTimeout(180_000);
    fs.mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });

    let gateRequests = 0;
    await page.route("**/api/optimization-payments", async (route) => {
      gateRequests += 1;
      await new Promise((r) => setTimeout(r, 4000)); // hold the charge so the disabled state is real
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ kind: "unavailable", unavailable: true }),
      });
    });

    const tripId = await seededTrip(page);
    const tripJson = await (await page.request.get(`${BASE}/api/trips/${tripId}`)).text();
    const modeJson = await (await page.request.get(`${BASE}/api/public/signup-mode`)).text().catch(() => "n/a");
    await page.goto(`${BASE}/plans/${tripId}?surface=r3&capture=1`);
    await expect(page.getByTestId("r3-optimize-card")).toBeVisible({ timeout: 30_000 });

    // the panel opens over the plan, on the card's own CTA
    await page.getByTestId("r3-optimize-cta").click();
    await expect(page.getByTestId("r3-pay-panel")).toBeVisible();
    await expect(page.getByTestId("r3-pay-heading")).toContainText("What Optimize found in your plan");
    await page.screenshot({ path: path.join(OUT, `pay-step-${width}.png`) });

    const cardCta = page.getByTestId("r3-optimize-cta");
    const payBtn = page.getByTestId("r3-pay-start");
    await payBtn.click();
    // in flight: the panel button is disabled and the card's CTA behind it is off too
    await expect(payBtn).toBeDisabled();
    await expect(cardCta).toHaveAttribute("aria-disabled", "true");
    await page.screenshot({ path: path.join(OUT, `pay-step-inflight-${width}.png`) });

    // a second press cannot slip through while the first is in flight
    await payBtn.click({ force: true }).catch(() => {});
    await expect.poll(() => gateRequests, { timeout: 10_000 }).toBe(1);
    expect(gateRequests, "one press = exactly one gate request").toBe(1);
  });
}

/** Money rule 1: a plan with no dates never reaches the gate. */
test("U8b: a no-dates plan never reaches the gate", async ({ page }) => {
  test.setTimeout(120_000);
  let gateRequests = 0;
  await page.route("**/api/optimization-payments", async (route) => {
    gateRequests += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ unavailable: true }) });
  });
  await registerAndSignIn(
    page.request,
    { email: `e2e-u8b-nodates-${uid()}@example.com`, password: "PayStep123!", firstName: "No", lastName: "Dates" },
    BASE,
  );
  const trip = await page.request.post(`${BASE}/api/trips`, {
    data: { title: "Date-less plan", destination: "Kyoto, Japan" },
  });
  expect(trip.status(), await trip.text()).toBe(201);
  const { id } = await trip.json();
  await page.request.post(`${BASE}/api/trips/${id}/itinerary-items`, {
    data: { title: "Somewhere", dayNumber: 1, startTime: "09:00", latitude: "34.9671", longitude: "135.7727" },
  });
  // The server stamps default dates on a new trip, so the payload is stubbed date-less to prove the refusal itself.
  await page.route("**/api/trips/**/plancard**", async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    for (const key of ["startDate", "endDate"]) if (key in json) json[key] = null;
    for (const key of ["startDate", "endDate"]) if (json.trip && key in json.trip) json.trip[key] = null;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(json) });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/plans/${id}?surface=r3&capture=1`);
  const cta = page.getByTestId("r3-optimize-cta");
  await expect(cta).toBeVisible({ timeout: 30_000 });
  await expect(cta).toHaveAttribute("aria-disabled", "true");
  await cta.click({ force: true }).catch(() => {});
  await page.waitForTimeout(1500);
  expect(gateRequests, "the gate is never asked").toBe(0);
});
