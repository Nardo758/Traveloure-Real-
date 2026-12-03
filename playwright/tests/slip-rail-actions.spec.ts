/**
 * slip-rail-actions.spec.ts — EVERY RAIL ACTION SURVIVED THE RELAYOUT AND STILL WORKS.
 *
 * Ledger `2026-09-06-slip-conformance` (CLAUDE.md Locked Decision 42). Runs against a LOCAL server
 * (BASE_URL), on the workflow's own PR artifact — never a deployment.
 *
 * ── WHY A DOM SUITE AND NOT ONLY THE STATIC PIN ───────────────────────────────────────────────
 * `client/src/lib/__tests__/slip-conformance.test.ts` proves every control's testid and handler
 * TEXT survived the relayout. It reads source, so it cannot see two things that matter here:
 *   · whether a control still RENDERS — a card left out of the new container, or a row inside a
 *     gate the relayout accidentally inverted, still passes a text pin perfectly;
 *   · whether pressing it still DOES what it was designed to do — a handler whose body changed,
 *     or whose target route quietly 404s, is invisible to a string comparison.
 * This suite presses them.
 *
 * ── WHAT IT DELIBERATELY DOES NOT PRESS, AND WHY (§13 — stated, never skipped silently) ───────
 *  · "Get the Trip Pass" and "Draft it with AI". Both leave the platform on the first press — a
 *    Stripe PaymentIntent and an LLM generation — and the CI server runs with stub keys and no
 *    egress. Each is asserted UP TO the point before that call: the control renders, is enabled,
 *    and carries the state it is supposed to (the server-derived price; the empty-plan meta). The
 *    Trip Pass suite (`trip-pass.spec.ts`) takes the same posture for the same reason.
 *  · "Optimize this plan" opens `BuildAroundDialog` first, so the dialog IS pressed and the run
 *    itself — which is the paid rail — is not.
 *  · The event header's D6 role chips need an occasion whose `experience_types.roles_needed` is
 *    populated AND an event on the plan; seeding that from a traveler's own API is not possible
 *    here (the occasion catalog is admin-seeded). The chips' rules are proven purely in
 *    `slip-conformance.test.ts`, and their absence on an occasion-less plan is asserted below —
 *    which is the §13 half that matters most: NULL draws nothing.
 *
 * Run: npx playwright test slip-rail-actions --project=chromium
 */
import { test, expect, type Page } from "@playwright/test";
import { execFileSync, execSync } from "child_process";
import { registerAndSignIn } from "../utils/auth";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:5000";
const uid = () => Math.random().toString(36).slice(2, 10);

/** A signed-in traveler with a plan of their own. The pattern `trip-pass.spec.ts` established. */
async function registerAndCreateTrip(page: Page, tag: string): Promise<string> {
  await registerAndSignIn(
    page.request,
    {
      email: `e2e-slip-rail-${tag}-${uid()}@example.com`,
      password: "SlipRail123!",
      firstName: "Slip",
      lastName: "Rail",
      extra: { userType: "user" },
    },
    BASE_URL,
  );
  const trip = await page.request.post(`${BASE_URL}/api/trips`, {
    data: {
      title: "Slip rail e2e plan",
      destination: "Kyoto, Japan",
      startDate: "2027-04-01",
      endDate: "2027-04-05",
    },
  });
  expect(trip.status(), await trip.text()).toBe(201);
  return (await trip.json()).id as string;
}

/** One planning row, so the plan is non-empty (the Optimize branch, and the view bar). */
async function addItem(page: Page, tripId: string): Promise<void> {
  const res = await page.request.post(`${BASE_URL}/api/trips/${tripId}/itinerary-items`, {
    data: { title: "Nanzen-ji garden", dayNumber: 1, startTime: "15:00" },
  });
  expect([200, 201], await res.text()).toContain(res.status());
}

