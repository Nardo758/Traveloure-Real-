import { test, expect } from "@playwright/test";
import { appears, testid } from "../../../e2e/supply-demand/lib/ui";
import { assertDisposableDb, closePool, pool, registerUser, rows, uid } from "./_journey-helpers";

/**
 * STEP 8d — THE SIGNED-OUT ROUND TRIP, end to end (ledger `2026-10-07-step8d-guest-map`; step 8 brief
 * rev 3.1 items 24–26 and the signed-out e2e gate at `:232–233`).
 *
 * This ONE spec closes both signed-out gates:
 *   · 8b-2's (never built — recorded in the ledger row): start on Experiences, finish the pop-up, sign
 *     in, and land on the new plan's map with the answers kept;
 *   · 8d's: browse with no plan, add, sign in, and the plan exists with that one item, once.
 *
 *   /experiences (signed out) → the one modal → "Build it myself" → the GUEST map (/plans/new) with the
 *   answers → Browse lists the fixture listing → "Add to plan" → the existing sign-in modal with the
 *   board's copy → create an account (the neutral result, nothing created — AUTH-1 fix 3b) → sign in → the
 *   plan is created ONCE, lands on its map, the answers kept,
 *   ONE Idea (no day) naming the listing → a reload creates nothing more.
 *
 * SUPPLY, stated (§18d): one fixture listing — approved, active, located, Kyoto, `activity_provider` —
 * owned by a separate fresh account, written behind `assertDisposableDb`. The listing owner registers
 * through a SEPARATE request context, so the page itself stays signed out. Every other write goes
 * through the app.
 *
 * Run solo: npx playwright test playwright/tests/journeys/j-guest-map.spec.ts --project=chromium
 * Needs: DATABASE_URL (the fixture and the read-back), the app on BASE_URL.
 */

const createdOwnerIds: string[] = [];

test.afterAll(async () => {
  if (createdOwnerIds.length > 0) {
    await assertDisposableDb(pool());
    await rows(`DELETE FROM provider_services WHERE user_id = ANY($1::text[])`, [createdOwnerIds]);
    await rows(`DELETE FROM users WHERE id = ANY($1::text[])`, [createdOwnerIds]);
  }
  await closePool();
});

