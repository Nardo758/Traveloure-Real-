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

/**
 * The board's other cells, each stubbed from the REAL reply shape of GET /api/optimization-fee
 * (server/routes/optimization.routes.ts:249-258). ONE account and ONE trip for all of them, so the
 * registration rate limit is not hit; each state is a fresh reload with its own fee reply.
 */
const FEE_STATES = [
  { name: "paid", body: { complexityTier: "standard", feeCents: 599, currency: "usd", aiDisabled: false, coveredByTripPass: false, freeRetimesPerVersion: 0 }, note: "You'll confirm payment on the next screen" },
  { name: "covered", body: { complexityTier: "standard", feeCents: 599, currency: "usd", aiDisabled: false, coveredByTripPass: true, freeRetimesPerVersion: 3, tripPassRuns: { cap: 5, used: 1, left: 4 } }, note: "Included in your Trip Pass" },
  { name: "price-pending", body: null, note: "No amount is shown until the price has loaded" },
] as const;

/**
 * ONE account, ONE page per width, no reload between states: the fee route's body is swapped and the lead query is
 * refetched (react-query's focus refetch), then the panel is re-opened and captured. Bodies mirror
 * server/routes/optimization.routes.ts:249-258 exactly.
 */
test("U8b states: the four panel cells at 1280 and 390", async ({ page }) => {
  test.setTimeout(300_000);
  fs.mkdirSync(OUT, { recursive: true });
  let currentFee: unknown = FEE_STATES[0].body;
  await page.route("**/api/optimization-fee**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: currentFee === null ? "null" : JSON.stringify(currentFee),
    }),
  );
  const tripId = await seededTrip(page);
  for (const width of [1280, 390] as const) {
    await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
    for (const st of FEE_STATES) {
      currentFee = st.body;
      // SAME account and trip; only the page is re-rendered so the fee reply is read afresh - no new registration.
      await page.goto(`${BASE}/plans/${tripId}?surface=r3&capture=1`);
      await expect(page.getByTestId("r3-optimize-card")).toBeVisible({ timeout: 30_000 });
      const cta = page.getByTestId("r3-optimize-cta");
      await cta.scrollIntoViewIfNeeded();
      await cta.click();
      await expect(page.getByTestId("r3-pay-panel")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("r3-pay-note")).toContainText(st.note);
      if (st.name === "price-pending") {
        // REVIEW 1.1: with the quote unknown, nothing is drawn from it - no versions line at all
        await expect(page.getByTestId("r3-pay-versions")).toHaveCount(0);
      } else {
        await expect(page.getByTestId("r3-pay-versions")).toContainText("Three versions, real travel times");
      }
      await page.screenshot({ path: path.join(OUT, `pay-step-${st.name}-${width}.png`) });
      await page.getByTestId("r3-pay-close").click();
      await expect(page.getByTestId("r3-pay-panel")).toHaveCount(0);
    }
  }
});

/**
 * Board V8a: switched off draws the line and NO control. There is nothing to press, so no panel may open and the gate
 * must never be asked. Captured as the CARD, at both widths, in its own test with a fresh page.
 */
test("U8b switched-off: the card says so and offers no control", async ({ page }) => {
  test.setTimeout(180_000);
  fs.mkdirSync(OUT, { recursive: true });
  let gateRequests = 0;
  await page.route("**/api/optimization-payments", async (route) => {
    gateRequests += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ unavailable: true }) });
  });
  await page.route("**/api/optimization-fee**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ complexityTier: "standard", feeCents: 0, currency: "usd", aiDisabled: true, coveredByTripPass: false }),
    }),
  );
  const tripId = await seededTrip(page);
  for (const width of [1280, 390] as const) {
    await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
    await page.goto(`${BASE}/plans/${tripId}?surface=r3&capture=1`);
    const card = page.getByTestId("r3-optimize-card");
    await expect(card).toBeVisible({ timeout: 30_000 });
    const off = page.getByTestId("r3-optimize-off");
    await off.scrollIntoViewIfNeeded();
    await expect(off).toContainText("Optimize is unavailable right now");
    await expect(page.getByTestId("r3-optimize-cta")).toHaveCount(0);
    await expect(page.getByTestId("r3-pay-panel")).toHaveCount(0);
    expect(gateRequests, "nothing was pressed, so the gate was never asked").toBe(0);
    await page.screenshot({ path: path.join(OUT, `pay-step-switched-off-${width}.png`) });
  }
});