async function openSlip(page: Page, tripId: string): Promise<void> {
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=legacy`, { waitUntil: "domcontentloaded" });
  // Main-rail (sanctioned placement edit; ledger `2026-10-08-slip-main-rail`): the rail is gone — the
  // owner's slip is ready when its bottom bar (Ask AI · Finalize) has rendered.
  // UI brief 1 (Leon): the fixed bar is gone; the slip is ready when the owner's one action row has rendered.
  await expect(page.getByTestId("slip-action-row")).toBeVisible({ timeout: 30_000 });
}

/** The ⋯ plan menu (ruling 3): Share, PDF, calendar, Browse services and feedback live here now. */
async function openPlanMenu(page: Page): Promise<void> {
  // A menu that is still closing (after a previous entry was pressed) swallows the next trigger
  // press, so wait for it to be gone, then open and confirm it opened.
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.getByTestId("slip-plan-menu").click();
  await expect(page.getByRole("menu")).toBeVisible();
}

// ── 1 · placement ─────────────────────────────────────────────────────────────────────────────

test("A1: one centered column (680px; a multi-day plan's desktop days board up to 1,152), no rail, and the bottom bar under it (rulings 3 and 7)", async ({
  page,
}) => {
  // A1 day columns (Leon, Nov 20, 2026 - sanctioned edit): "the plan page stays at most 680 wide except the
  // map and the multi-day desktop days board (up to 1,152)". This plan has five days, so at desktop width it
  // is the days board; below the board's breakpoint the same plan is back inside 680.
  // Main-rail (decision-maker, Oct 8, 2026 — sanctioned rewrite; ledger `2026-10-08-slip-main-rail`).
  // This was "the rail is a fixed right column at lg"; rulings 3 and 7 replace that layout.
  const tripId = await registerAndCreateTrip(page, "layout");
  await addItem(page, tripId);

  await page.setViewportSize({ width: 1440, height: 1000 });
  await openSlip(page, tripId);
  await expect(page.getByTestId("slip-rail")).toHaveCount(0);
  const column = await page.getByTestId(`slip-view-${tripId}`).boundingBox();
  expect(column, "the slip column has a box").toBeTruthy();
  await expect(page.locator('[data-day-layout="columns"]')).toHaveCount(1);
  expect(Math.round(column!.width)).toBeLessThanOrEqual(1152);
  await page.setViewportSize({ width: 1000, height: 1000 });
  await expect(page.locator('[data-day-layout="stack"]')).toHaveCount(1);
  const narrow = await page.getByTestId(`slip-view-${tripId}`).boundingBox();
  expect(Math.round(narrow!.width)).toBeLessThanOrEqual(680);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(page.locator('[data-day-layout="columns"]')).toHaveCount(1);
  // The bar's two actions, in the board's order: Ask AI (secondary), Finalize (primary).
  // The frame's two blocks, not the bar: Ask in the one tools row, Finalize in the foot below the days.
  const toolsRow = page.getByTestId("slip-tools-row");
  await expect(toolsRow.getByTestId("slip-action-ask-ai")).toBeVisible();
  const foot = page.getByTestId("slip-foot");
  await expect(foot.getByTestId("slip-action-finalize-plan")).toBeVisible();
  const ask = await toolsRow.getByTestId("slip-action-ask-ai").boundingBox();
  const fin = await foot.getByTestId("slip-action-finalize-plan").boundingBox();
  expect(ask!.y, "Ask sits above Finalize").toBeLessThan(fin!.y);

  // At phone width the same single column, with the bar.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("slip-action-row")).toBeVisible({ timeout: 30_000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "no horizontal scroll at phone width").toBeLessThanOrEqual(0);
});

test("A2: the view bar is ONE row of view controls — the status counts are the state board's", async ({
  page,
}) => {
  // Two slips are opened here (a plan with a row, and an empty one), and an unbundled dev server
  // spends most of that budget compiling. Only the budget is raised; every assertion is web-first.
  test.slow();
  const tripId = await registerAndCreateTrip(page, "viewbar");
  await addItem(page, tripId);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openSlip(page, tripId);

  // UI-1 (ruled 2026-11-09): the counts LEFT the view bar for the one state board, so this pin reads
  // each half where it now lives — the strip inside `slip-state-board`, the toggle inside
  // `slip-viewbar`. The invariant the pin exists for is unchanged: both are on the slip, one row each.
  const board = page.getByTestId("slip-state-board");
  const bar = page.getByTestId("slip-viewbar");
  await expect(bar).toBeVisible();
  await expect(board.getByTestId("slip-status-strip")).toBeVisible();
  await expect(bar.getByTestId("slip-view-toggle")).toBeVisible();
  await expect(bar.getByTestId("slip-status-strip")).toHaveCount(0);
  // The toggle WORKS: List is the default. Step 8b-2 (item 10, ruling 2 — sanctioned edit): Map is
  // ALWAYS reachable; with nothing located it opens on Browse, and "Your plan" says why it is empty
  // (§13 — never a city-centre fallback, never a guessed pin).
  await expect(page.getByTestId("button-slip-view-list")).toBeEnabled();
  const mapBtn = page.getByTestId("button-slip-view-map");
  await expect(mapBtn).toBeEnabled();

  // AND ON AN EMPTY PLAN THE ROW IS STILL THERE (ledger `2026-09-06-role-chips-filter`). The bar
  // used to be gated on the plan already holding rows, so a fresh plan had no view bar at all and
  // therefore no List | Map toggle — a control that simply was not on the page, which no source
  // pin can see. The placeholder reads the canvas's "Nothing added yet" and the toggle keeps its
  // honest disabled Map. §13 is untouched in the half that matters: the COUNT SEGMENTS stay
  // zero-omitting, so the strip must be absent rather than rendering "0 planning · 0 purchased" —
  // and "Nothing added yet" now sits in the state board, with the counts it stands in for.
  const emptyTrip = await registerAndCreateTrip(page, "viewbar-empty");
  await openSlip(page, emptyTrip);
  const emptyBoard = page.getByTestId("slip-state-board");
  const emptyBar = page.getByTestId("slip-viewbar");
  await expect(emptyBar).toBeVisible();
  await expect(emptyBoard.getByTestId("slip-viewbar-empty")).toHaveText("Nothing added yet");
  await expect(emptyBoard.getByTestId("slip-status-strip")).toHaveCount(0);
  await expect(emptyBar.getByTestId("slip-view-toggle")).toBeVisible();
  await expect(page.getByTestId("button-slip-view-list")).toBeEnabled();
  const emptyMapBtn = page.getByTestId("button-slip-view-map");
  await expect(emptyMapBtn).toBeEnabled();
  await emptyMapBtn.click();
  await expect(page.locator(`[data-testid="map-sheet-${emptyTrip}"]`)).toHaveAttribute("data-rail-layer", "browse");
  await page.getByTestId(`map-layer-browse-${emptyTrip}`).click();
  await expect(page.getByTestId("map-your-plan-empty")).toHaveText(/No stops are located yet/);
});

// ── 2 · the Build card's rails ────────────────────────────────────────────────────────────────

test("A3: Browse services carries this plan's id AND this plan's own destination", async ({ page }) => {
  const tripId = await registerAndCreateTrip(page, "browse");
  await openSlip(page, tripId);
  await openPlanMenu(page); // Main-rail: Browse services is a ⋯ menu entry (sanctioned placement edit)
  await page.getByTestId("slip-browse-services").click();
  await expect(page).toHaveURL(new RegExp(`/services\\?tripId=${tripId}`), { timeout: 15_000 });
  // Lane L18, ledger `2026-09-07-client-pen-scope` (brief §11.2 F7). The door passes the PLAN's
  // destination (LD 42 D13). Before this, `/services` filled its location filter from the client
  // pen — which followed the browser tab rather than the account — so a browse launched "for this
  // trip" could be filtered to a different plan's city while the screen said otherwise.
  await expect(page).toHaveURL(/[?&]location=Kyoto%2C(%20|\+)Japan/);
  // And the receiving page shows it: the filter is the plan's, read off the URL, not the pen.
  await expect(page.getByTestId("input-location")).toHaveValue("Kyoto, Japan", { timeout: 15_000 });
});

/**
 * Row 223 (sanctioned pin edit): the hire door draws only while the plan's city has an expert to hand
 * to — `expert_hook_cities` on AND the chooser has someone (`chooserHasExperts`). Seeds ONE byline-gated
 * Kyoto fixture expert (`scripts/seed-fixture-kyoto-expert.ts`, the golden path's seeder), switches
 * Kyoto on, waits for the availability answer to say yes (the setting is cached server-side for 15s),
 * and returns the restore for the switch. The fixture expert is left, as the golden path leaves its own.
 */
async function switchKyotoExpertsOn(page: Page): Promise<() => void> {
  execFileSync("npx", ["tsx", "scripts/seed-fixture-kyoto-expert.ts", "railhire"], {
    env: { ...process.env, ALLOW_TEST_ACCOUNTS: "1" },
    encoding: "utf8",
    timeout: 120_000,
  });
  const prior = psql(`SELECT setting_value FROM platform_settings WHERE setting_key = 'expert_hook_cities'`);
  psql(
    `INSERT INTO platform_settings (setting_key, setting_value) VALUES ('expert_hook_cities', '["kyoto"]')
     ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = NOW()`,
  );
  // A failing poll used to say only "false". The answer has two halves (the switch and the chooser)
  // and the chooser reads a byline gate plus routability, so print the seeded FACTS once — a
  // diagnostic, never a relaxation of the assertion.
  console.log(
    "[A4 facts] " +
      psql(
        `SELECT json_build_object(
           'setting', (SELECT setting_value FROM platform_settings WHERE setting_key = 'expert_hook_cities'),
           'forms', (SELECT json_agg(json_build_object('status', status, 'identity', identity_verification_status, 'stripe', stripe_connect_status))
                       FROM local_expert_forms WHERE email LIKE '%@traveloure-qa.test'),
           'handle', (SELECT count(*) FROM users WHERE email LIKE '%@traveloure-qa.test' AND handle IS NOT NULL AND coalesce(is_test, false) = false),
           'listings', (SELECT count(*) FROM provider_services WHERE approval_status = 'approved' AND status = 'active' AND expert_offering_type_key IS NOT NULL),
           'is_test_count', (SELECT count(*) FROM users WHERE email LIKE '%@traveloure-qa.test' AND coalesce(is_test, false)),
           'neighbourhoods', (SELECT json_agg(json_build_object('city', cn.city, 'verified', en.verified_at IS NOT NULL, 'market', en.verified_at IS NOT NULL))
                                FROM expert_neighborhoods en
                                JOIN city_neighborhoods cn ON cn.id = en.neighborhood_id
                                JOIN users u ON u.id = en.expert_id
                               WHERE u.email LIKE '%@traveloure-qa.test')
         )::text`,
      ),
  );
  // The byline gate's fourth fact is `storefrontLive` = `loadStorefront(handle) != null`. Probe the
  // public read that answers it, plus the public directory, so a failure names the failing link.
  const seededHandle = psql(
    `SELECT handle FROM users WHERE email LIKE '%@traveloure-qa.test' AND handle IS NOT NULL LIMIT 1`,
  );
  if (seededHandle) {
    const storefront = await page.request.get(`${BASE_URL}/s/${encodeURIComponent(seededHandle)}`);
    const directory = await page.request.get(`${BASE_URL}/api/experts?city=${encodeURIComponent("Kyoto")}`);
    const directoryBody = await directory.text();
    console.log(
      `[A4 probe2] handle=${seededHandle} storefront=${storefront.status()} directory=${directory.status()} ` +
        `directoryHasFixture=${directoryBody.includes("Fixture")}`,
    );
  } else {
    console.log("[A4 probe2] no seeded handle found");
  }
  await expect
    .poll(
      async () => {
        const res = await page.request.get(
          `${BASE_URL}/api/expert-availability?city=${encodeURIComponent("Kyoto, Japan")}`,
        );
        const body = (await res.json()) as { available?: boolean };
        // A failing poll used to say only "false". The answer has two halves (the switch and the
        // chooser), and the seeded facts sit behind a byline/storefront gate, so print what the
        // server actually said — this is a diagnostic, not a relaxation of the assertion.
        if (!body?.available) console.log(`[A4 probe] ${res.status()} ${JSON.stringify(body)}`);
        return body?.available;
      },
      // THE SERVER CACHES THIS ANSWER FOR 60s (`AVAILABILITY_TTL_MS`, expert-door.routes.ts:53), and
      // an earlier test in this lane has almost always asked about Kyoto before the fixture exists.
      // The old 45s poll could not outlast that cached `false` — and A4's 30s test budget truncated it
      // anyway, so the wait never even ran to its own limit. Poll past the TTL, with margin.
      { timeout: 80_000, intervals: [2_000] },
    )
    .toBe(true);
  return () => {
    if (prior) psql(`UPDATE platform_settings SET setting_value = '${prior.replace(/'/g, "''")}', updated_at = NOW() WHERE setting_key = 'expert_hook_cities'`);
    else psql(`DELETE FROM platform_settings WHERE setting_key = 'expert_hook_cities'`);
  };
}

