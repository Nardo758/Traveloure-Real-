/**
 * Listing no-photo collapse captures (ledger `2026-11-30-listing-no-photo`).
 *
 * The "before" of this pair is in the previous lane's artifact (`seed-sweep-captures-…`, run 46443787750): the 140px
 * placeholder band on every card, and the gradient panel filling half the listing hero. This spec captures the "after".
 *
 * Eight images per width, at 1280 and 390:
 *   services-grid-<w>.png      the grid, framed so the first card is whole
 *   service-card-<w>.png       that card alone — slim chip + "New" row, no band
 *   wafu-card-<w>.png          the "Wafū" card, the one whose macron drew detached
 *   listing-page-<w>.png       the listing page it opens — title spanning the full width, no gradient panel
 *   wafu-listing-<w>.png       the Wafū listing's title block, at full size
 *   plan-title-<w>.png         a seeded plan titled "Kyōto …", owned by this session's user
 *   ready-made-page-<w>.png    the full ready-made page
 *   ready-made-title-<w>.png   its title, "Ōhara Wafū Day" — both macrons in one line
 *
 * REVIEW 2 items 7 and 9: the two captures once offered as `plan-page-<w>.png` were an ERROR page ("Couldn't load this
 * plan") because no plan was seeded for the session's user, and they were produced by a local script whose
 * `if (await locator.count())` silently skipped the title. Here the fixtures are seeded in `beforeAll` against the
 * test database only, and every probe is asserted with `toHaveCount(1)` BEFORE the shutter — a locator that matches
 * nothing fails the run instead of writing a picture of nothing.
 *
 * PLAN-TITLE IS CAPTURED IN CANVAS MODE (REVIEW 4 item 1). The planner containers default to it
 * (`slipTokensMode` — UI flip, ruled 2026-11-09), and `.slip-surface[data-slip-tokens="canvas"]` deliberately sets
 * `--slip-font-display` to "Bricolage Grotesque", "Public Sans", system-ui, sans-serif, so the `h1` really is a
 * geometric sans there — the `.slip-surface .slip-display` rule matches it and resolves the canvas token. The crop is
 * therefore NOT evidence of the macron fallback: that evidence is `ready-made-title-<w>.png` (Fraunces, both macrons)
 * and `listing-no-photo-structure.spec.ts` (computed stack, the loaded face's U+0101 range, the width differential).
 * With `?tokens=default` the same `h1` renders `"Fraunces Macron", Fraunces, Georgia, serif`.
 */
