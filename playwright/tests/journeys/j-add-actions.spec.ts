import { test, expect, type Page } from "@playwright/test";
import { testid } from "../../../e2e/supply-demand/lib/ui";
import { assertDisposableDb, closePool, pool, rows, uid } from "./_journey-helpers";
import { pickPlanDates } from "../_plan-dates-calendar";

/**
 * CUT-LIST #1 SLICE C — the add action on the guest rail, end to end (ledger `2026-11-11-cutlist1-slice-c-add-actions`).
 *
 * In waitlist mode a signed-out traveler with a guest plan opens the map, finds a fixture listing and adds it:
 *
 *   A1 the one add button reads "Add to Day 1" on the guest map (the chip's day; QA round 3 PR 5); the press shows the spinner (aria-busy) while the save is in flight
 *   A2 the first add on a plan whose dates were never chosen opens the range calendar ("When are you going?") BEFORE
 *      the item lands (QA round 3 PR 1, Leon, Nov 11, 2026): at 375px a bottom sheet; its two exits are Save and
 *      "Skip for now" (no "Not now"); nothing is sent until the answer; Skip writes the item on Day 1, and the
 *      calendar does not reopen on the next add
 *   A3 the toast reads "Added to Day 1." with Undo and Change day; the button reads "Added ✓" (inert on the guest rail)
 *   A4 Undo removes the row on the server and the button returns to "Add to Day 1"
 *   A5 a failed save is the recovery toast with "Retry"; Retry adds the row
 *   A6 375px: the add button, the toast and its two actions sit inside the viewport with no horizontal scroll
 *
 * The mode is set to waitlist for this file only (the platform setting, restored in afterAll) and the server's 15s
 * settings cache is waited out on both sides. Run it on its own (CI: its own step).
 *
 * Run solo: npx playwright test playwright/tests/journeys/j-add-actions.spec.ts --project=chromium --workers=1
 * Needs: DATABASE_URL (the fixture, the mode and the read-back), the app on BASE_URL.
 */

const SETTINGS_CACHE_MS = 15_500;
let priorMode: string | null = null;
const createdOwnerIds: string[] = [];

async function setMode(mode: string | null) {
  if (mode == null) await rows(`DELETE FROM platform_settings WHERE setting_key = 'traveler_signup_mode'`);
  else
    await rows(
      `INSERT INTO platform_settings (setting_key, setting_value) VALUES ('traveler_signup_mode', $1)
       ON CONFLICT (setting_key) DO UPDATE SET setting_value = $1`,
      [mode],
    );
}

test.beforeAll(async () => {
  test.setTimeout(60_000);
  await assertDisposableDb(pool());
  const r = await rows<{ setting_value: string }>(`SELECT setting_value FROM platform_settings WHERE setting_key = 'traveler_signup_mode'`);
  priorMode = r[0]?.setting_value ?? null;
  await setMode("waitlist");
  await new Promise((res) => setTimeout(res, SETTINGS_CACHE_MS));
});

test.afterAll(async () => {
  test.setTimeout(60_000);
  await setMode(priorMode);
  await new Promise((res) => setTimeout(res, SETTINGS_CACHE_MS));
  if (createdOwnerIds.length > 0) {
    await assertDisposableDb(pool());
    await rows(`DELETE FROM provider_services WHERE user_id = ANY($1::text[])`, [createdOwnerIds]);
    await rows(`DELETE FROM users WHERE id = ANY($1::text[])`, [createdOwnerIds]);
  }
  await closePool();
});

test.use({ viewport: { width: 375, height: 812 } });

async function fixtureListing() {
  // Waitlist mode refuses a sign-up, so the listing's owner is written behind the disposable-database guard.
  const [owner] = await rows<{ id: string }>(
    `INSERT INTO users (id, email, role, is_test) VALUES (gen_random_uuid()::text, $1, 'service_provider', TRUE) RETURNING id`,
    [`add-actions-owner-${uid()}@traveloure.test`],
  );
  createdOwnerIds.push(owner.id);
  const name = `Add actions tea ceremony ${uid()}`;
  const [listing] = await rows<{ id: string }>(
    `INSERT INTO provider_services
       (id, user_id, service_name, category_id, city, location, price, price_type, show_price,
        latitude, longitude, status, approval_status)
     SELECT gen_random_uuid()::text, $1, $2, sc.id, 'Kyoto', 'Kyoto, Japan', '45', 'fixed', true, '35.0037', '135.7788', 'active', 'approved'
       FROM service_categories sc WHERE sc.category_key = 'activity_provider' LIMIT 1
     RETURNING id`,
    [owner.id, name],
  );
  return { id: listing.id, name };
}