test("A4: Hand off to a local expert opens the ONE handoff chooser (R324)", async ({ page }) => {
  // This test seeds a fixture and then waits out the server's 60s availability cache before the
  // chooser can answer yes, so it needs more than the default 30s budget.
  test.setTimeout(180_000);
  const tripId = await registerAndCreateTrip(page, "hire");
  const restore = await switchKyotoExpertsOn(page);
  try {
    await openSlip(page, tripId);
    // No advisor on a fresh plan ⇒ the hire row, and NO Expert card and NO Message row (§13: the
    // rail says nothing about a person who is not there).
    await expect(page.getByTestId("slip-rail-expert")).toHaveCount(0);
    await expect(page.getByTestId("slip-action-message-expert")).toHaveCount(0);
    await page.getByTestId("slip-action-hire-expert").click();
    // R324 (step 7b): the door is the handoff chooser — three answers; nothing is sent by opening it.
    await expect(page.getByTestId("handoff-chooser")).toBeVisible({ timeout: 10_000 });
    for (const k of ["polish", "book", "plan_all"]) await expect(page.getByTestId(`handoff-kind-${k}`)).toBeVisible();
    await expect(page.getByTestId("handoff-confirm")).toBeDisabled();
  } finally {
    restore();
  }
});

test("A5: the ONE AI action follows the item count, and stops before the external call", async ({
  page,
}) => {
  // Empty plan ⇒ Draft (LD 41 (b)). NOT PRESSED: the press calls the generate rail, which needs
  // an LLM the CI server has no key for. Asserted up to the press.
  const emptyTrip = await registerAndCreateTrip(page, "draft");
  await openSlip(page, emptyTrip);
  const draft = page.getByTestId("slip-action-draft-ai");
  await expect(draft).toBeVisible();
  await expect(draft).toBeEnabled();
  // Main-rail (sanctioned placement edit): the empty plan's AI action is the Empty board's draft card
  // button — the board's own words — rather than the rail row whose meta read "empty plan".
  await expect(draft).toContainText("Quick draft");
  // Smoke 9 S9-4: the optimizer card still leads the page, but on an undrafted plan it says "Draft
  // first" and its CTA is disabled — never "this draft already works".
  await expect(page.getByTestId("optimizer-lead-draft-first")).toHaveText("Draft first — Optimize works on a drafted plan");
  await expect(page.getByTestId("slip-action-optimize")).toBeDisabled();

  // One row of any status ⇒ Optimize, and pressing it opens the review-first dialog. The RUN is
  // the paid rail and is not started here.
  const fullTrip = await registerAndCreateTrip(page, "optimize");
  await addItem(page, fullTrip);
  await openSlip(page, fullTrip);
  await expect(page.getByTestId("slip-action-draft-ai")).toHaveCount(0);
  await page.getByTestId("slip-action-optimize").click();
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });
});