/**
 * Money rule 3: after the gate returns a real payment_sheet, BOTH controls stay off and no second gate request or
 * comparison is sent until that sheet is settled. The reply mirrors OptimizationPaymentSheet (clientSecret,
 * paymentIntentId, feeCents) as the server builds it.
 */
test("U8b: a payment_sheet reply locks both controls and sends no second gate", async ({ page }) => {
  test.setTimeout(180_000);
  let gateRequests = 0;
  let comparisons = 0;
  await page.route("**/api/optimization-payments", async (route) => {
    gateRequests += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ requiresPayment: true, clientSecret: "pi_test_secret_123", paymentIntentId: "pi_test_123", feeCents: 599 }),
    });
  });
  await page.route("**/api/itinerary-comparisons", async (route) => {
    comparisons += 1;
    await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ id: "cmp-test" }) });
  });
  const tripId = await seededTrip(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/plans/${tripId}?surface=r3&capture=1`);
  await page.getByTestId("r3-optimize-cta").click();
  await expect(page.getByTestId("r3-pay-panel")).toBeVisible();
  const payBtn = page.getByTestId("r3-pay-start");
  await payBtn.click();
  await expect.poll(() => gateRequests, { timeout: 10_000 }).toBe(1);
  // the sheet is in flight: both controls off, and a forced press changes nothing
  await expect(payBtn).toBeDisabled();
  await expect(page.getByTestId("r3-optimize-cta")).toHaveAttribute("aria-disabled", "true");
  await payBtn.click({ force: true }).catch(() => {});
  await page.waitForTimeout(1500);
  expect(gateRequests, "no second gate request while the sheet is unsettled").toBe(1);
  expect(comparisons, "no comparison before the sheet is settled").toBe(0);
});

/**
 * Money rule 1b: with the dates UNCONFIRMED (but present) the press goes through the rail's dates step, and the window
 * SAVED there - not the one the trip held - is what reaches createComparison.
 */
test("U8b: the dates gate's saved window reaches createComparison", async ({ page }) => {
  test.setTimeout(180_000);
  let comparisonBody: any = null;
  let gateRequests = 0;
  let patchBody: any = null;
  await page.route("**/api/optimization-payments", async (route) => {
    gateRequests += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ freeRerun: true }) });
  });
  await page.route("**/api/itinerary-comparisons", async (route) => {
    comparisonBody = route.request().postDataJSON();
    await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ id: "cmp-dates-test" }) });
  });
  await page.route("**/api/trips/**/plancard**", async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    // datesConfirmed=false while the dates themselves stay: the card is not refused, it opens the dates step.
    const set = (o: any) => {
      if (o && typeof o === "object" && "datesConfirmed" in o) o.datesConfirmed = false;
    };
    set(json);
    set(json.trip);
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(json) });
  });
  const tripId = await seededTrip(page);
  await page.route(`**/api/trips/${tripId}`, async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    patchBody = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/plans/${tripId}?surface=r3&capture=1`);
  const cta = page.getByTestId("r3-optimize-cta");
  await cta.scrollIntoViewIfNeeded();
  await expect(cta).toBeEnabled({ timeout: 15_000 });
  await cta.click({ timeout: 10_000 });
  const gate = page.getByTestId("r3-optimize-dates-gate");
  await expect(gate).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("r3-pay-panel")).toHaveCount(0);
  // A CHANGED window, picked on the calendar. The days are READ OFF the month it drew, never hard-coded: this panel
  // opens on an EMPTY window (`datesConfirmed=false` is what this test mocks, and an unconfirmed plan gets no
  // prefill), so the calendar starts on the CURRENT month. Fixed ids (`…-2026-11-10`) passed only while the clock
  // was in November 2026 and went red at the month boundary — the day cell simply was not drawn any more.
  const dayCells = page.locator('[data-testid^="r3-optimize-dates-gate-calendar-day-"]');
  await expect(dayCells.first()).toBeVisible({ timeout: 15_000 });
  const openDays = await dayCells.evaluateAll((els) =>
    els
      .map((el) => ({
        iso: (el.getAttribute("data-testid") ?? "").replace("r3-optimize-dates-gate-calendar-day-", ""),
        disabled: (el.closest("button") as HTMLButtonElement | null)?.disabled ?? false,
      }))
      .filter((d) => !d.disabled)
      .map((d) => d.iso),
  );
  // The grid also draws the previous/next month's spill-over days, so "the month it drew" is the one holding the
  // most cells — never `openDays[0]`, which can be an outside day from the month before.
  const byMonth = new Map<string, string[]>();
  for (const iso of openDays) {
    const key = iso.slice(0, 7);
    byMonth.set(key, [...(byMonth.get(key) ?? []), iso]);
  }
  const [month, monthDays] = [...byMonth.entries()].sort((a, b) => b[1].length - a[1].length)[0] ?? ["", []];
  expect(monthDays.length, `the drawn month (${month}) offers open days`).toBeGreaterThan(2);
  const [startDay, endDay] = [monthDays[0], monthDays[2]];
  await page.getByTestId(`r3-optimize-dates-gate-calendar-day-${startDay}`).click();
  await page.getByTestId(`r3-optimize-dates-gate-calendar-day-${endDay}`).click();
  const saveDates = page.getByTestId("button-slip-dates-save");
  await expect(saveDates).toBeEnabled({ timeout: 10_000 });
  await saveDates.click({ timeout: 10_000 });
  await expect(page.getByTestId("r3-pay-panel")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("r3-pay-start").click();
  await expect.poll(() => comparisonBody, { timeout: 15_000 }).not.toBeNull();
  expect(gateRequests).toBe(1);
  expect(patchBody?.startDate).toBe(startDay);
  expect(patchBody?.endDate).toBe(endDay);
  expect(comparisonBody.startDate).toBe(startDay);
  expect(comparisonBody.endDate).toBe(endDay);
});