async function openBrowseRow(page: Page, listing: { id: string; name: string }) {
  await testid(page, "map-browse-tab-activities").click({ timeout: 20_000 });
  await testid(page, "map-browse-search").fill(listing.name);
  await testid(page, `map-browse-row-listing-${listing.id}`).click({ timeout: 20_000 });
}

async function guestItems(planId: string) {
  return rows<{ id: string; day_number: number }>(`SELECT id, day_number FROM itinerary_items WHERE trip_id = $1`, [planId]);
}

test("slice C — guest add: spinner, first-add calendar with Skip, Added to Day 1 with Undo / Change day, Retry, at 375px", async ({ page }) => {
  test.setTimeout(120_000);
  const listing = await fixtureListing();

  // A guest plan with no chosen dates (the server's one-day placeholder), made on the page's own guest cookie.
  const made = await page.request.post("/api/guest-plans", { data: { destination: "Kyoto, Japan", title: "Kyoto trip" } });
  expect(made.ok(), `guest plan create answered ${made.status()}`).toBe(true);
  const planId: string = (await made.json()).plan.id;

  await page.goto("/plans/new?view=map");
  await openBrowseRow(page, listing);
  const add = testid(page, "map-browse-add");
  // QA round 3 PR 5: the guest map's add names the day chip it saves to (the one-day placeholder plan's Day 1).
  await expect(add).toContainText("Add to Day 1");

  // A1 + A5: the first save fails once — the button spins while it is in flight, then the recovery toast offers Retry.
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let failNext = true;
  let posts = 0;
  await page.route("**/api/guest-plans/current/items", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    posts++;
    await held;
    if (failNext) {
      failNext = false;
      return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ code: "error" }) });
    }
    return route.continue();
  });
  await add.click();

  // A2 (QA round 3 PR 1): the first add on an undated plan opens the one calendar FIRST — a sheet at 375px — and
  // nothing is sent until it is answered. Two exits: Save and Skip for now.
  const dates = testid(page, "first-add-dates-sheet");
  await expect(dates).toBeVisible({ timeout: 10_000 });
  await expect(dates).toContainText("When are you going?");
  await expect(testid(page, "first-add-dates-panel-calendar-skip")).toHaveText("Skip for now");
  await expect(dates.getByTestId("button-slip-dates-save")).toBeVisible();
  await expect(dates.getByText("Not now")).toHaveCount(0);
  expect(posts, "no POST before Save/Skip").toBe(0);
  expect(await guestItems(planId)).toHaveLength(0);
  await testid(page, "first-add-dates-panel-calendar-skip").click();
  await expect(dates).toHaveCount(0);

  // Skip writes: the spinner while the save is in flight, then (the held save fails once) Retry.
  await expect(add).toHaveAttribute("aria-busy", "true");
  await expect(testid(page, "map-browse-add-spinner")).toBeVisible();
  release();
  const failed = testid(page, "toast-add-failed");
  await expect(failed).toBeVisible({ timeout: 10_000 });
  await expect(testid(page, "toast-add-retry")).toHaveText("Retry");
  expect(await guestItems(planId), "a failed save writes nothing").toHaveLength(0);
  await testid(page, "toast-add-retry").click();
  // The calendar was asked once for this plan: Retry does not reopen it.
  await expect(dates).toHaveCount(0);

  // A3: the toast and the done state; the row is on Day 1.
  const toastEl = testid(page, "toast-added");
  await expect(toastEl).toContainText("Added to Day 1.", { timeout: 10_000 });
  await expect(testid(page, "toast-added-undo")).toHaveText("Undo");
  await expect(testid(page, "toast-added-change-day")).toHaveText("Change day");
  // R4-3 (Leon, Nov 16 2026): "View plan" is on the guest toast too - its plan lives at /plans/new.
  await expect(testid(page, "toast-added-view-plan")).toHaveText("View plan");
  await expect(testid(page, "toast-added-view-plan")).toBeVisible();
  await expect(add).toContainText("Added ✓", { timeout: 10_000 });
  await expect(add).toBeDisabled();
  const items = await guestItems(planId);
  expect(items).toHaveLength(1);
  expect(items[0].day_number).toBe(1);

  // A6: 375px — the button, the toast and its actions are inside the viewport; nothing scrolls sideways.
  for (const el of [add, toastEl, testid(page, "toast-added-undo"), testid(page, "toast-added-change-day"), testid(page, "toast-added-view-plan")]) {
    const box = await el.boundingBox();
    expect(box, "rendered").not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  // A4: Undo removes the row on the server; the button offers the add again.
  await testid(page, "toast-added-undo").click();
  await expect.poll(async () => (await guestItems(planId)).length, { timeout: 15_000 }).toBe(0);
  await expect(add).toContainText("Add to Day 1", { timeout: 15_000 });

  // A2 (once): the next add does not reopen the calendar.
  await add.click();
  await expect(testid(page, "toast-added")).toContainText("Added to Day 1.", { timeout: 10_000 });
  await expect(dates).toHaveCount(0);
  await expect.poll(async () => (await guestItems(planId)).length, { timeout: 15_000 }).toBe(1);

  // Change day on a one-day plan lists Day 1 only (the current day, not pressable).
  await testid(page, "toast-added-change-day").click();
  await expect(testid(page, "change-day-dialog")).toBeVisible();
  await expect(testid(page, "change-day-option-1")).toBeDisabled();
  await expect(testid(page, "change-day-option-2")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(testid(page, "change-day-dialog")).toHaveCount(0);
});