test("A6: no standing Trip Pass card — it is offered under the optimizer card after the first run (ruling 3)", async ({
  page,
}) => {
  // Main-rail (decision-maker, Oct 8, 2026 — sanctioned rewrite; ledger `2026-10-08-slip-main-rail`).
  // A plan that has never been optimized shows no Trip Pass offer at all; the pass's price, buy control
  // and "N optimizer runs" copy are the SAME `TripPassCard` (trip-pass.spec.ts and trip-pass-copy pin
  // them). A run cannot be started here (the paid rail; stub Stripe), so the after-a-run half is pinned
  // by source in slip-conformance §1.
  const tripId = await registerAndCreateTrip(page, "pass");
  await addItem(page, tripId);
  await openSlip(page, tripId);
  await expect(page.getByTestId("slip-action-optimize")).toBeVisible();
  await expect(page.getByTestId("slip-trip-pass-offer")).toHaveCount(0);
  await expect(page.getByTestId("slip-rail-trip-pass")).toHaveCount(0);
  const status = await (await page.request.get(`${BASE_URL}/api/trips/${tripId}/trip-pass`)).json();
  expect(status.runsPerTrip, "the server states the run allowance the offer prints").toBeGreaterThan(0);
});

// ── 3 · the Plan card ─────────────────────────────────────────────────────────────────────────

