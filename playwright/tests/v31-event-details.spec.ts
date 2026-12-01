/**
 * V31 part 2b - an event card's Details view, captured from a stubbed calendar payload. The event card's own
 * "Details" control opens the shared DetailsView; this spec proves the gallery, place line, organizer line, the
 * 1280 one-row action row with the "..." menu, the 390 equal-half pinned bar, and the no-photo / failed-photo fallback.
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://127.0.0.1:5000";
const OUT = path.resolve("playwright/v31-captures");
const FIXTURE = path.join(path.resolve("playwright/fixtures"), "d1-photo-a.png");
const PHOTO_URL = "https://storage.googleapis.com/v31-fixture/event-photo.png";
const BROKEN_URL = "https://storage.googleapis.com/v31-fixture/event-missing.png";
const WIDTHS = [1280, 390] as const;

const pad = (n: number) => String(n).padStart(2, "0");
const today = new Date();
const TODAY = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
const MONTHS = Array.from({ length: 12 }, (_, i) => {
  const d = new Date(today.getFullYear(), today.getMonth() + i, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
});

function event(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    series: null,
    title: id === "ev-photo" ? "Kyoto Culture Hall: Autumn Concert" : id === "ev-nophoto" ? "Gion Talk: A Night of Stories" : "Kiyomizu Stage: Broken Photo",
    city: "Kyoto",
    marketKey: "kyoto",
    neighbourhood: "Gion",
    venue: "Kyoto Culture Hall",
    startsAt: `${TODAY}T19:00:00Z`,
    endsAt: null,
    nights: 1,
    daysUntil: 0,
    firstDate: TODAY,
    lastDate: TODAY,
    startTime: "19:00",
    ticketUrl: "https://example.org/tickets",
    blurb: "REVIEWED EVENT TEXT one: a hall in Gion, two sets, and a host who introduces each piece.",
    imagePath: PHOTO_URL,
    vertical: "music",
    venueLocality: null,
    sourceId: id,
    ...over,
  };
}

const PHOTO = event("ev-photo");
const NO_PHOTO = event("ev-nophoto", { imagePath: null, title: "Gion Talk: A Night of Stories" });
const BROKEN = event("ev-broken", { imagePath: BROKEN_URL, title: "Kiyomizu Stage: Broken Photo" });
const CALENDAR = { months: MONTHS, events: [PHOTO, NO_PHOTO, BROKEN], bands: [], places: [] };

function pagePayload(e: ReturnType<typeof event>) {
  return {
    event: e,
    countdown: "Today",
    organizer: { host: "Kyoto Culture Hall", url: "https://example.org/hall" },
    goodToKnow: [],
    moreInCity: [],
    cityLocals: null,
  };
}

async function stub(page: Page) {
  await page.route("**/api/public/live-markets**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ launch: "kyoto", live: ["kyoto"], beta: [], dates: {} }) }),
  );
  await page.route("**/api/city-events/calendar", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(CALENDAR) }),
  );
  for (const e of [PHOTO, NO_PHOTO, BROKEN]) {
    await page.route(`**/api/city-events/${e.id}`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(pagePayload(e)) }),
    );
  }
  await page.route("**/v31-fixture/event-photo.png", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: fs.readFileSync(FIXTURE) }),
  );
  await page.route("**/v31-fixture/event-missing.png", (route) => route.fulfill({ status: 404, body: "" }));
}

async function openDetails(page: Page, id: string) {
  const trigger = page.getByTestId(`events-details-${id}`);
  await trigger.scrollIntoViewIfNeeded();
  await expect(trigger).toBeVisible({ timeout: 30_000 });
  await trigger.click();
  const view = page.getByTestId("details-view");
  await expect(view).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => view.evaluate((el) => Number(getComputedStyle(el).opacity)), { timeout: 10_000 }).toBe(1);
  return view;
}

for (const width of WIDTHS) {
  test(`V31 event Details at ${width}`, async ({ page }) => {
    test.setTimeout(120_000);
    fs.mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
    await stub(page);
    await page.goto(`${BASE}/events`);
    const view = await openDetails(page, PHOTO.id);

    await expect(view.getByTestId("details-title")).toHaveText("Kyoto Culture Hall: Autumn Concert");
    await expect(view.getByTestId("details-place")).toContainText("Kyoto");
    await expect(view.getByTestId("details-place")).toContainText("Kyoto Culture Hall");
    await expect(view.getByTestId("details-organizer")).toContainText("Dates and venue from Kyoto Culture Hall");
    await expect(view.getByTestId("details-text")).toContainText("REVIEWED EVENT TEXT one");
    await expect(view.getByTestId(width === 1280 ? "details-photo" : "details-photo-mobile")).toBeVisible();
    // The pinned bar exists in the DOM at desktop width too (md:hidden); scope to the visible row.
    const row = width === 1280 ? view.getByTestId("details-actions-desktop") : view.getByTestId("details-actions-pinned");
    await expect(row.getByTestId("details-action-slot-add")).toBeVisible();
    await expect(row.getByTestId("details-action-slot-book")).toBeVisible();
    await expect(row.getByTestId("details-action-slot-share")).toHaveCount(0);

    if (width === 1280) {
      // ONE row at 1280: no horizontal overflow, and the parked actions live behind the "..." menu.
      const overflow = await view.getByTestId("details-actions-desktop").evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow, "the 1280 action row does not overflow").toBeLessThanOrEqual(1);
      await page.screenshot({ path: path.join(OUT, "v31-event-1280.png") });
      await view.getByTestId("details-actions-more-desktop").click();
      await expect(view.getByTestId("details-actions-more-list")).toBeVisible();
      await expect(view.getByTestId("details-action-slot-share")).toBeVisible();
      await expect(view.getByTestId("details-action-slot-officialSite")).toBeVisible();
      await page.screenshot({ path: path.join(OUT, "v31-event-menu-1280.png") });
    } else {
      // The 390 pinned bar: the first two actions are EQUAL halves, the rest are under "...".
      await page.screenshot({ path: path.join(OUT, "v31-event-390.png") });
      const halves = await view.locator('[data-testid="details-actions-pinned"] > div').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)));
      expect(halves.length, "two pinned actions").toBe(2);
      expect(Math.abs(halves[0] - halves[1]), "equal halves at 390").toBeLessThanOrEqual(2);
      await view.getByTestId("details-actions-more").click();
      await expect(view.getByTestId("details-actions-more-list")).toBeVisible();
      await expect(view.getByTestId("details-action-slot-share")).toBeVisible();
      await expect(view.getByTestId("details-action-slot-officialSite")).toBeVisible();
      await page.screenshot({ path: path.join(OUT, "v31-event-menu-390.png") });
    }
  });
}

test("V31 event Details: no photo and a failed photo draw no frame", async ({ page }) => {
  test.setTimeout(120_000);
  fs.mkdirSync(OUT, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await stub(page);
  await page.goto(`${BASE}/events`);

  const clean = await openDetails(page, NO_PHOTO.id);
  await expect(clean.getByTestId("details-title")).toHaveText("Gion Talk: A Night of Stories");
  await expect(clean.getByTestId("details-photo")).toHaveCount(0);
  await page.screenshot({ path: path.join(OUT, "v31-event-nophoto-1280.png") });
  await clean.getByTestId("details-close").click();
  await expect(page.getByTestId("details-view")).toHaveCount(0);

  const broken = await openDetails(page, BROKEN.id);
  await expect(broken.getByTestId("details-gallery-desktop")).toBeHidden({ timeout: 10_000 });
  await page.screenshot({ path: path.join(OUT, "v31-event-photofail-1280.png") });
});