test("8d — signed out: browse with no plan, add, sign up → exactly one plan, answers kept, one Idea (no day); a reload adds nothing", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);

  // ── The fixture listing, owned by an account the PAGE never signs in as ─────────────────────────
  await assertDisposableDb(pool());
  const owner = await registerUser(request, "guest-map-owner", "Map", "Owner");
  await rows(`UPDATE users SET is_test = TRUE WHERE id = $1`, [owner.id]);
  createdOwnerIds.push(owner.id);
  const listingName = `Guest map tea ceremony ${uid()}`;
  const [listing] = await rows<{ id: string }>(
    `INSERT INTO provider_services
       (id, user_id, service_name, category_id, city, location, price, price_type, show_price,
        latitude, longitude, status, approval_status)
     SELECT gen_random_uuid()::text, $1, $2, sc.id, 'Kyoto', 'Kyoto, Japan', '45', 'fixed', true, '35.0037', '135.7788', 'active', 'approved'
       FROM service_categories sc WHERE sc.category_key = 'activity_provider' LIMIT 1
     RETURNING id`,
    [owner.id, listingName],
  );
  expect(listing?.id, "the fixture listing was written").toBeTruthy();

  // ── Signed out: the start page — PlanEntry inline; Start a plan opens the guest map (E3, ledger
  //    `2026-10-09-e3-experiences-inline`; sanctioned rewrite of :55-59): no pop-up, no When, no Who. ──
  await page.goto("/experiences");
  await testid(page, "city-card-kyoto").click({ timeout: 20_000 });
  // E-2 (round 2 rulings, Nov 4, 2026; ledger `2026-11-04-round2-exp-qa`; sanctioned edit): the city card only
  // selects the city; Continue asks the occasion.
  await testid(page, "button-plan-entry-start").click();
  await testid(page, "plan-entry-group-trips").click();
  await testid(page, "button-plan-entry-start").click();
  await expect(testid(page, "plan-modal"), "the start page opens no planning modal").toHaveCount(0);
  await expect(testid(page, "plan-entry"), "the start page opens no pop-up").toHaveCount(0);

  // ── The guest map: no plan, the answers, Browse ─────────────────────────────────────────────────
  // TEST EDIT (slip-first hotfix, ledger `2026-11-07-slip-first-landing`): the guest lands on /plans/new, Days first.
  await expect(page).toHaveURL(/\/plans\/new(\?view=days)?$/, { timeout: 15_000 });
  await expect(testid(page, "guest-map-banner")).toContainText("Your plan is created when you sign in");
  await expect(testid(page, "guest-map-answers")).toContainText("Kyoto");
  // Lane E1: the start page asked no party, so the answers line names none (§13).
  await expect(testid(page, "guest-map-answers")).not.toContainText("travelers");

  // "Sign in to start" opens the gate; "Keep browsing" closes it and nothing happens.
  await testid(page, "button-guest-map-start").click();
  await expect(testid(page, "modal-sign-in")).toBeVisible({ timeout: 10_000 });
  await expect(testid(page, "text-sign-in-description")).toContainText("Your empty plan opens here, on the map.");
  await testid(page, "button-signin-dismiss").click();
  await expect(testid(page, "modal-sign-in")).toHaveCount(0);

  await testid(page, "map-browse-tab-activities").click();
  await testid(page, "map-browse-search").fill(listingName);
  await testid(page, `map-browse-row-listing-${listing.id}`).click({ timeout: 20_000 });
  // Cut-list #1 slice C: the one add button.
  await expect(testid(page, "map-browse-add")).toContainText("Add to plan");
  await testid(page, "map-browse-add").click();

  // The gate: the board's copy, the guest's own answers, the place's name.
  await expect(testid(page, "modal-sign-in")).toBeVisible({ timeout: 10_000 });
  await expect(testid(page, "text-sign-in-title")).toHaveText("Your plan is created when you sign in");
  await expect(testid(page, "text-sign-in-description")).toContainText("Kyoto");
  await expect(testid(page, "text-sign-in-description")).toContainText(`${listingName} is added as soon as you are in.`);
  const record = JSON.parse((await page.evaluate(() => sessionStorage.getItem("traveloure_pending_plan"))) ?? "null");
  expect(record?.pendingAdd, "the record carries the one add, by id, with no day").toEqual({ kind: "listing", id: listing.id, title: listingName, dayNumber: null });
  expect(page.url(), "nothing in the URL").not.toContain(listing.id);

  // ── Create the account in the existing modal ────────────────────────────────────────────────────
  const email = `guest-map-${uid()}@traveloure.test`;
  await testid(page, "link-switch-signup").click();
  await testid(page, "input-first-name").fill("Guest");
  await testid(page, "input-last-name").fill("Mapper");
  await testid(page, "input-email").fill(email);
  await testid(page, "input-password").fill("Journey!Pass123");
  await testid(page, "checkbox-signup-consent").click();
  const loginCalls: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/auth/login") loginCalls.push(r.method());
  });
  await testid(page, "button-auth-submit").click();

  // TEST EDIT (ledger `2026-11-10-signup-no-autologin`; replaces the N-1 auto-sign-in pin): the register answer stays
  // neutral (AUTH-1 3b) and the modal makes NO login call. It shows the approved sentence over the sign-in form, with
  // the address filled in; the traveler then signs in themselves.
  await expect(testid(page, "text-signup-check-email")).toHaveText(
    "Check your email to finish setting up. If you already have an account with this address, sign in or reset your password instead.",
    { timeout: 15_000 },
  );
  expect(loginCalls, "no login call after the neutral answer").toEqual([]);
  await expect(testid(page, "input-email")).toHaveValue(email);
  await testid(page, "input-password").fill("Journey!Pass123");
  await testid(page, "button-auth-submit").click();

  // Signed in: an address that must be confirmed lands on the verify page ("Check your email to confirm your
  // account."), with the guest's record kept for the return; one that need not be confirmed replays the record here.
  await expect(page).toHaveURL(/\/verify-email|\/plans\/(?!new)[a-zA-Z0-9-]+(\?view=days)?$/, { timeout: 15_000 });
  if (/\/verify-email/.test(page.url())) {
    await expect(page.getByText("Check your email to confirm your account.")).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem("traveloure_pending_plan")), "the record is kept").not.toBeNull();
    const [pre] = await rows<{ n: number }>(`SELECT COUNT(*)::int AS n FROM trips t JOIN users u ON u.id = t.user_id WHERE u.email = $1`, [email]);
    expect(pre.n, "signing up creates no plan").toBe(0);

    // The address is confirmed (the fixture stamps it, as the verify link would), and the traveler returns to the map.
    await rows(`UPDATE users SET email_verified = NOW() WHERE lower(email) = lower($1) AND email_verified IS NULL`, [email]);
    await page.goto("/plans/new");
  }

  // The record replays: ONE plan, landing on Days (TEST EDIT, slip-first hotfix, ledger `2026-11-07-slip-first-landing`).
  await expect(page).toHaveURL(/\/plans\/(?!new)[a-zA-Z0-9-]+(\?view=days)?$/, { timeout: 30_000 });
  // V24: the replay lands on the bare `/plans/:id`, which is the R3 board; the slip's view toggle is
  // the legacy surface. Keep whatever query the replay landed with.
  {
    const u = new URL(page.url());
    u.searchParams.set("surface", "legacy");
    await page.goto(u.pathname + u.search);
  }
  // A7 (Leon, Nov 21 2026) made "Days and map" the DEFAULT view at desktop width; view memory lives only in
  // the link (?view=days = Days only). This assertion was written before that default, and it fails on main
  // at 91d5a9ea for exactly that reason - not because of A10. Assert the view the URL asks for instead.
  const wantedView = new URL(page.url()).searchParams.get("view");
  if (wantedView) {
    await expect(
      testid(page, wantedView === "map" ? "button-slip-view-map" : "button-slip-view-days-map"),
      `the view the URL asks for (view=${wantedView}) is pressed`,
    ).toHaveAttribute("aria-pressed", "true", { timeout: 20_000 });
  } else {
    // No explicit view: the app owns its default (A7 offers Days+maps, while an unlocated plan can
    // only draw Days). Assert one view is pressed rather than pinning a default the URL never asked for.
    await expect(
      testid(page, "slip-view-toggle").locator('button[aria-pressed="true"]').first(),
      "the default view is pressed",
    ).toBeVisible({ timeout: 20_000 });
  }
  const tripId = page.url().match(/\/plans\/([a-zA-Z0-9-]+)/)![1];

  const [user] = await rows<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email]);
  expect(user?.id, "the account exists").toBeTruthy();
  const trips = await rows<{ id: string; destination: string; start_date: string; end_date: string; adults: number | null; dates_confirmed: boolean }>(
    `SELECT id, destination, to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date, adults,
            dates_confirmed_at IS NOT NULL AS dates_confirmed
       FROM trips WHERE user_id = $1`,
    [user.id],
  );
  expect(trips.length, "exactly one plan").toBe(1);
  expect(trips[0].id).toBe(tripId);
  expect(trips[0].destination).toContain("Kyoto");
  // Lane E1 (sanctioned rewrite of ~:123-125): no dates and no party were asked — the row holds the
  // one-day placeholder (the mint day) with NOTHING certified, and no party (§13).
  expect(trips[0].dates_confirmed, "no date was chosen, so none is certified").toBe(false);
  expect(trips[0].start_date, "the placeholder is one day").toBe(trips[0].end_date);
  expect(trips[0].adults, "no party was asked").toBeNull();

  // The one add, no day (an Idea), naming the listing — polled, because it lands right after the mint.
  await expect
    .poll(async () => (await rows(`SELECT 1 FROM itinerary_items WHERE trip_id = $1`, [tripId])).length, { timeout: 15_000 })
    .toBe(1);
  const items = await rows<{ day_number: number | null; provider_service_id: string | null }>(
    `SELECT day_number, provider_service_id FROM itinerary_items WHERE trip_id = $1`,
    [tripId],
  );
  expect(items[0].day_number, "the add has no day: an Idea").toBeNull();
  expect(items[0].provider_service_id).toBe(listing.id);
  expect(await page.evaluate(() => sessionStorage.getItem("traveloure_pending_plan")), "the record is gone").toBeNull();

  // ── A reload creates nothing more ───────────────────────────────────────────────────────────────
  await page.reload();
  await expect(page).toHaveURL(new RegExp(`/plans/${tripId}`));
  await page.waitForLoadState("networkidle").catch(() => {});
  expect((await rows(`SELECT 1 FROM trips WHERE user_id = $1`, [user.id])).length, "still one plan").toBe(1);
  expect((await rows(`SELECT 1 FROM itinerary_items WHERE trip_id = $1`, [tripId])).length, "still one item").toBe(1);
  expect((await rows(`SELECT 1 FROM cart_items WHERE user_id = $1`, [user.id])).length, "no cart row").toBe(0);
});