/**
 * Money rule 2: the refusal counts the items the OPTIMIZER would read (the rail's own countOptimizableItems), not the
 * number of stops. A plan whose items are all already booked has nothing to optimize and must never reach the gate.
 */
test("U8b: a plan with nothing optimizable never reaches the gate", async ({ page }) => {
  test.setTimeout(180_000);
  let gateRequests = 0;
  await page.route("**/api/optimization-payments", async (route) => {
    gateRequests += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ unavailable: true }) });
  });
  const tripId = await seededTrip(page);
  // every item reads as booked / not in planning, so countOptimizableItems(...) is 0 while stops exist
  await page.route("**/api/trips/**/plancard**", async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    const stamp = (o: any) => {
      if (Array.isArray(o?.activities)) {
        for (const a of o.activities) {
          a.routingStatus = "booked";
          a.booking = { id: "b1" };
        }
      }
    };
    stamp(json);
    stamp(json.trip);
    for (const d of json.days ?? []) stamp(d);
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(json) });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/plans/${tripId}?surface=r3&capture=1`);
  const cta = page.getByTestId("r3-optimize-cta");
  await expect(cta).toHaveAttribute("aria-disabled", "true", { timeout: 30_000 });
  await cta.click({ force: true }).catch(() => {});
  await page.waitForTimeout(1500);
  expect(gateRequests, "nothing to optimize, so the gate is never asked").toBe(0);
});

/**
 * U8b follow-ups: singular "1 free re-time"; the covered cell names the pass ONCE; the quote is re-read when the panel
 * opens, and a quote that flips covered -> priced draws the paid cell.
 */
test("U8b follow-ups: singular re-time, covered once, paid after refetch", async ({ page }) => {
  test.setTimeout(240_000);
  fs.mkdirSync(OUT, { recursive: true });
  const fee = (body: unknown) =>
    JSON.stringify(body);
  let current: any = { complexityTier: "standard", feeCents: 599, currency: "usd", aiDisabled: false, coveredByTripPass: false, freeRetimesPerVersion: 1 };
  await page.route("**/api/optimization-fee**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: fee(current) }));
  const tripId = await seededTrip(page);
  for (const width of [1280, 390] as const) {
    await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
    await page.goto(`${BASE}/plans/${tripId}?surface=r3&capture=1`);
    await expect(page.getByTestId("r3-optimize-card")).toBeVisible({ timeout: 30_000 });
    // singular, then covered
    for (const st of ["paid-singular", "covered-once"] as const) {
      current =
        st === "paid-singular"
          ? { complexityTier: "standard", feeCents: 599, currency: "usd", aiDisabled: false, coveredByTripPass: false, freeRetimesPerVersion: 1 }
          : { complexityTier: "standard", feeCents: 599, currency: "usd", aiDisabled: false, coveredByTripPass: true, freeRetimesPerVersion: 1 };
      const cta = page.getByTestId("r3-optimize-cta");
      await cta.scrollIntoViewIfNeeded();
      await cta.click();
      await expect(page.getByTestId("r3-pay-panel")).toBeVisible({ timeout: 15_000 });
      if (st === "paid-singular") {
        // the panel re-reads the quote on open: wait for the settled paid cell, not the pending one
        await expect(page.getByTestId("r3-pay-note")).toContainText("You'll confirm payment on the next screen", { timeout: 15_000 });
        await expect(page.getByTestId("r3-pay-versions")).toContainText("1 free re-time for 24 hours");
        await expect(page.getByTestId("r3-pay-versions")).not.toContainText("1 free re-times");
      } else {
        await expect(page.getByTestId("r3-pay-note")).toContainText("Included in your Trip Pass", { timeout: 15_000 });
        const heading = await page.getByTestId("r3-pay-run").innerText();
        expect(heading).toBe("This run");
        const note = await page.getByTestId("r3-pay-note").innerText();
        expect(note).toContain("Included in your Trip Pass");
        expect(note.match(/Included in your Trip Pass/g)?.length).toBe(1);
      }
      await page.screenshot({ path: path.join(OUT, `pay-step-${st}-${width}.png`) });
      await page.getByTestId("r3-pay-close").click();
      await expect(page.getByTestId("r3-pay-panel")).toHaveCount(0);
      // the panel refetches the quote on open, so the next state is read afresh
    }
    // flip the quote to priced and re-open: the paid cell must draw
    current = { complexityTier: "standard", feeCents: 599, currency: "usd", aiDisabled: false, coveredByTripPass: false, freeRetimesPerVersion: 0 };
    const cta = page.getByTestId("r3-optimize-cta");
    await cta.scrollIntoViewIfNeeded();
    await cta.click();
    await expect(page.getByTestId("r3-pay-panel")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("r3-pay-note")).toContainText("You'll confirm payment on the next screen");
    await expect(page.getByTestId("r3-pay-run")).toContainText("$5.99");
    await page.screenshot({ path: path.join(OUT, `pay-step-paid-after-refetch-${width}.png`) });
    await page.getByTestId("r3-pay-close").click();
    await expect(page.getByTestId("r3-pay-panel")).toHaveCount(0);
  }
});

/** Review 1.1: the pending cell while the quote is still in flight, then the paid cell when it lands. */
for (const width of [1280, 390] as const) {
  test(`U8b pending: the deferred quote holds the pending cell at ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    fs.mkdirSync(OUT, { recursive: true });
    let release: (() => void) | null = null;
    let calls = 0;
    await page.route("**/api/optimization-fee**", async (route) => {
      calls += 1;
      if (calls === 1) {
        // a quote WITH a price and 3 re-times, so any leak into the pending cell is visible
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ complexityTier: "standard", feeCents: 599, currency: "usd", aiDisabled: false, coveredByTripPass: false, freeRetimesPerVersion: 3 }) });
        return;
      }
      // hold the re-read open until the test releases it
      await new Promise<void>((resolve) => { release = resolve; });
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ complexityTier: "standard", feeCents: 599, currency: "usd", aiDisabled: false, coveredByTripPass: true, freeRetimesPerVersion: 0 }) });
    });
    const tripId = await seededTrip(page);
    await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
    await page.goto(`${BASE}/plans/${tripId}?surface=r3&capture=1`);
    const cta = page.getByTestId("r3-optimize-cta");
    await cta.scrollIntoViewIfNeeded();
    await cta.click();
    await expect(page.getByTestId("r3-pay-panel")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("r3-pay-note")).toContainText("No amount is shown until the price has loaded");
    await expect(page.getByTestId("r3-pay-start")).toBeDisabled();
    // nothing from the old quote: no amount, no re-times, and the card button carries no price either
    const pendingBits = [
      await page.getByTestId("r3-pay-run").innerText(),
      (await page.getByTestId("r3-pay-versions").count()) ? await page.getByTestId("r3-pay-versions").innerText() : "",
      await page.getByTestId("r3-optimize-cta").innerText(),
    ].join(" | ");
    expect(pendingBits).not.toContain("$");
    expect(pendingBits).not.toContain("re-time");
    await expect(page.getByTestId("r3-optimize-cta")).toHaveText("Optimize");
    await page.screenshot({ path: path.join(OUT, `pay-step-pending-${width}.png`) });
    await expect.poll(() => !!release, { timeout: 10_000 }).toBe(true);
    release!();
    await expect(page.getByTestId("r3-pay-note")).toContainText("Included in your Trip Pass", { timeout: 15_000 });
  });
}