/**
 * A2 desktop (QA round 3 PR 1, Leon, Nov 11, 2026): from `sm` up the first-add calendar is a POPOVER anchored to the
 * pressed button; Save writes the chosen dates first, then the item (the pressed day, Day 1, is inside the range).
 */
test("QA round 3 — desktop first add: the calendar is a popover at the button; Save writes the dates, then the item", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const listing = await fixtureListing();
  const made = await page.request.post("/api/guest-plans", { data: { destination: "Kyoto, Japan", title: "Kyoto trip" } });
  expect(made.ok(), `guest plan create answered ${made.status()}`).toBe(true);
  const planId: string = (await made.json()).plan.id;

  await page.goto("/plans/new?view=map");
  await openBrowseRow(page, listing);
  const add = testid(page, "map-browse-add");
  let posts = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && new URL(r.url()).pathname === "/api/guest-plans/current/items") posts++;
  });
  await add.click();
  const pop = testid(page, "first-add-dates-popover");
  await expect(pop).toBeVisible({ timeout: 10_000 });
  await expect(testid(page, "first-add-dates-sheet")).toHaveCount(0);
  // Measured once its open animation has finished: mid-animation the panel is still sliding its last 8px toward the
  // button (`slide-in-from-*-2`), so its box overlaps the button and the placement check flaked (QA round 3 PR 5).
  await pop.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  // Anchored at the pressed button: the panel opens beside it, not centred on the page.
  const [btn, box] = [await add.boundingBox(), await pop.boundingBox()];
  expect(btn && box, "rendered").toBeTruthy();
  expect(Math.abs(box!.x - btn!.x), "aligned to the button's start").toBeLessThan(40);
  expect(box!.y >= btn!.y + btn!.height - 2 || box!.y + box!.height <= btn!.y + 2, "above or below the button").toBe(true);
  await expect(pop.getByText("Not now")).toHaveCount(0);
  expect(posts, "no POST before Save/Skip").toBe(0);

  const day = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  await pickPlanDates(pop, day(30), day(32));
  await pop.getByTestId("button-slip-dates-save").click();
  await expect(pop).toHaveCount(0);
  await expect(testid(page, "toast-added")).toContainText("Added to Day 1.", { timeout: 10_000 });
  const [trip] = await rows<{ start_date: string; end_date: string; confirmed: boolean }>(
    `SELECT start_date::text, end_date::text, dates_confirmed_at IS NOT NULL AS confirmed FROM trips WHERE id = $1`,
    [planId],
  );
  expect(trip).toEqual({ start_date: day(30), end_date: day(32), confirmed: true });
  const items = await guestItems(planId);
  expect(items).toHaveLength(1);
  expect(items[0].day_number).toBe(1);
});

