/**
 * The swept surfaces' title stack, captured at 1280 and 390 (ledger `2026-11-30-listing-no-photo`, REVIEW 2 item 13).
 *
 * The lane changed ONE title stack on ~26 files. The listing/card/ready-made captures prove the surfaces the lane was
 * opened for; these six prove the sweep did not change a surface's FACE on the way past — the representative set the
 * review asked for. Each capture is taken only after the surface's own title is asserted (count 1) AND its computed
 * `fontFamily` is asserted to start with the macron face: a capture of a surface whose title silently fell back to
 * the body sans would be a picture of the defect, not the fix.
 *
 * Six images per width, under `swept/`:
 *   landing-hero-<w>.png   /                    the hero and its H1
 *   events-<w>.png         /events              the year/What's-on headings
 *   event-detail-<w>.png   /events/<sourceId>   the event's own H1
 *   dashboard-<w>.png      /dashboard           the signed-in console's welcome line
 *   expert-card-<w>.png    /experts             the first expert card
 *   storefront-<w>.png     the card's own link  the storefront it opens
 */
import { test, expect, type Cookie, type Locator, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { registerAndSignIn, assertAuthenticatedSession } from "../utils/auth";

const BASE = process.env.BASE_URL || "http://localhost:5000";
const OUT = path.resolve("playwright/seed-photo-collapse/swept");
fs.mkdirSync(OUT, { recursive: true });

/** Same owner the capture spec seeds; the session only needs to read the console and the public surfaces. */
const OWNER = { email: "macron-capture@traveloure.test", password: "MacronCapture123!" };

let cookies: Cookie[] = [];

test.beforeAll(async ({ playwright }) => {
  const ctx = await playwright.request.newContext({ baseURL: BASE });
  try {
    await registerAndSignIn(ctx, { email: OWNER.email, password: OWNER.password, firstName: "Macron", lastName: "Capture" }, BASE);
    await assertAuthenticatedSession(ctx, OWNER.email);
    cookies = (await ctx.storageState()).cookies;
  } finally {
    await ctx.dispose();
  }
});

async function gotoRoute(page: Page, route: string) {
  await page.goto(`${BASE}${route}`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page
    .waitForFunction(() => document.body.innerText.trim().length >= 40, undefined, { timeout: 60_000 })
    .catch(() => {
      throw new Error(`gotoRoute(${route}): the body never painted any text`);
    });
  await page.waitForTimeout(600);
}

async function dismissPrompts(page: Page) {
  const notNow = page.getByRole("button", { name: "Not now" });
  if (await notNow.count()) await notNow.first().click().catch(() => {});
}

/** The claim these captures stand for: this surface's title draws in the one stack, macron face first. */
async function expectMacronStack(title: Locator, surface: string) {
  const stack = await title.evaluate((el) => getComputedStyle(el).fontFamily);
  expect(stack.startsWith('"Fraunces Macron"'), `${surface} title stack starts with the macron face: ${stack}`).toBe(true);
}

for (const width of [1280, 390] as const) {
  test(`swept surfaces at ${width}`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.context().addCookies(cookies);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });

    // ---- landing hero
    // V24: a traveler's `/` is the R3 board; this capture is the legacy landing hero.
    await gotoRoute(page, "/?surface=legacy");
    await dismissPrompts(page);
    const landingH1 = page.locator('[data-testid="landing-root"] h1').first();
    await expect(landingH1).toHaveCount(1, { timeout: 45_000 });
    await expectMacronStack(landingH1, "landing hero");
    await page.screenshot({ path: path.join(OUT, `landing-hero-${width}.png`), fullPage: false });

    // ---- events
    await gotoRoute(page, "/events");
    await expect(page.getByTestId("global-calendar")).toBeVisible({ timeout: 45_000 });
    const eventsH1 = page.locator("h1").first();
    await expect(eventsH1).toHaveCount(1);
    await expectMacronStack(eventsH1, "events");
    await expect(page.getByTestId("events-year-title")).toHaveCount(1);
    await expectMacronStack(page.getByTestId("events-year-title"), "events year");
    await page.screenshot({ path: path.join(OUT, `events-${width}.png`), fullPage: false });

    // ---- event detail, reached from the events page (never a guessed id)
    // V31 2b: a row's Details opens the shared sheet, so the page's own address is carried by that control, not by
    // an anchor. Read the source id off the row and open its page exactly as before.
    const eventSourceId = await page.locator('[data-testid^="events-details-"]').first().getAttribute("data-source-id");
    expect(eventSourceId, "the events page names the event's own address").toBeTruthy();
    await gotoRoute(page, `/events/${encodeURIComponent(eventSourceId!)}`);
    const eventTitle = page.getByTestId("event-detail-title");
    await expect(eventTitle).toHaveCount(1, { timeout: 45_000 });
    await expectMacronStack(eventTitle, "event detail");
    await page.screenshot({ path: path.join(OUT, `event-detail-${width}.png`), fullPage: false });

    // ---- dashboard (signed in)
    await gotoRoute(page, "/dashboard");
    await dismissPrompts(page);
    const welcome = page.getByTestId("text-welcome");
    await expect(welcome).toHaveCount(1, { timeout: 45_000 });
    await expectMacronStack(welcome, "dashboard");
    await page.screenshot({ path: path.join(OUT, `dashboard-${width}.png`), fullPage: false });

    // ---- expert card, then the storefront its own action opens. The SERIF name lives on the `anchor` treatment
    // (the city-feed bento lead card, `discover-location.tsx`); the compact browse card on /experts deliberately
    // draws its name in the body sans, so /experts would photograph the wrong card and the wrong face.
    await gotoRoute(page, "/discover/location/Kyoto");
    const anchorCards = page.locator('[data-expert-variant="anchor"]');
    await expect(anchorCards.first()).toBeVisible({ timeout: 45_000 });
    // A handle-first card opens `/s/:handle`, a different template that does not draw `storefront-name`; prefer the
    // card whose canonical link is `/experts/:id` so the capture below is the storefront template this lane touched.
    let card = anchorCards.first();
    let storefrontHref: string | null = null;
    for (let i = 0; i < (await anchorCards.count()); i++) {
      const candidate = anchorCards.nth(i);
      const href = await candidate.locator("a[href]").first().getAttribute("href");
      if (href?.startsWith("/experts/")) {
        card = candidate;
        storefrontHref = href;
        break;
      }
    }
    if (!storefrontHref) {
      const id = ((await card.getAttribute("data-testid")) ?? "").replace("card-expert-", "");
      expect(id, "the expert card carries an id").toBeTruthy();
      storefrontHref = `/experts/${id}`;
    }
    const expertName = card.getByTestId("text-expert-name").first();
    await expect(expertName).toHaveCount(1);
    await expectMacronStack(expertName, "expert card");
    await card.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await card.screenshot({ path: path.join(OUT, `expert-card-${width}.png`) });

    await gotoRoute(page, storefrontHref);
    const storefrontName = page.getByTestId("storefront-name");
    await expect(storefrontName).toHaveCount(1, { timeout: 45_000 });
    await expectMacronStack(storefrontName, "storefront");
    await page.screenshot({ path: path.join(OUT, `storefront-${width}.png`), fullPage: false });
  });
}