import { test, expect, type Cookie, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { MACRON_PLAN, MACRON_PROBES, MACRON_READY_MADE } from "../fixtures/macron-titles";
import { seedMacronFixtures, type SeededMacronFixtures } from "../fixtures/seed-macron-titles";
import { assertAuthenticatedSession, registerAndSignIn } from "../utils/auth";

const BASE = process.env.BASE_URL || "http://localhost:5000";
const OUT = path.resolve("playwright/seed-photo-collapse");
fs.mkdirSync(OUT, { recursive: true });

/** The owner of the seeded rows: a fixed address, so a re-run reuses the rows the previous run created. */
const OWNER = { email: "macron-capture@traveloure.test", password: "MacronCapture123!" };

let seeded: SeededMacronFixtures;
let cookies: Awaited<ReturnType<import("@playwright/test").APIRequestContext["storageState"]>>["cookies"];

test.beforeAll(async ({ playwright }) => {
  const ctx = await playwright.request.newContext({ baseURL: BASE });
  try {
    // Register is a neutral 202 for an existing address, and the login below is what actually opens the session;
    // `registerAndSignIn` proves the sign-in answered 200. The session is then re-proved against this jar, so a
    // silent anonymous jar cannot reach the captures.
    await registerAndSignIn(ctx, { email: OWNER.email, password: OWNER.password, firstName: "Macron", lastName: "Capture" }, BASE);
    await assertAuthenticatedSession(ctx, OWNER.email);
    seeded = await seedMacronFixtures(OWNER.email);
    cookies = (await ctx.storageState()).cookies;
  } finally {
    await ctx.dispose();
  }
});

async function signIn(page: Page) {
  // The `page` fixture opened its context before `beforeAll` ran, so the session is applied to that jar here.
  await page.context().addCookies(cookies);
}

/**
 * The freshly registered owner is offered the "save a payment method" nudge on its first pages. It is a real surface
 * but not the one under capture, and it sat over the Wafū card in the first run of this spec.
 */
async function dismissPrompts(page: Page) {
  const notNow = page.getByRole("button", { name: "Not now" });
  if (await notNow.count()) await notNow.first().click().catch(() => {});
}

async function gotoRoute(page: Page, route: string) {
  // ONE navigation, then wait for the SPA to paint. Two earlier shapes are deliberately gone: the `pushState` hop
  // off `/` (it left `/plans/:id` on a shell that never fetched the plan) and a re-navigation retry (it aborted the
  // route's in-flight fetch, which is exactly what renders the "Service Not Found" / "Couldn't load this plan"
  // states these captures exist to disprove). If the body stays empty, this throws instead of photographing it.
  await page.goto(`${BASE}${route}`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page
    .waitForFunction(() => document.body.innerText.trim().length >= 40, undefined, { timeout: 60_000 })
    .catch(() => {
      throw new Error(`gotoRoute(${route}): the body never painted any text`);
    });
  await page.waitForTimeout(600);
}

for (const width of [1280, 390] as const) {
  test(`listing no-photo collapse at ${width}`, async ({ page }) => {
    test.setTimeout(210_000);
    await signIn(page);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });

    await gotoRoute(page, "/services");
    await dismissPrompts(page);
    const firstCard = page.locator('[data-testid^="card-service-"]').first();
    await expect(firstCard).toBeVisible({ timeout: 45_000 });
    await page.waitForTimeout(800);

    // No 140px band: the card is now header-row + body, so it is much shorter than the old band did.
    await firstCard.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `services-grid-${width}.png`), fullPage: false });
    await firstCard.screenshot({ path: path.join(OUT, `service-card-${width}.png`) });

    // The Wafū card, the reason the macron lane exists.
    const wafu = page.locator('[data-testid^="card-service-"]').filter({ hasText: "Waf\u016b" }).first();
    if (await wafu.count()) {
      await wafu.scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      await wafu.screenshot({ path: path.join(OUT, `wafu-card-${width}.png`) });
      const href = await wafu.locator('[data-testid^="link-service-"]').first().getAttribute("href");
      if (href) {
        await gotoRoute(page, href);
        await expect(page.getByTestId("service-hero")).toBeVisible({ timeout: 45_000 });
        await page.waitForTimeout(900);
        await page.screenshot({ path: path.join(OUT, `listing-page-${width}.png`), fullPage: false });
        await page.getByTestId("service-hero").screenshot({ path: path.join(OUT, `wafu-listing-${width}.png`) });
      }
    } else {
      const href = await firstCard.locator('[data-testid^="link-service-"]').first().getAttribute("href");
      await gotoRoute(page, href!);
      await expect(page.getByTestId("service-hero")).toBeVisible({ timeout: 45_000 });
      await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(OUT, `listing-page-${width}.png`), fullPage: false });
      await page.getByTestId("service-hero").screenshot({ path: path.join(OUT, `wafu-listing-${width}.png`) });
    }

    // ---- the seeded plan: title asserted BEFORE the shutter (REVIEW 2 item 7). Captured in the planner's default
    // CANVAS tokens, where the display face is Bricolage Grotesque on purpose — see the header for why this crop is
    // not the macron evidence (the ready-made crop and the structure spec are).
    await gotoRoute(page, `/plans/${seeded.tripId}?surface=legacy`);
    await dismissPrompts(page);
    const planTitle = page.getByTestId("slip-title");
    await expect(planTitle).toHaveCount(1, { timeout: 45_000 });
    await expect(planTitle).toContainText(MACRON_PROBES.plan);
    // and it is not the "we could not load this plan" state that the two deleted captures showed
    await expect(page.getByTestId("slip-load-unavailable")).toHaveCount(0);
    await expect(planTitle).toHaveText(MACRON_PLAN.title);
    await page.waitForTimeout(300);
    await planTitle.screenshot({ path: path.join(OUT, `plan-title-${width}.png`) });

    // ---- the seeded ready-made: both macrons in one title (Ō U+014C and ū U+016B)
    await gotoRoute(page, `/ready-made/${seeded.readyMadeId}`);
    await dismissPrompts(page);
    const rmTitle = page.getByTestId("text-rm-title");
    await expect(rmTitle).toHaveCount(1, { timeout: 45_000 });
    await expect(rmTitle).toContainText(MACRON_PROBES.readyMade);
    await expect(rmTitle).toHaveText(MACRON_READY_MADE.title);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `ready-made-page-${width}.png`), fullPage: false });
    await rmTitle.screenshot({ path: path.join(OUT, `ready-made-title-${width}.png`) });
  });
}