/**
 * A7 /experiences (Leon, Nov 11): the start page's event cards carry the same add button. Starting a plan around an
 * event is unchanged; the add puts the event itself on the guest plan, with the same toast, first-add calendar and
 * "Added ✓", inside the 375px viewport.
 */
test("slice C — /experiences event card: Add to plan → first-add calendar → Added (an Idea, no day), at 375px", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/experiences");
  await testid(page, "plan-entry-around-event").click({ timeout: 20_000 });
  const events = testid(page, "plan-entry-events");
  await expect(events).toBeVisible();
  const add = events.locator('[data-testid^="plan-entry-event-add-"]').first();
  await expect(add, "an open-market event carries the add button").toBeVisible({ timeout: 20_000 });
  await expect(add).toContainText("Add to plan");
  const eventId = ((await add.getAttribute("data-testid")) ?? "").replace("plan-entry-event-add-", "");
  // The row that starts a plan around the event is still its own control, beside the add.
  await expect(testid(page, `plan-entry-event-${eventId}`)).toBeVisible();

  await add.click();
  // A guest's first add (no guest plan yet) is asked first — QA round 3 PR 1: the calendar opens BEFORE the plan and
  // the item are created; Skip for now then creates both (an undated plan, the item with no day — an Idea).
  const dates = testid(page, "first-add-dates-sheet");
  await expect(dates).toBeVisible({ timeout: 15_000 });
  await testid(page, "first-add-dates-panel-calendar-skip").click();
  await expect(dates).toHaveCount(0);
  await expect(testid(page, "toast-added")).toContainText("Added ✓", { timeout: 10_000 });
  await expect(testid(page, "toast-added-undo")).toBeVisible();
  await expect(add).toContainText("Added ✓", { timeout: 10_000 });
  await expect(add).toBeDisabled();

  // The row on the server: the session's guest plan holds this city event (named by its source id).
  const held = await rows<{ id: string }>(
    `SELECT i.id FROM itinerary_items i JOIN trips t ON t.id = i.trip_id JOIN city_events ce ON ce.source_id = i.content_id
      WHERE t.guest_session_hash IS NOT NULL AND t.user_id IS NULL AND i.content_type = 'city_event' AND ce.id = $1
      ORDER BY i.created_at DESC LIMIT 1`,
    [eventId],
  );
  expect(held, "the event is on the guest plan").toHaveLength(1);

  // 375px: the add button and the toast are inside the viewport; nothing scrolls sideways.
  for (const el of [add, testid(page, "toast-added")]) {
    const box = await el.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test("R4-3 ? guest add: View plan lands on /plans/new with the stop on it, all three actions inside 375px", async ({ page }) => {
  test.setTimeout(120_000);
  const listing = await fixtureListing();

  const made = await page.request.post("/api/guest-plans", { data: { destination: "Kyoto, Japan", title: "Kyoto view plan fixture" } });
  expect(made.ok(), `guest plan create answered ${made.status()}`).toBe(true);
  const planId: string = (await made.json()).plan.id;

  await page.goto("/plans/new?view=map");
  await openBrowseRow(page, listing);
  await testid(page, "map-browse-add").click();

  // The first add on an undated plan asks the calendar; Skip is the one-tap exit (unchanged by this lane).
  const dates = testid(page, "first-add-dates-sheet");
  await expect(dates).toBeVisible({ timeout: 10_000 });
  await testid(page, "first-add-dates-panel-calendar-skip").click();
  await expect(dates).toHaveCount(0);

  const toastEl = testid(page, "toast-added");
  await expect(toastEl).toContainText("Added to Day 1.", { timeout: 15_000 });

  // All three actions are visible, inside 375px, and none is clipped.
  const actions = [
    testid(page, "toast-added-undo"),
    testid(page, "toast-added-change-day"),
    testid(page, "toast-added-view-plan"),
  ];
  for (const el of actions) {
    await expect(el).toBeVisible();
    const box = await el.boundingBox();
    expect(box, "rendered").not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    expect(box!.height).toBeGreaterThanOrEqual(24);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  // The press lands on the guest plan's own page with the stop on it.
  await testid(page, "toast-added-view-plan").click();
  await expect(page).toHaveURL(/\/plans\/new/, { timeout: 15_000 });
  await expect(page.locator(`text=${listing.name}`).first()).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await guestItems(planId)).length, { timeout: 15_000 }).toBe(1);
});
