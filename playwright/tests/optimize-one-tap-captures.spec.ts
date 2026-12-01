/**
 * Optimize one-tap saved-card captures (ledger `2026-11-30-optimize-one-tap`).
 *
 * Three states of the pay panel at 1280 and 390, all against a real seeded plan:
 *   saved-card-<w>.png     the default vaulted card ("Visa ••4242"), the one-tap press, and "Use a different card"
 *   decline-<w>.png        the same panel after the card is declined: the reason in place, press usable again
 *   no-saved-card-<w>.png  no vaulted default: today's cell and its stamped line, untouched
 *
 * THE CARD IS A FIXTURE, THE REST IS NOT. `/api/me/payment-methods` is stubbed because a vaulted card cannot exist in
 * CI (Stripe is a stub key there) and this lane must not invent one by charging; the stub returns the same display
 * fields FP-1 serves (`brand`, `last4`, `wallet`). `/api/optimization-payments` is stubbed for the DECLINE only —
 * a decline cannot be provoked for real without a card. The fee, the plan, the gate and the copy are the real ones.
 *
 * Assertions run BEFORE each shutter: a cell that does not exist fails the run instead of photographing nothing.
 */
import { test, expect, type Cookie, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { assertAuthenticatedSession, registerAndSignIn } from "../utils/auth";

const BASE = process.env.BASE_URL || "http://localhost:5000";
const OUT = path.resolve("playwright/optimize-one-tap-captures");
fs.mkdirSync(OUT, { recursive: true });

const OWNER = { email: "optimize-one-tap@traveloure.test", password: "OptimizeOneTap123!" };

const VISA = {
  id: "pm_fixture_visa",
  type: "card",
  brand: "visa",
  last4: "4242",
  expMonth: 12,
  expYear: 2030,
  wallet: null,
  email: null,
};

let tripId = "";
/** The owner's session, applied to each test's own browser context (the fixture's context opens before `beforeAll`). */
let cookies: Cookie[] = [];

test.beforeAll(async ({ playwright }) => {
  const ctx = await playwright.request.newContext({ baseURL: BASE });
  try {
    await registerAndSignIn(ctx, { email: OWNER.email, password: OWNER.password, firstName: "One", lastName: "Tap" }, BASE);
    await assertAuthenticatedSession(ctx, OWNER.email);
    cookies = (await ctx.storageState()).cookies;
    const trip = await ctx.post(`${BASE}/api/trips`, {
      data: { title: "Kyoto one-tap plan", destination: "Kyoto, Japan", startDate: "2027-04-01", endDate: "2027-04-03" },
    });
    expect(trip.status(), await trip.text()).toBe(201);
    tripId = (await trip.json()).id as string;
    for (const stop of [
      { title: "Fushimi Inari Shrine", dayNumber: 1, startTime: "09:00", latitude: "34.9671", longitude: "135.7727" },
      { title: "Kiyomizu-dera", dayNumber: 2, startTime: "09:00", latitude: "34.9949", longitude: "135.785" },
    ]) {
      const res = await ctx.post(`${BASE}/api/trips/${tripId}/itinerary-items`, { data: stop });
      expect([200, 201], await res.text()).toContain(res.status());
    }
  } finally {
    await ctx.dispose();
  }
});

/** FP-1's read, answered with one vaulted Visa (or none). */
async function stubSavedCards(page: Page, method: typeof VISA | null, { available = true } = {}) {
  await page.route("**/api/me/payment-methods", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        available,
        defaultPaymentMethodId: method ? method.id : null,
        methods: method ? [method] : [],
      }),
    }),
  );
}

async function openPanel(page: Page) {
  await page.goto(`${BASE}/plans/${tripId}?surface=r3&capture=1`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.waitForFunction(() => document.body.innerText.trim().length >= 40, undefined, { timeout: 60_000 });
  // The save-a-payment-method prompt is a fixed bottom bar on this page and sits exactly over the Optimize CTA at
  // 390 (it is not the subject of these captures). Dismiss it, then press.
  const notNow = page.getByRole("button", { name: "Not now" });
  if (await notNow.count()) await notNow.first().click().catch(() => {});
  const cta = page.getByTestId("r3-optimize-cta");
  await expect(cta).toBeEnabled({ timeout: 45_000 });
  await cta.scrollIntoViewIfNeeded();
  await cta.click({ timeout: 15_000 });
  const panel = page.getByTestId("r3-pay-panel");
  await expect(panel).toBeVisible({ timeout: 15_000 });
  return panel;
}

/** The panel's own card box (the backdrop is not the subject). */
const panelBody = (page: Page) => page.locator('[data-testid="r3-pay-panel"] > div').first();

for (const width of [1280, 390] as const) {
  test(`optimize one-tap at ${width}`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.context().addCookies(cookies);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });

    // ---- 1. a vaulted default card: one-tap press + escape hatch
    await stubSavedCards(page, VISA);
    await openPanel(page);
    const savedRow = page.getByTestId("r3-pay-saved-card");
    await expect(savedRow).toHaveCount(1);
    await expect(savedRow).toContainText("4242");
    const oneTap = page.getByTestId("r3-pay-start");
    await expect(oneTap).toHaveText(/^Pay\s+\$/);
    const label = (await oneTap.innerText()).trim();
    await expect(page.getByTestId("r3-pay-use-different")).toHaveCount(1);
    await page.waitForTimeout(300);
    await panelBody(page).screenshot({ path: path.join(OUT, `saved-card-${width}.png`) });
    console.log(`[optimize-one-tap:${width}] saved-card cta="${label}"`);

    // ---- 2. the card is declined: the reason in place, and the press is usable again
    await page.route("**/api/optimization-payments", (route) =>
      route.fulfill({
        status: 402,
        contentType: "application/json",
        body: JSON.stringify({ error: "card_declined", message: "Your card was declined." }),
      }),
    );
    await oneTap.click({ timeout: 15_000 });
    const error = page.getByTestId("r3-pay-error");
    await expect(error).toHaveCount(1, { timeout: 15_000 });
    await expect(error).toContainText("declined");
    await expect(oneTap).toBeEnabled();
    await page.waitForTimeout(300);
    await panelBody(page).screenshot({ path: path.join(OUT, `decline-${width}.png`) });
    console.log(`[optimize-one-tap:${width}] decline="${(await error.innerText()).trim()}"`);

    // ---- 3. no vaulted default: today's cell and its stamped line
    await page.getByTestId("r3-pay-close").click();
    await expect(page.getByTestId("r3-pay-panel")).toHaveCount(0, { timeout: 10_000 });
    await page.unroute("**/api/optimization-payments");
    await stubSavedCards(page, null);
    await openPanel(page);
    await expect(page.getByTestId("r3-pay-saved-card")).toHaveCount(0);
    await expect(page.getByTestId("r3-pay-use-different")).toHaveCount(0);
    const sheetCta = page.getByTestId("r3-pay-start");
    // unchanged: the priced sheet cell keeps its own label (never "Pay <amount>") and its stamped line
    await expect(sheetCta).toHaveText(/^Optimize\s*·\s*\$/);
    await expect(page.getByTestId("r3-pay-note")).toHaveText(
      "You'll confirm payment on the next screen; nothing runs until you do.",
    );
    await page.waitForTimeout(300);
    await panelBody(page).screenshot({ path: path.join(OUT, `no-saved-card-${width}.png`) });
    console.log(`[optimize-one-tap:${width}] no-saved-card cta="${(await sheetCta.innerText()).trim()}"`);
  });
}
