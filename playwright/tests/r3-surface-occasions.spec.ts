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
 * Writes the five captures the PR lists to `playwright/r3-captures/`: four at 1280 plus V16 at 390
 * (there is no phone V16 board; the 390 shot proves the budget rail stacks under the columns).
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

async function setEventBudget(page: Page, eventId: string, budget: number) {
  // `userExperienceBudgetSchema` takes the client's number and stores the DB's string at its scale.
  const res = await page.request.patch(`${BASE_URL}/api/user-experiences/${eventId}`, { data: { budget } });
  expect(res.status(), await res.text()).toBe(200);
}

async function inviteGuests(
  page: Page,
  experienceId: string,
  guests: Array<{ name: string; email: string }>,
): Promise<string[]> {
  const res = await page.request.post(`${BASE_URL}/api/events/${experienceId}/invites`, { data: { guests } });
  expect(res.status(), await res.text()).toBe(201);
  const body = (await res.json()) as { invites: Array<{ uniqueToken: string }> };
  return body.invites.map((i) => i.uniqueToken);
}

async function rsvpGuest(
  page: Page,
  token: string,
  body: { rsvpStatus: "accepted" | "declined"; accommodationPreference?: "own_booking" },
) {
  const res = await page.request.post(`${BASE_URL}/api/invites/${token}/rsvp`, { data: body });
  expect(res.status(), await res.text()).toBe(200);
}

async function addContract(
  page: Page,
  tripId: string,
  input: { vendorName: string; totalAmount: string; contractStatus: string },
) {
  const res = await page.request.post(`${BASE_URL}/api/trips/${tripId}/contracts`, { data: input });
  expect(res.status(), await res.text()).toBe(201);
}

async function addMomentAnchor(
  page: Page,
  tripId: string,
  input: { anchorDatetime: string; location: string; isImmovable: boolean },
) {
  const res = await page.request.post(`${BASE_URL}/api/trips/${tripId}/anchors`, {
    data: { anchorType: "proposal_moment", ...input },
  });
  expect(res.status(), await res.text()).toBe(201);
}