// A7 ("Stops & timezone opens the ONE planning modal") is RETIRED by ruling 3 (sanctioned; ledger
// `2026-10-08-slip-main-rail`): the rail's row is gone and the header's stops line is the one door —
// A11 below presses `slip-meta-stops-edit` and asserts the same plan modal opens.

test("A8: the tools tray opens the existing tools (surface step 2)", async ({ page }) => {
  // Ledger `2026-10-03-surface-step2-tools-tray`: the Plan card's logistics collapsibles and the
  // contract board left the rail; the group manifest's tools open them from the slip's tray.
  const tripId = await registerAndCreateTrip(page, "plan");
  await openSlip(page, tripId);
  // A10 fix (Leon, Nov 22 2026): a plan with no occasion resolves to plain_plan, which the app treats as a trip,
  // so the strip is drawn INSTEAD of the tray row. Same tools, same sheets - only the container changed.
  const strip = page.getByTestId("slip-told-strip");
  await expect(strip).toBeVisible();
  // Only live tools render (ledger `2026-10-08-tools-tray-live-only`, sanctioned rewrite): a tool
  // with no existing component draws nothing, and the tray says "coming soon" nowhere.
  await expect(strip).not.toContainText("coming soon");
  // Step 9c D7 (ledger `2026-10-07-step9c-leg-options`; sanctioned amendment): Getting around is live —
  // it reads the plan's own days and every gap between their stops.
  // QW-4 (stage-aware tray): a fresh plan has no two stops, so neither content-gated chip is drawn —
  // the tray never offers a tool that would open empty.
  await expect(page.getByTestId("slip-told-getting_around")).toHaveCount(0);
  await expect(page.getByTestId("slip-told-pace")).toHaveCount(0);
  // Two stops make both questions answerable; the slip then draws both chips.
  await addItem(page, tripId);
  await addItem(page, tripId);
  await openSlip(page, tripId);
  await page.getByTestId("slip-told-getting_around").click();
  await expect(page.getByTestId("tool-sheet-getting_around")).toBeVisible();
  // Production smoke F1 (ledger `2026-10-08-getting-around-every-gap`; sanctioned): a free plan says where
  // travel times come from, and its days are listed rather than replaced by an empty line.
  await expect(page.getByTestId("getting-around-header")).toHaveText("Travel times come with Optimize");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("tool-sheet-getting_around")).toHaveCount(0);
  // Pace opens the EXISTING energy budget in a sheet.
  await page.getByTestId("slip-told-pace").click();
  await expect(page.getByTestId("tool-sheet-pace")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("tool-sheet-pace")).toHaveCount(0);
  // The rail no longer mounts the logistics section.
  await expect(page.getByTestId("slip-logistics-section")).toHaveCount(0);
  await expect(page.getByTestId("button-toggle-slip-contracts")).toHaveCount(0);
});

