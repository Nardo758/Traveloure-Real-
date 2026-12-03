/**
 * r3-surface-occasions.spec.ts — the R3 occasion layout shell (ledger `2026-12-02-r3-occasion-layouts-shell`).
 *
 * Four plans, one in each resolved picker group, opened at 1280:
 *   V16 wedding        event columns + YOUR PLAN · HOSTED EVENT
 *   V17 proposal       one hour list + YOUR PLAN · ONE EVENING (no Getting home chip)
 *   V18 celebration    one hour column + YOUR PLAN · CELEBRATION
 *   V18 group getaway  day columns + who badges + YOUR PLAN · GROUP GETAWAY
 *
 * Also pins the two non-occasion shapes: a trip still draws today's strip/footer, and a plan whose
 * occasion does not resolve (`plain_plan`) still draws the trip board.
 *
 * Writes the four 1280 captures the PR lists to `playwright/r3-captures/`.
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { loginAs, registerAndSignIn } from "../utils/auth";

// One account for the whole file: the registration rail is rate-limited per IP, and five fresh
// travelers in one run tripped it. The tests are serial, so one register + logins is enough.
test.describe.configure({ mode: "serial" });

const BASE_URL = process.env.BASE_URL ?? "http://localhost:5000";
const OUT_DIR = path.join(process.cwd(), "playwright", "r3-captures");
const ACCOUNT = {
  email: `e2e-r3-occ-shared-${Date.now().toString(36)}@example.com`,
  password: "R3Occasion123!",
  firstName: "R3",
  lastName: "Occasion",
};
let accountReady = false;

type ExperienceTypeRow = { id: string; slug: string };

async function signIn(page: Page) {
  if (!accountReady) {
    const login = await page.request.post(`${BASE_URL}/api/auth/login`, { data: ACCOUNT });
    if (login.status() === 200) {
      accountReady = true;
      return;
    }
    await registerAndSignIn(page.request, ACCOUNT, BASE_URL);
    accountReady = true;
    return;
  }
  await loginAs(page.request, ACCOUNT.email, ACCOUNT.password);
}

async function experienceTypes(page: Page): Promise<ExperienceTypeRow[]> {
  const res = await page.request.get(`${BASE_URL}/api/experience-types`);
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()) as ExperienceTypeRow[];
}

async function createPlan(
  page: Page,
  input: { title: string; startDate: string; endDate: string; travelers?: number; occasionSlug?: string },
): Promise<string> {
  const trip = await page.request.post(`${BASE_URL}/api/trips`, {
    data: {
      title: input.title,
      destination: "Kyoto, Japan",
      startDate: input.startDate,
      endDate: input.endDate,
    },
  });
  expect(trip.status(), await trip.text()).toBe(201);
  const { id } = (await trip.json()) as { id: string };
  if (input.occasionSlug) {
    // The occasion rail also writes the party total when the pair is stated (LD 33), so the header
    // subline reads a real number rather than a client-side invention.
    const occasion = await page.request.patch(`${BASE_URL}/api/trips/${id}/occasion`, {
      data: {
        experienceSlug: input.occasionSlug,
        ...(input.travelers ? { adults: input.travelers } : {}),
      },
    });
    expect(occasion.status(), await occasion.text()).toBe(200);
  }
  return id;
}

async function addEvent(
  page: Page,
  tripId: string,
  experienceTypeId: string,
  event: {
    title: string;
    eventDate: string;
    startTime?: string;
    location?: string;
    guestCount?: number;
  },
): Promise<string> {
  const res = await page.request.post(`${BASE_URL}/api/user-experiences`, {
    data: { experienceTypeId, tripId, ...event },
  });
  expect(res.status(), await res.text()).toBe(201);
  const { id } = (await res.json()) as { id: string };
  return id;
}

async function addItem(
  page: Page,
  tripId: string,
  item: {
    title: string;
    dayNumber: number;
    startTime?: string;
    endTime?: string;
    cost?: number;
    userExperienceId?: string;
  },
): Promise<string> {
  // The itinerary row's price column is `estimated_cost`, which the plancard DTO projects as `cost`.
  const { cost, ...rest } = item;
  const res = await page.request.post(`${BASE_URL}/api/trips/${tripId}/itinerary-items`, {
    data: { type: "activity", ...rest, ...(typeof cost === "number" ? { estimatedCost: cost.toFixed(2) } : {}) },
  });
  expect([200, 201], await res.text()).toContain(res.status());
  return ((await res.json()) as { id: string }).id;
}

async function shoot(page: Page, name: string) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT_DIR, name), fullPage: true });
}

async function expectNoTripChrome(page: Page) {
  await expect(page.getByTestId("r3-strip")).toHaveCount(0);
  await expect(page.getByTestId("r3-footer-counts")).toHaveCount(0);
  await expect(page.getByTestId("r3-footer")).toHaveCount(0);
  await expect(page.locator('[data-testid^="r3-view-"]')).toHaveCount(0);
  await expect(page.getByTestId("r3-header-finalize")).toBeVisible();
  await expect(page.getByTestId("r3-header-expert")).toBeVisible();
  await expect(page.getByTestId("r3-header-optimize")).toContainText(/Optimize/);
}

test("V16 wedding: event columns, the hosted-event bar, Finalize in the header", async ({ page }) => {
  await signIn(page);
  const types = await experienceTypes(page);
  const wedding = types.find((t) => t.slug === "wedding");
  expect(wedding, "the wedding occasion row is seeded").toBeTruthy();
  const tripId = await createPlan(page, {
    title: "Kyoto wedding",
    startDate: "2027-04-09",
    endDate: "2027-04-10",
    travelers: 3,
    occasionSlug: "wedding",
  });
  const ceremony = await addEvent(page, tripId, wedding!.id, {
    title: "Ceremony",
    eventDate: "2027-04-10",
    startTime: "15:00",
    location: "Nanzen-ji",
    guestCount: 42,
  });
  await addEvent(page, tripId, wedding!.id, { title: "Dinner", eventDate: "2027-04-10" });
  await addItem(page, tripId, { title: "Officiant", dayNumber: 1, startTime: "15:00", cost: 800, userExperienceId: ceremony });
  await addItem(page, tripId, { title: "Caterer", dayNumber: 1, startTime: "17:00", cost: 2400, userExperienceId: ceremony });
  await addItem(page, tripId, { title: "Welcome drinks", dayNumber: 1, startTime: "18:00", cost: 300 });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3`);
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("r3-eyebrow")).toHaveText("YOUR PLAN \u00b7 HOSTED EVENT", { timeout: 30_000 });
  await expect(page.getByTestId("r3-header-subline")).toContainText("3 traveling");
  await expectNoTripChrome(page);

  const bar = page.getByTestId("r3-tool-bar");
  await expect(bar).toBeVisible();
  await expect(page.getByTestId("r3-tool-chip-the_venue")).toContainText("The venue \u00b7 Nanzen-ji");
  await expect(page.getByTestId("r3-tool-chip-run_of_show")).toContainText("Run of show");
  await expect(page.getByTestId("r3-tool-chip-guest_invites")).toContainText("Guest invites");
  await expect(page.getByTestId("r3-tool-chip-vendor_contracts")).toContainText("Vendor contracts");
  await expect(page.getByTestId("r3-tool-chip-budget")).toContainText("Budget");
  await expect(page.getByTestId("r3-tool-chip-checklist")).toContainText("Checklist");
  await expect(page.getByTestId("r3-tool-chip-arrivals_split_groups")).toHaveCount(0);

  await expect(page.getByTestId("r3-event-column")).toHaveCount(2);
  await expect(page.getByTestId("r3-event-no-venue")).toHaveCount(1);
  await expect(page.getByTestId("r3-event-add")).toHaveCount(2);
  await expect(page.getByTestId("r3-event-line")).toHaveCount(2);
  // REVIEW 4: the strip's right slot is the summed listed prices, and hosted rows are stops.
  await expect(page.getByTestId("r3-estimate-strip")).toContainText("3 of 3 stops have a price");
  await expect(page.getByTestId("r3-estimate-amount")).toHaveText("$3,500");
  // REVIEW 2: the header's price-labelled Optimize opens the SAME pay panel the card opens.
  await expect(page.getByTestId("r3-header-optimize")).toBeEnabled();
  await page.getByTestId("r3-header-optimize").click();
  await expect(page.getByTestId("r3-pay-panel")).toBeVisible();
  await page.getByTestId("r3-pay-close").click();
  await expect(page.getByTestId("r3-pay-panel")).toHaveCount(0);
  await shoot(page, "v16-wedding-1280.png");
});

test("V17 proposal: one hour list, no Getting home chip, ONE EVENING", async ({ page }) => {
  await signIn(page);
  const types = await experienceTypes(page);
  const proposal = types.find((t) => t.slug === "proposal");
  expect(proposal, "the proposal occasion row is seeded").toBeTruthy();
  const tripId = await createPlan(page, {
    title: "A proposal in Kyoto",
    startDate: "2027-04-10",
    endDate: "2027-04-10",
    travelers: 2,
    occasionSlug: "proposal",
  });
  const moment = await addEvent(page, tripId, proposal!.id, {
    title: "The moment",
    eventDate: "2027-04-10",
    startTime: "18:00",
    location: "Gion Karyo",
    guestCount: 2,
  });
  await addItem(page, tripId, { title: "Walk the Philosopher's Path", dayNumber: 1, startTime: "16:00", cost: 0 });
  await addItem(page, tripId, { title: "Kaiseki dinner", dayNumber: 1, startTime: "18:00", cost: 240, userExperienceId: moment });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3`);
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("r3-eyebrow")).toHaveText("YOUR PLAN \u00b7 ONE EVENING", { timeout: 30_000 });
  await expect(page.getByTestId("r3-header-subline")).toContainText("2 people \u00b7 built around your reservation");
  await expectNoTripChrome(page);

  await expect(page.getByTestId("r3-hour-board")).toBeVisible();
  await expect(page.getByTestId("r3-moment-row")).toContainText("The moment \u00b7 Gion Karyo");
  await expect(page.getByTestId("r3-tool-chip-the_reservation")).toContainText("The reservation \u00b7 18:00");
  await expect(page.getByTestId("r3-tool-chip-timing_check")).toContainText("Timing check");
  await expect(page.getByTestId("r3-tool-chip-budget")).toContainText("Budget");
  await expect(page.getByTestId("r3-tool-chip-checklist")).toContainText("Checklist");
  await expect(page.getByTestId("r3-tool-chip-getting_home")).toHaveCount(0);
  await expect(page.getByTestId("r3-estimate-strip")).toContainText("1 of 2 stops have a price");
  await expect(page.getByTestId("r3-estimate-amount")).toHaveText("$240");
  // RULING: V17 draws the estimate UNDER the hour list (matching the V17 board).
  expect(
    await page.evaluate(() => {
      const hour = document.querySelector('[data-testid="r3-hour-board"]');
      const estimate = document.querySelector('[data-testid="r3-estimate-strip"]');
      return !!hour && !!estimate && !!(hour.compareDocumentPosition(estimate) & Node.DOCUMENT_POSITION_FOLLOWING);
    }),
  ).toBe(true);
  await shoot(page, "v17-proposal-1280.png");
});

test("V18 celebration: one column, The day in hours, CELEBRATION", async ({ page }) => {
  await signIn(page);
  const types = await experienceTypes(page);
  const birthday = types.find((t) => t.slug === "birthday");
  expect(birthday, "the birthday occasion row is seeded").toBeTruthy();
  const tripId = await createPlan(page, {
    title: "A Kyoto birthday",
    startDate: "2027-04-10",
    endDate: "2027-04-10",
    travelers: 60,
    occasionSlug: "birthday",
  });
  await addEvent(page, tripId, birthday!.id, {
    title: "The party",
    eventDate: "2027-04-10",
    startTime: "18:00",
    location: "The Garden House",
    guestCount: 60,
  });
  await addItem(page, tripId, { title: "Private chef", dayNumber: 1, startTime: "18:00", endTime: "22:00", cost: 1800 });
  await addItem(page, tripId, { title: "Baker", dayNumber: 1, startTime: "20:00", cost: 400 });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3`);
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("r3-eyebrow")).toHaveText("YOUR PLAN \u00b7 CELEBRATION", { timeout: 30_000 });
  await expect(page.getByTestId("r3-header-subline")).toContainText("one day");
  await expectNoTripChrome(page);

  await expect(page.getByTestId("r3-single-board")).toBeVisible();
  await expect(page.getByTestId("r3-single-caption")).toHaveText("The day, in hours");
  await expect(page.getByTestId("r3-single-add")).toContainText("Add to the day");
  await expect(page.getByTestId("r3-tool-chip-the_venue")).toContainText("The venue \u00b7 The Garden House");
  await expect(page.getByTestId("r3-tool-chip-guests")).toContainText("Guests");
  await expect(page.getByTestId("r3-tool-chip-vendors")).toContainText("Vendors");
  await expect(page.getByTestId("r3-tool-chip-budget")).toContainText("Budget");
  await expect(page.getByTestId("r3-tool-chip-checklist")).toContainText("Checklist");
  await expect(page.getByTestId("r3-estimate-strip")).toContainText("2 of 2 stops have a price");
  await expect(page.getByTestId("r3-estimate-amount")).toHaveText("$2,200");
  await shoot(page, "v18-celebration-1280.png");
});

test("V18 group getaway: day columns, who badges, GROUP GETAWAY, held chips open nothing", async ({ page }) => {
  await signIn(page);
  const tripId = await createPlan(page, {
    title: "Kyoto with friends",
    startDate: "2027-04-09",
    endDate: "2027-04-11",
    travelers: 8,
    occasionSlug: "retreats",
  });
  await addItem(page, tripId, { title: "Arrive at Kyoto Station", dayNumber: 1, startTime: "11:00", cost: 0 });
  await addItem(page, tripId, { title: "Nishiki Market", dayNumber: 2, startTime: "10:00", cost: 0 });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3`);
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("r3-eyebrow")).toHaveText("YOUR PLAN \u00b7 GROUP GETAWAY", { timeout: 30_000 });
  await expect(page.getByTestId("r3-header-subline")).toContainText("8 coming");
  await expectNoTripChrome(page);

  await expect(page.getByTestId("r3-days-board")).toBeVisible();
  // Three calendar days (Apr 9–11), even though only two carry a stop.
  await expect(page.getByTestId("r3-day-column")).toHaveCount(3);
  await expect(page.getByTestId("r3-who-badge").first()).toHaveText("everyone");
  await expect(page.getByTestId("r3-tool-chip-getting_there")).toContainText("Getting there");
  await expect(page.getByTestId("r3-tool-chip-shared_lodging")).toContainText("Shared lodging");
  await expect(page.getByTestId("r3-tool-chip-whos_coming")).toContainText("Who's coming");
  await expect(page.getByTestId("r3-tool-chip-split_activities")).toContainText("Split activities");
  await expect(page.getByTestId("r3-tool-chip-who_pays_what")).toContainText("Who pays what");
  await expect(page.getByTestId("r3-estimate-strip")).toContainText("whole group \u00b7 0 of 2 stops priced");
  await expect(page.getByTestId("r3-estimate-amount")).toHaveCount(0);

  // The held chips are drawn, marked coming-soon/disabled, and open nothing. `dispatchEvent` bypasses
  // Playwright's actionability check deliberately: the point is that even a forced press mounts no sheet.
  await expect(page.getByTestId("r3-tool-chip-split_activities")).toHaveAttribute("data-tool-state", "coming_soon");
  await expect(page.getByTestId("r3-tool-chip-split_activities")).toHaveAttribute("aria-disabled", "true");
  await page.getByTestId("r3-tool-chip-split_activities").dispatchEvent("click");
  await expect(page.getByTestId("tool-sheet-split_activities")).toHaveCount(0);
  await expect(page.getByTestId("r3-tool-chip-who_pays_what")).toHaveAttribute("data-tool-state", "coming_soon");
  await shoot(page, "v18-group-getaway-1280.png");
});

// The `plain_plan` / null fallback is pinned in `client/src/lib/__tests__/r3-occasion-layout.test.ts`;
// this browser case spends its one plan on a real trip so the rate-limited create rail is not tripped.
test("a trip still draws today's board", async ({ page }) => {
  await signIn(page);
  const tripId = await createPlan(page, {
    title: "Ordinary Kyoto trip",
    startDate: "2027-04-09",
    endDate: "2027-04-11",
    occasionSlug: "travel",
  });
  await addItem(page, tripId, { title: "Fushimi Inari", dayNumber: 1, startTime: "09:00", cost: 0 });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3`);
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
  // Today's trip eyebrow is `planEyebrowLabel`'s ("A TRIP"), unchanged by this PR.
  await expect(page.getByTestId("r3-eyebrow")).toHaveText("A TRIP", { timeout: 30_000 });
  await expect(page.getByTestId("r3-strip")).toBeVisible();
  await expect(page.getByTestId("r3-footer-counts")).toContainText("1 stop");
  await expect(page.getByTestId("r3-days-board")).toBeVisible();
  await expect(page.getByTestId("r3-tool-bar")).toHaveCount(0);
  await expect(page.getByTestId("r3-header-finalize")).toHaveCount(0);
});