async function addParticipant(page: Page, tripId: string, name: string): Promise<string> {
  const res = await page.request.post(`${BASE_URL}/api/trips/${tripId}/participants`, { data: { name } });
  expect(res.status(), await res.text()).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

async function confirmParticipant(page: Page, participantId: string) {
  const res = await page.request.patch(`${BASE_URL}/api/participants/${participantId}/rsvp`, {
    data: { status: "confirmed" },
  });
  expect(res.status(), await res.text()).toBe(200);
}

async function shoot390(page: Page, name: string) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT_DIR, name), fullPage: true });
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
  // The boards draw Optimize in the purple CTA and Finalize in ink: two different fills, and
  // Optimize's is the same token OptimizeCard's CTA resolves (`--r3-optimize-cta`).
  const fills = await page.evaluate(() => {
    const bg = (id: string) => getComputedStyle(document.querySelector(`[data-testid="${id}"]`)!).backgroundColor;
    const probe = document.createElement("span");
    probe.style.backgroundColor = "var(--r3-optimize-cta)";
    document.querySelector('[data-testid="r3-surface"]')!.appendChild(probe);
    const cta = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return { optimize: bg("r3-header-optimize"), finalize: bg("r3-header-finalize"), cta };
  });
  expect(fills.optimize).toBe(fills.cta);
  expect(fills.optimize).not.toBe(fills.finalize);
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
  const dinner = await addEvent(page, tripId, wedding!.id, { title: "Dinner", eventDate: "2027-04-10" });
  await addItem(page, tripId, { title: "Officiant", dayNumber: 1, startTime: "15:00", cost: 800, userExperienceId: ceremony });
  await addItem(page, tripId, { title: "Caterer", dayNumber: 1, startTime: "17:00", cost: 2400, userExperienceId: ceremony });
  // RULING 2: an unbudgeted event with a priced stop shows `$500 · not set` and counts in Plan total.
  await addItem(page, tripId, { title: "Dinner deposit", dayNumber: 1, startTime: "19:00", cost: 500, userExperienceId: dinner });
  await addItem(page, tripId, { title: "Welcome drinks", dayNumber: 1, startTime: "18:00", cost: 300 });
  // PR B: real facts through the existing rails — the event's own budget, three invites (two
  // answered), and two contracts (one signed, one draft).
  await setEventBudget(page, ceremony, 4000);
  const inviteTokens = await inviteGuests(page, ceremony, [
    { name: "Guest One", email: `r3-guest-one-${Date.now()}@example.com` },
    { name: "Guest Two", email: `r3-guest-two-${Date.now()}@example.com` },
    { name: "Guest Three", email: `r3-guest-three-${Date.now()}@example.com` },
  ]);
  await rsvpGuest(page, inviteTokens[0], { rsvpStatus: "accepted", accommodationPreference: "own_booking" });
  await rsvpGuest(page, inviteTokens[1], { rsvpStatus: "declined" });
  await addContract(page, tripId, { vendorName: "Nanzen-ji", totalAmount: "1200.00", contractStatus: "signed" });
  await addContract(page, tripId, { vendorName: "Kyoto Catering", totalAmount: "2400.00", contractStatus: "draft" });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3`);
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("r3-eyebrow")).toHaveText("YOUR PLAN \u00b7 HOSTED EVENT", { timeout: 30_000 });
  await expect(page.getByTestId("r3-header-subline")).toContainText("3 traveling");
  // RULING 1: the loaded roster total is the header's invited count (not the 42 on the event).
  await expect(page.getByTestId("r3-header-subline")).toContainText("3 invited");
  await expectNoTripChrome(page);

  const bar = page.getByTestId("r3-tool-bar");
  await expect(bar).toBeVisible();
  await expect(page.getByTestId("r3-tool-chip-the_venue")).toContainText("The venue \u00b7 Nanzen-ji");
  await expect(page.getByTestId("r3-tool-chip-run_of_show")).toContainText("Run of show");
  await expect(page.getByTestId("r3-tool-chip-guest_invites")).toContainText("Guest invites \u00b7 2 of 3 replied");
  await expect(page.getByTestId("r3-tool-chip-vendor_contracts")).toContainText("Vendor contracts \u00b7 1 signed");
  await expect(page.getByTestId("r3-tool-chip-budget")).toContainText("Budget");
  await expect(page.getByTestId("r3-tool-chip-budget")).toHaveAttribute("data-tool-opens", "panel");
  await expect(page.getByTestId("r3-tool-chip-checklist")).toContainText("Checklist");
  await expect(page.getByTestId("r3-tool-chip-arrivals_split_groups")).toHaveCount(0);

  // RULING 2: no plan row is dropped. Two events, then ONE trailing Unassigned column holding the
  // stop linked to no event — so all four rows the strip counts (4 of 4, $4,000) are on the board.
  await expect(page.getByTestId("r3-event-column")).toHaveCount(3);
  await expect(page.getByTestId("r3-event-no-venue")).toHaveCount(1);
  await expect(page.getByTestId("r3-event-add")).toHaveCount(2);
  await expect(page.getByTestId("r3-event-line")).toHaveCount(4);
  for (const name of ["Officiant", "Caterer", "Dinner deposit", "Welcome drinks"]) {
    await expect(page.getByTestId("r3-event-line-name").filter({ hasText: name })).toBeVisible();
  }
  const unassigned = page.locator('[data-testid="r3-event-column"][data-unassigned="true"]');
  await expect(unassigned).toHaveCount(1);
  await expect(unassigned.getByTestId("r3-event-title")).toHaveText("Unassigned");
  await expect(unassigned.getByTestId("r3-event-line-name")).toHaveText("Welcome drinks");
  await expect(page.getByTestId("r3-event-column").last()).toHaveAttribute("data-unassigned", "true");
  // REVIEW 4: the strip's right slot is the summed listed prices, and hosted rows are stops.
  await expect(page.getByTestId("r3-estimate-strip")).toContainText("4 of 4 stops have a price");
  await expect(page.getByTestId("r3-estimate-amount")).toHaveText("$4,000");
  // PR B: the read-only Budget by event rail sits to the RIGHT of the event board at 1280.
  await expect(page.getByTestId("r3-panel-budget")).toBeVisible();
  await expect(page.getByTestId("r3-panel-budget")).toContainText("Budget, by event");
  const boardBox = await page.getByTestId("r3-event-board").boundingBox();
  const budgetBox = await page.getByTestId("r3-panel-budget").boundingBox();
  expect(boardBox && budgetBox).toBeTruthy();
  expect(budgetBox!.x).toBeGreaterThanOrEqual(boardBox!.x + boardBox!.width - 1);
  const ceremonyRow = page.locator('[data-testid="r3-budget-row"][data-event-id="' + ceremony + '"]');
  await expect(ceremonyRow).toContainText("$3,200 of $4,000");
  const dinnerRow = page.getByTestId("r3-budget-row").filter({ hasText: "Dinner" });
  await expect(dinnerRow).toContainText("$500 \u00b7 not set");
  await expect(page.getByTestId("r3-budget-row").last()).toContainText("Unassigned");
  await expect(page.getByTestId("r3-budget-row").last()).toContainText("$300 \u00b7 not set");
  await expect(page.getByTestId("r3-budget-total")).toContainText("Plan total");
  // RULING 2: Plan total's estimate side is every priced stop, so it matches the strip's $4,000.
  await expect(page.getByTestId("r3-budget-total")).toContainText("$4,000 of $4,000");
  await expect(page.getByTestId("r3-budget-note")).toHaveText(
    "Listed prices include every priced stop; the budget total is the sum of events with a budget set.",
  );
  // D1: the Budget chip scrolls to and focuses the panel; it never mounts a sheet.
  await page.getByTestId("r3-tool-chip-budget").click();
  await expect(page.getByTestId("r3-panel-budget")).toBeInViewport();
  await expect(page.locator("#r3-budget-heading")).toBeFocused();
  await expect(page.getByTestId("tool-sheet-budget")).toHaveCount(0);
  await page.getByTestId("r3-tool-chip-checklist").dispatchEvent("click");
  await expect(page.getByTestId("tool-sheet-checklist")).toHaveCount(0);
  // REVIEW 2: the header's price-labelled Optimize opens the SAME pay panel the card opens.
  await expect(page.getByTestId("r3-header-optimize")).toBeEnabled();
  await page.getByTestId("r3-header-optimize").click();
  await expect(page.getByTestId("r3-pay-panel")).toBeVisible();
  await page.getByTestId("r3-pay-close").click();
  await expect(page.getByTestId("r3-pay-panel")).toHaveCount(0);
  await shoot(page, "v16-wedding-pr-b-1280.png");
  // One 390 capture proves the rail stacks UNDER the event board (there is no phone V16 board).
  await shoot390(page, "v16-wedding-pr-b-390.png");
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
  // The plan's anchor is its dinner RESERVATION. It is not the moment (RULING 2 on #2174).
  const reservation = await addEvent(page, tripId, proposal!.id, {
    title: "Dinner reservation",
    eventDate: "2027-04-10",
    startTime: "18:00",
    location: "Gion Karyo",
    guestCount: 2,
  });
  await addItem(page, tripId, { title: "Walk the Philosopher's Path", dayNumber: 1, startTime: "16:00", cost: 0 });
  await addItem(page, tripId, { title: "Kaiseki dinner", dayNumber: 1, startTime: "18:00", cost: 240, userExperienceId: reservation });
  // PR B: the moment is a real `proposal_moment` anchor at its own wall clock.
  await addMomentAnchor(page, tripId, {
    anchorDatetime: "2027-04-10T17:15:00",
    location: "Yasaka Pagoda viewpoint",
    isImmovable: true,
  });
  const guestCalls: string[] = [];
  const participantCalls: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes(`/api/trips/${tripId}/guests`)) guestCalls.push(r.url());
    if (r.url().includes(`/api/trips/${tripId}/participants`)) participantCalls.push(r.url());
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3`);
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("r3-eyebrow")).toHaveText("YOUR PLAN \u00b7 ONE EVENING", { timeout: 30_000 });
  await expect(page.getByTestId("r3-header-subline")).toContainText("2 people \u00b7 built around your reservation");
  await expectNoTripChrome(page);

  await expect(page.getByTestId("r3-hour-board")).toBeVisible();
  // PR B: exactly one moment row, from the proposal_moment anchor, at its own clock between the
  // 16:00 walk and the 18:00 dinner. The reservation is still never promoted.
  await expect(page.getByTestId("r3-moment-row")).toHaveCount(1);
  await expect(page.getByTestId("r3-moment-row")).toContainText("The moment \u00b7 Yasaka Pagoda viewpoint");
  await expect(page.getByTestId("r3-moment-note")).toHaveText("Kept \u00b7 won't be moved");
  await expect(page.getByTestId("r3-moment-row").getByTestId("r3-hour-time")).toHaveText("17:15");
  // RULING 1: the moment is a highlighted card, not a regular timed stop.
  await expect(page.getByTestId("r3-moment-row")).toHaveAttribute("data-moment-highlight", "true");
  const momentBg = await page.getByTestId("r3-moment-row").evaluate((el) => getComputedStyle(el).backgroundColor);
  const stopBg = await page.getByTestId("r3-hour-line").first().evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(momentBg).not.toBe(stopBg);
  await expect(page.getByTestId("r3-hour-label")).toHaveText([
    "Walk the Philosopher's Path",
    "The moment \u00b7 Yasaka Pagoda viewpoint",
    "Kaiseki dinner",
  ]);
  const hourBoardText = await page.getByTestId("r3-hour-board").innerText();
  expect(hourBoardText).not.toMatch(/Backup|Use backup|Rain plan|Keep it a surprise|Would you want these\?/);
  // A hidden occasion draws neither the roster nor the travel-party read.
  expect(guestCalls, "hidden V17 plan must not GET /guests").toEqual([]);
  expect(participantCalls, "hidden V17 plan must not GET /participants").toEqual([]);
  // Leon: the hour list keeps the canonical left-column width instead of stretching across the page.
  const hourBox = await page.getByTestId("r3-hour-board").boundingBox();
  const stripBox = await page.getByTestId("r3-estimate-strip").boundingBox();
  expect(hourBox!.width).toBeLessThanOrEqual(760);
  expect(Math.abs(stripBox!.width - hourBox!.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(stripBox!.x - hourBox!.x)).toBeLessThanOrEqual(1);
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
  await shoot(page, "v17-proposal-pr-b-1280.png");

  // RULING 2 stays pinned: a second proposal plan with only a dinner reservation draws NO moment.
  const bareTripId = await createPlan(page, {
    title: "A proposal with only a reservation",
    startDate: "2027-04-10",
    endDate: "2027-04-10",
    travelers: 2,
    occasionSlug: "proposal",
  });
  const bareReservation = await addEvent(page, bareTripId, proposal!.id, {
    title: "Dinner reservation",
    eventDate: "2027-04-10",
    startTime: "18:00",
    location: "Gion Karyo",
    guestCount: 2,
  });
  await addItem(page, bareTripId, {
    title: "Kaiseki dinner",
    dayNumber: 1,
    startTime: "18:00",
    cost: 240,
    userExperienceId: bareReservation,
  });
  await page.goto(`${BASE_URL}/plans/${bareTripId}?surface=r3`);
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("r3-eyebrow")).toHaveText("YOUR PLAN \u00b7 ONE EVENING", { timeout: 30_000 });
  await expect(page.getByTestId("r3-moment-row")).toHaveCount(0);
  await expect(page.getByTestId("r3-hour-board")).not.toContainText("The moment");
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
  const party = await addEvent(page, tripId, birthday!.id, {
    title: "The party",
    eventDate: "2027-04-10",
    startTime: "18:00",
    location: "The Garden House",
    guestCount: 60,
  });
  await addItem(page, tripId, { title: "Private chef", dayNumber: 1, startTime: "18:00", endTime: "22:00", cost: 1800 });
  await addItem(page, tripId, { title: "Baker", dayNumber: 1, startTime: "20:00", cost: 400 });
  const invites = await inviteGuests(page, party, [
    { name: "Guest One", email: `r3-celebration-one-${Date.now()}@example.com` },
    { name: "Guest Two", email: `r3-celebration-two-${Date.now()}@example.com` },
  ]);
  await rsvpGuest(page, invites[0], { rsvpStatus: "accepted", accommodationPreference: "own_booking" });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3`);
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("r3-eyebrow")).toHaveText("YOUR PLAN \u00b7 CELEBRATION", { timeout: 30_000 });
  await expect(page.getByTestId("r3-header-subline")).toContainText("one day");
  await expect(page.getByTestId("r3-header-subline")).toContainText("2 invited \u00b7 1 coming");
  await expectNoTripChrome(page);

  await expect(page.getByTestId("r3-single-board")).toBeVisible();
  // Leon: the single column keeps the canonical left-column width, left-aligned in the page.
  const singleBox = await page.getByTestId("r3-single-board").boundingBox();
  const barBox = await page.getByTestId("r3-tool-bar").boundingBox();
  expect(singleBox!.width).toBeLessThanOrEqual(760);
  expect(Math.abs(singleBox!.x - barBox!.x)).toBeLessThanOrEqual(8);
  await expect(page.getByTestId("r3-single-caption")).toHaveText("The day, in hours");
  await expect(page.getByTestId("r3-single-add")).toContainText("Add to the day");
  await expect(page.getByTestId("r3-tool-chip-the_venue")).toContainText("The venue \u00b7 The Garden House");
  await expect(page.getByTestId("r3-tool-chip-guests")).toContainText("Guests \u00b7 1 of 2");
  await expect(page.getByTestId("r3-tool-chip-vendors")).toContainText("Vendors");
  await expect(page.getByTestId("r3-tool-chip-budget")).toContainText("Budget");
  await expect(page.getByTestId("r3-tool-chip-checklist")).toContainText("Checklist");
  await expect(page.getByTestId("r3-estimate-strip")).toContainText("2 of 2 stops have a price");
  await expect(page.getByTestId("r3-estimate-amount")).toHaveText("$2,200");
  await shoot(page, "v18-celebration-pr-b-1280.png");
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
  // PR B: three participants; two confirm (D3: coming = confirmed, notReplied = invited + pending).
  const guestA = await addParticipant(page, tripId, "Friend A");
  const guestB = await addParticipant(page, tripId, "Friend B");
  await addParticipant(page, tripId, "Friend C");
  await confirmParticipant(page, guestA);
  await confirmParticipant(page, guestB);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3`);
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("r3-eyebrow")).toHaveText("YOUR PLAN \u00b7 GROUP GETAWAY", { timeout: 30_000 });
  await expect(page.getByTestId("r3-header-subline")).toContainText("2 coming \u00b7 1 not replied");
  await expectNoTripChrome(page);

  await expect(page.getByTestId("r3-days-board")).toBeVisible();
  // Three calendar days (Apr 9–11), even though only two carry a stop.
  await expect(page.getByTestId("r3-day-column")).toHaveCount(3);
  await expect(page.getByTestId("r3-who-badge").first()).toHaveText("everyone");
  await expect(page.getByTestId("r3-tool-chip-getting_there")).toContainText("Getting there");
  await expect(page.getByTestId("r3-tool-chip-shared_lodging")).toContainText("Shared lodging");
  await expect(page.getByTestId("r3-tool-chip-whos_coming")).toContainText("Who's coming \u00b7 2 of 3");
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
  await shoot(page, "v18-group-getaway-pr-b-1280.png");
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