/**
 * U8b fee-error: a re-read that FAILS keeps the button off and draws the generic cell, never the cached quote.
 * The route answers once (so the card has a quote) and then fails every later call; the violation is read from the
 * refetch's own outcome (throwOnError), not from retained data.
 */
for (const width of [1280, 390] as const) {
  test(`U8b fee-error: a failed quote re-read draws the generic cell at ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    fs.mkdirSync(OUT, { recursive: true });
    let calls = 0;
    await page.route("**/api/optimization-fee**", async (route) => {
      calls += 1;
      if (calls === 1) {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ complexityTier: "standard", feeCents: 599, currency: "usd", aiDisabled: false, coveredByTripPass: false, freeRetimesPerVersion: 3 }) });
        return;
      }
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "boom" }) });
    });
    const tripId = await seededTrip(page);
    await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
    await page.goto(`${BASE}/plans/${tripId}?surface=r3&capture=1`);
    const cta = page.getByTestId("r3-optimize-cta");
    await cta.scrollIntoViewIfNeeded();
    await cta.click();
    await expect(page.getByTestId("r3-pay-panel")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("r3-pay-note")).toContainText("Couldn't start optimization", { timeout: 20_000 });
    await expect(page.getByTestId("r3-pay-start")).toBeDisabled();
    const errorBits = [
      await page.getByTestId("r3-pay-run").innerText(),
      (await page.getByTestId("r3-pay-versions").count()) ? await page.getByTestId("r3-pay-versions").innerText() : "",
      await page.getByTestId("r3-optimize-cta").innerText(),
    ].join(" | ");
    expect(errorBits).not.toContain("$");
    expect(errorBits).not.toContain("re-time");
    await expect(page.getByTestId("r3-optimize-cta")).toHaveText("Optimize");
    await page.screenshot({ path: path.join(OUT, `pay-step-fee-error-${width}.png`) });
  });
}