// ── 4 · the Share card ────────────────────────────────────────────────────────────────────────

test("A9: Share mints a token link; PDF and .ics answer 200", async ({ page }) => {
  const tripId = await registerAndCreateTrip(page, "share");
  await addItem(page, tripId);
  await openSlip(page, tripId);
  await openPlanMenu(page); // Main-rail: Share, PDF and calendar are ⋯ menu entries (sanctioned placement edit)

  const sharePost = page.waitForResponse(
    (r) => r.url().includes(`/api/trips/${tripId}/share`) && r.request().method() === "POST",
  );
  await page.getByTestId("slip-action-share").click();
  const shareRes = await sharePost;
  expect(shareRes.status()).toBe(200);
  const shareBody = await shareRes.json();
  expect(typeof shareBody.shareToken, JSON.stringify(shareBody)).toBe("string");
  expect(String(shareBody.shareToken).length).toBeGreaterThan(0);

  // The two downloads are plain anchors at the routes the ONE builder names; pressing them starts
  // a browser download, so the ROUTES are exercised over the same authenticated session instead.
  await openPlanMenu(page); // the menu closed when Share was pressed
  await expect(page.getByTestId("slip-action-pdf")).toHaveAttribute(
    "href",
    `/api/trips/${tripId}/pdf`,
  );
  await expect(page.getByTestId("slip-action-calendar")).toHaveAttribute(
    "href",
    `/api/trips/${tripId}/calendar`,
  );
  expect((await page.request.get(`${BASE_URL}/api/trips/${tripId}/pdf`)).status()).toBe(200);
  const ics = await page.request.get(`${BASE_URL}/api/trips/${tripId}/calendar`);
  expect(ics.status()).toBe(200);
  expect(await ics.text()).toContain("BEGIN:VCALENDAR");
});

// ── 5 · the Finish card, and the finished state's own two controls ────────────────────────────