test("8d — social sign-in from the guest map asks to come back to this page", async ({ page }) => {
  test.setTimeout(60_000);
  // Stop the round trip before any provider: the bug was this request going out with no returnTo.
  await page.route("**/api/login*", async (route) => {
    await route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>stopped</title>" });
  });
  // DX-4 P3: a deployment with no provider configured hides this button, so this leg would have no
  // button to click. Name the provider explicitly to keep exercising the returnTo round trip.
  await page.route("**/api/auth/providers", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "cache-control": "no-store" },
      body: JSON.stringify({ providers: ["replit"] }),
    }),
  );

  await page.goto("/experiences");
  await testid(page, "city-card-kyoto").click({ timeout: 20_000 });
  // E-2 (round 2 rulings, Nov 4, 2026; ledger `2026-11-04-round2-exp-qa`; sanctioned edit): the city card only
  // selects the city; Continue asks the occasion.
  await testid(page, "button-plan-entry-start").click();
  await testid(page, "plan-entry-group-trips").click();
  await testid(page, "button-plan-entry-start").click();
  // TEST EDIT (slip-first hotfix, ledger `2026-11-07-slip-first-landing`): the guest lands on /plans/new, Days first.
  await expect(page).toHaveURL(/\/plans\/new(\?view=days)?$/, { timeout: 15_000 });

  await testid(page, "button-guest-map-start").click();
  await expect(testid(page, "modal-sign-in")).toBeVisible({ timeout: 10_000 });

  const pending = page.waitForRequest((req) => {
    try {
      return new URL(req.url()).pathname === "/api/login";
    } catch {
      return false;
    }
  });
  await testid(page, "button-social-login").click();
  const req = await pending;
  const url = new URL(req.url());
  expect(url.pathname).toBe("/api/login");
  expect(url.searchParams.get("returnTo")).toBe("/plans/new");
  expect(url.searchParams.get("intent")).toBeNull();
  expect(url.searchParams.has("source")).toBe(false);
});