test("A10: Finalize writes a version and opens the chooser; then View as Trip card and Reopen", async ({
  page,
}) => {
  const tripId = await registerAndCreateTrip(page, "finalize");
  await addItem(page, tripId);
  await openSlip(page, tripId);

  const finalizePost = page.waitForResponse(
    (r) => r.url().includes(`/api/trips/${tripId}/finalize`) && r.request().method() === "POST",
  );
  await page.getByTestId("slip-action-finalize-plan").click();
  const finalizeRes = await finalizePost;
  expect(finalizeRes.status()).toBe(200);
  const body = await finalizeRes.json();
  expect(body.finalizedAt, JSON.stringify(body)).toBeTruthy();
  await expect(page.getByTestId("finalize-modal")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("finalize-back").click();

  // The finished state is the ONLY home of "View as Trip card" — before a snapshot exists that
  // link bounces back here, which is why the pre-final Preview control was removed.
  await page.reload({ waitUntil: "domcontentloaded" });
  const viewCard = page.getByTestId("slip-action-view-trip-card");
  await expect(viewCard).toBeVisible({ timeout: 30_000 });
  await viewCard.click();
  await expect(page).toHaveURL(new RegExp(`/trip/${tripId}`), { timeout: 15_000 });

  // ── L9 (ledger `2026-09-07-trip-card-one-page`; CLAUDE.md Locked Decision 45 (6)) ────────────
  // THE TRIP CARD IS ONE PAGE. A final plan renders the card and the rail with NO tab shell; the
  // three triggers the shell carried are gone. The static pins read the source; this asserts the
  // page a traveler actually gets.
  await expect(page.getByTestId("trip-card-page")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId(`card-plan-${tripId}`)).toBeVisible({ timeout: 30_000 });
  for (const tab of ["tab-itinerary", "tab-bookings", "tab-logistics"]) {
    await expect(page.getByTestId(tab)).toHaveCount(0);
  }
  // The right rail renders for the owner. The booking-agent card is removed while the agent lane is parked (P-6).
  await expect(page.getByTestId("trip-card-rail")).toBeVisible({ timeout: 15_000 });
  // No advisor on this plan ⇒ the Expert card says so; the hire picker stays on the slip (D16).
  await expect(page.getByTestId("trip-card-expert-none")).toBeVisible();
  // §13: the Purchases drawer renders because the payload ANSWERED (an empty booking list), and
  // it says there are none rather than showing a spinner or a fabricated row.
  await expect(page.getByTestId(`collapsed-purchases-${tripId}`)).toBeVisible();

  await page.goto(`${BASE_URL}/plans/${tripId}?surface=legacy`, { waitUntil: "domcontentloaded" });
  const reopenPost = page.waitForResponse(
    (r) => r.url().includes(`/api/trips/${tripId}/reopen`) && r.request().method() === "POST",
  );
  await page.getByTestId("slip-action-reopen").click();
  expect((await reopenPost).status()).toBe(200);
});

// ── 6 · the header, and the event header's D6 silence ─────────────────────────────────────────

test("A11: the working header prints no version; §13 — no roles, no chips", async ({ page }) => {
  const tripId = await registerAndCreateTrip(page, "header");
  await addItem(page, tripId);
  await openSlip(page, tripId);

  await expect(page.getByTestId("slip-header")).toBeVisible();
  await expect(page.getByTestId("slip-tracking-ref")).toHaveCount(0);
  await expect(page.getByTestId("slip-header")).not.toContainText(/\bv\d+\b/);
  // The stops line and its owner-only Edit affordance are untouched by the relayout.
  await expect(page.getByTestId("slip-meta-stops")).toContainText("Kyoto");
  await page.getByTestId("slip-meta-stops-edit").click();
  await expect(page.getByTestId("plan-modal")).toBeVisible({ timeout: 15_000 });
});

// ── 7 · /trip/:id is not a planning surface (L9; LD 42 D8) ────────────────────────────────────

test("A12: a PRE-FINAL plan on /trip/:id gets the notice and one action to the slip, never a card", async ({
  page,
}) => {
  // Ledger `2026-09-07-trip-card-one-page`. The tab shell is gone, and with it the risk that a
  // plan with no final quietly renders an editable second planning surface. The pre-final branch
  // keys on `finalVersion` — the SAME rule `PlanCard` applies — and this asserts it still fires
  // for a plan that was never finalized, and that no card, rail or tab renders behind it.
  const tripId = await registerAndCreateTrip(page, "prefinal");
  await addItem(page, tripId);
  await page.goto(`${BASE_URL}/trip/${tripId}`, { waitUntil: "domcontentloaded" });

  await expect(page.getByTestId("trip-not-final-notice")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("trip-card-page")).toHaveCount(0);
  await expect(page.getByTestId("trip-card-rail")).toHaveCount(0);
  for (const tab of ["tab-itinerary", "tab-bookings", "tab-logistics"]) {
    await expect(page.getByTestId(tab)).toHaveCount(0);
  }

  await page.getByTestId("button-go-to-slip").click();
  await expect(page).toHaveURL(new RegExp(`/plans/${tripId}`), { timeout: 15_000 });
});

// ── 13 · smoke 13 #5: withdraw confirms on the banner, without a reload ──────────────────────────

/** psql against the CI database (the booking-payment-isolation helper's shape). */
function psql(query: string): string {
  const db = process.env.DATABASE_URL;
  if (!db) throw new Error("DATABASE_URL is not set — cannot seed the handoff row");
  return execSync(`psql '${db}' -t -A -c '${query.replace(/'/g, `'\\''`)}'`, { encoding: "utf8" }).trim();
}

test("A13: Withdraw shows 'Request withdrawn — hold released' and the finding line clears, no reload", async ({ page }) => {
  const tripId = await registerAndCreateTrip(page, "withdraw");
  const me = await (await page.request.get(`${BASE_URL}/api/auth/user`)).json();
  // A handoff waiting for a local, with NO hold to release (CI's Stripe key is a stub, so the
  // authorize step cannot run here — the withdraw path itself is what this pins).
  const tripSql = tripId.replace(/'/g, "''");
  const userSql = String(me.id).replace(/'/g, "''");
  psql(`INSERT INTO expert_requests (user_id, trip_id, destination_city, request_type, status, handoff_kind, scope_item_ids, fee_cents, traveler_fee_cents, change_rounds, authorized_at, created_at)
        VALUES ('${userSql}', '${tripSql}', 'kyoto, japan', 'handoff_polish', 'proposed', 'polish', '[]'::jsonb, 0, 0, 0, NOW(), NOW())`);
  await openSlip(page, tripId);
  const line = page.getByTestId("handoff-banner-line").first();
  // Smoke 13 #4/#7: no expert named before accept, and the city by name.
  await expect(line).toHaveText(/^Finding your Kyoto local/, { timeout: 15_000 });
  let reloaded = false;
  page.on("framenavigated", (f) => {
    if (f === page.mainFrame()) reloaded = true;
  });
  await page.getByTestId("handoff-withdraw").click();
  await expect(page.getByTestId("handoff-banner")).toHaveAttribute("data-state", "withdrawn", { timeout: 15_000 });
  await expect(line).toHaveText("Request withdrawn — hold released");
  await expect(page.getByText(/Finding your Kyoto local/)).toHaveCount(0);
  await expect(page.getByTestId("handoff-withdraw")).toHaveCount(0);
  expect(reloaded, "the banner moved without a page reload").toBe(false);
});

// ── SS-2 Phase D, pin 1 (ledger `2026-10-10-ss2d-pins`; LD 62, R323) ──────────────────────────
// Finalize's "Travel expert" lane is the ONE handoff door: continuing closes the chooser and opens
// the HandoffChooser on "book" with the plan's unbooked items — and sends NOTHING. The request is
// made only when the traveler confirms inside the HandoffChooser (with its hold), never by the
// Finalize continue. The retired finalize-booking-modal test asserted the old POST.
test("A14: Finalize's expert lane opens the HandoffChooser on 'book' and sends no expert request (LD 62)", async ({
  page,
}) => {
  // A14 arranges its OWN Kyoto availability instead of relying on A4's leftover 60s cache: CI does
  // not seed `expert_hook_cities`, and #2173's honest cache invalidates the delete A4's restore does.
  test.setTimeout(180_000);
  const tripId = await registerAndCreateTrip(page, "fin-expert");
  await addItem(page, tripId);
  // ORDER MATTERS: `useExpertAvailability` caches for 60s, so the switch must be on before openSlip.
  const restore = await switchKyotoExpertsOn(page);
  try {
    await openSlip(page, tripId);

    const expertRequests: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && /\/api\/expert-requests\b/.test(r.url())) expertRequests.push(r.url());
    });

    await page.getByTestId("slip-action-finalize-plan").click();
    await expect(page.getByTestId("finalize-modal")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("finalize-option-expert").click();
    await page.getByTestId("finalize-continue").click();

    await expect(page.getByTestId("finalize-modal")).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByTestId("handoff-chooser")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("handoff-kind-polish")).toHaveAttribute("aria-checked", "true");
    // Nothing is sent by opening the chooser; its confirm is the request.
    await page.waitForTimeout(1_000);
    expect(expertRequests, "Finalize's expert lane must not POST /api/expert-requests").toEqual([]);
  } finally {
    restore();
  }
});


// ── SS-2 Phase D, pin 2 (ledger `2026-10-10-ss2d-pins`; smoke 10, `2026-10-04-smoke10-fixes`) ──
// A plan-backed /itinerary-comparison/:id renders that plan's Versions board and applies NOTHING;
// `?autoApply=1` changes nothing. The run is seeded (one generated comparison, one AI variant) so no
// model and no charge is involved.
test("A15: a plan-backed comparison opens the Versions board and sends no apply call; ?autoApply=1 changes nothing (smoke 10)", async ({
  page,
}) => {
  const tripId = await registerAndCreateTrip(page, "versions");
  const userId = psql(`SELECT user_id FROM trips WHERE id = '${tripId}'`);
  expect(userId, "the minted plan has an owner").toBeTruthy();
  const comparisonId = psql(`SELECT gen_random_uuid()`);
  psql(`INSERT INTO itinerary_comparisons (id, user_id, trip_id, title, destination, travelers, status, optimized_at)
        VALUES ('${comparisonId}', '${userId}', '${tripId}', 'Slip rail versions', 'Kyoto, Japan', 2, 'generated', NOW())`);
  psql(`INSERT INTO itinerary_variants (id, comparison_id, name, source, status)
        VALUES (gen_random_uuid(), '${comparisonId}', 'AI optimized', 'ai_optimized', 'generated')`);

  const applyCalls: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/apply-to-trip")) applyCalls.push(r.url());
  });

  for (const suffix of ["", "?autoApply=1"]) {
    await page.goto(`${BASE_URL}/itinerary-comparison/${comparisonId}${suffix}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("plan-versions-page")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("versions-board")).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(2_000);
    expect(new URL(page.url()).pathname, `${suffix || "no flag"}: the page stays on the board`).toBe(
      `/itinerary-comparison/${comparisonId}`,
    );
  }
  expect(applyCalls, "opening the board — with or without ?autoApply=1 — applies nothing").toEqual([]);
});
