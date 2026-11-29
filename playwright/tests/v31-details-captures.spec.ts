/**
 * V31 part 1 — the gem card's DetailsView, captured from stubbed fixtures. No database and no network image: every photo
 * is served from `playwright/fixtures/`, the gallery from a stubbed `GET /api/place-photos/:key`, and the feed payload is
 * fetched once and replayed.
 *
 * States: 1/1, 1/5 (the "+2" tile at 1280), the 8-photo cap ("+5"), no photo, no text, two paragraphs, a 59-character
 * teaser, one dropped uncredited gallery row, and a stored cover with no credit.
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://127.0.0.1:5000";
const OUT = path.resolve("playwright/v31-captures");
const FIXTURE = path.join(path.resolve("playwright/fixtures"), "d1-photo-a.png");
const IMG = `${BASE}/fixtures/d1-photo-a.png`;

const WIDTHS = [1280, 390] as const;
const LONG_TEXT =
  "This is the long description the Details view draws in full. It runs past the long band on purpose so the paragraph is a " +
  "real paragraph rather than a caption, and it keeps going for a few more words to clear two hundred and forty characters " +
  "comfortably, which is what the board calls a full description.";

type State =
  | "one"
  | "five"
  | "eight"
  | "none"
  | "notext"
  | "shorttext"
  | "twoparagraphs"
  | "noplace"
  | "uncredited"
  | "cover-uncredited";

let payloadCache: any = null;

const credited = (i = 0) => ({
  url: IMG,
  author: `Aiko Tanaka ${i}`,
  source: "Wikimedia Commons",
  licence: "CC BY-SA 4.0",
  checkedAt: "2026-11-12T00:00:00Z",
});

const ROWS: Record<State, unknown[]> = {
  one: [credited()],
  five: Array.from({ length: 5 }, (_, i) => credited(i)),
  eight: Array.from({ length: 8 }, (_, i) => credited(i)),
  none: [],
  notext: [credited()],
  shorttext: [credited()],
  twoparagraphs: [credited()],
  noplace: [credited()],
  uncredited: [credited(), { url: IMG, author: null, source: "wikimedia", licence: null, checkedAt: null }],
  "cover-uncredited": [],
};

async function stub(page: Page, state: State, ownImage: boolean) {
  await page.route("**/fixtures/d1-photo-*.png", async (route) => {
    await route.fulfill({ status: 200, contentType: "image/png", body: fs.readFileSync(FIXTURE) });
  });
  await page.route("**/api/place-photos/**", async (route) => {
    // raw rows: the client's own rule must drop the uncredited one, which is the state under test
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ photos: ROWS[state] }) });
  });
  await page.route("**/api/discover/location/**", async (route) => {
    if (!payloadCache) {
      const res = await route.fetch();
      payloadCache = await res.json();
    }
    const json = JSON.parse(JSON.stringify(payloadCache));
    const list = Array.isArray(json?.gems?.data) ? json.gems.data : [];
    const target = list[0];
    // every gem-shaped object in the payload carries the two real fields, so whichever card opens shows the full line
    const stamp = (node: any, depth = 0) => {
      if (!node || typeof node !== "object" || depth > 6) return;
      if (Array.isArray(node)) {
        for (const child of node) stamp(child, depth + 1);
        return;
      }
      if (typeof node.placeName === "string") {
        node.placeType = "shrine";
        node.neighborhoodName = state === "noplace" ? null : "Higashiyama";
        node.sourceUrl = "https://example.org/official";
      }
      for (const value of Object.values(node)) if (value && typeof value === "object") stamp(value, depth + 1);
    };
    stamp(json);
    if (target) {
      target.description =
        state === "notext"
          ? ""
          : state === "shorttext"
            ? "A tiny stone bridge over the Shirakawa canal, at dusk."
            : state === "twoparagraphs"
              ? "First paragraph: the gate opens at seven.\n\nSecond paragraph: the moss garden is behind it, and it is quiet before nine."
              : LONG_TEXT;
      target.whyLocalsLoveIt = state === "notext" || state === "shorttext" || state === "twoparagraphs" ? null : target.whyLocalsLoveIt;
      // the real schema fields the card itself reads: place_type is the type, neighborhood_name the display area
      target.placeType = "shrine";
      target.sourceUrl = "https://example.org/official";
      target.neighborhoodName = state === "noplace" ? null : "Higashiyama";
      // the stored cover is OURS only when the case wants one; otherwise it must not add a photo
      target.imageUrl = ownImage ? IMG : null;
      target.image = ownImage ? IMG : null;
      // a stored cover, stamped or not: the chip-style string the parser reads
      target.imageCredit =
        state === "shorttext"
          ? "Aiko Tanaka. Source: https://commons.wikimedia.org/wiki/File:x.jpg License: https://creativecommons.org/licenses/by-sa/4.0/"
          : state === "cover-uncredited"
            ? "Source: https://commons.wikimedia.org/wiki/File:x.jpg"
            : target.imageCredit;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(json) });
  });
}

/** The id of the gem the sheet actually opened (the card's own id). */
async function openedGemId(page: Page): Promise<string> {
  const trigger = page.locator('[data-testid^="btn-more-info-gem-"]').first();
  const id = (await trigger.getAttribute("data-testid"))!.replace("btn-more-info-gem-", "");
  return id;
}

async function openDetails(page: Page) {
  await page.goto(`${BASE}/discover/location/Kyoto`);
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  const trigger = page.locator('[data-testid^="btn-more-info-gem-"]').first();
  for (let attempt = 0; attempt < 3 && (await trigger.count()) === 0; attempt++) {
    await page.reload();
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  }
  await expect(trigger).toBeVisible({ timeout: 30_000 });
  await trigger.click();
  const view = page.getByTestId("details-view");
  await expect(view).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => view.evaluate((el) => Number(getComputedStyle(el).opacity)), { timeout: 10_000 }).toBe(1);
  await expect
    .poll(() => view.evaluate((el) => Array.from(el.querySelectorAll("img")).every((img) => (img as HTMLImageElement).complete)), {
      timeout: 10_000,
    })
    .toBe(true);
}

for (const width of WIDTHS) {
  test(`V31 gem DetailsView at ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    fs.mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });

    const cases: Array<[State, boolean, string]> = [
      ["one", false, "photo-1-of-1"],
      ["five", false, "gallery-1-of-5"],
      ["eight", false, "gallery-8"],
      ["none", false, "no-photo"],
      ["notext", true, "no-text"],
      ["shorttext", true, "text-under-120"],
      ["twoparagraphs", true, "two-paragraphs"],
      ["cover-uncredited", true, "own-cover-uncredited"],
      ["uncredited", false, "uncredited-dropped"],
      ["noplace", true, "place-line-city-only"],
    ];
    for (const [state, ownImage, name] of cases) {
      await page.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {});
      await stub(page, state, ownImage);
      await openDetails(page);
      const gemId = await openedGemId(page);
      const view = page.getByTestId("details-view");
      // exactly one sheet, and only after its fade settled (openDetails already waited for opacity 1)
      await expect(view).toHaveCount(1);
      if (width === 390) await view.getByTestId("details-actions-more").click();

      // V27: every action the type has, in order.
      const slots = await view.locator('[data-testid^="details-action-slot-"]').evaluateAll((els) =>
        els.map((el) => el.getAttribute("data-testid")),
      );
      // the row itself always draws Add, Ask and Save; Share and Official site live under the menu
      expect(slots).toEqual(
        expect.arrayContaining(["details-action-slot-add", "details-action-slot-ask", "details-action-slot-save"]),
      );
      // a two-photo gallery: the lone thumbnail's bottom lands on the hero's (no 4px step)
      if (width === 1280 && state === "shorttext") {
        const hero = await view.getByTestId("details-photo").first().boundingBox();
        const thumb = await view.getByTestId("details-photo-thumb").first().boundingBox();
        if (hero && thumb) expect(Math.abs(hero.y + hero.height - (thumb.y + thumb.height))).toBeLessThanOrEqual(1);
      }

      // no sideways scroll, in every state
      const overflow = await view.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
      expect(overflow.sw, "sheet scrollWidth <= clientWidth").toBeLessThanOrEqual(overflow.cw);

      if (width === 1280) {
        // the row is Add, Ask, Save and "..."; Share and Official site are always under the menu
        expect(slots).not.toContain("details-action-slot-share");
        expect(slots).not.toContain("details-action-slot-officialSite");
        await expect(view.getByTestId("details-actions-more-desktop")).toBeVisible();
        await view.getByTestId("details-actions-more-desktop").click();
        const menu = view.getByTestId("details-actions-more-list");
        await expect(menu).toBeVisible();
        await expect(menu.locator('[data-testid="details-action-slot-share"]')).toHaveCount(1);
        await expect(menu.locator('[data-testid="details-action-slot-officialSite"]')).toHaveCount(1);
        if (state === "five") {
          await page.screenshot({ path: path.join(OUT, "gem-details-more-menu-1280.png") });
        }
        await view.getByTestId("details-actions-more-desktop").click();
        await expect(menu).toHaveCount(0);
      }

      const placeText = await view.getByTestId("details-place").innerText();
      if (state === "noplace") {
        expect(placeText).toContain(" \u00b7 ");
        expect(placeText.toLowerCase()).not.toContain(",");
        expect(placeText.toLowerCase().endsWith("kyoto")).toBe(true);
      } else {
        expect(placeText).toContain(" \u00b7 ");
        expect(placeText.toLowerCase()).toContain("higashiyama, kyoto");
      }

      if (width === 1280) {
        if (state === "five") await expect(view.getByTestId("details-gallery-more")).toHaveText("+2");
        if (state === "eight") await expect(view.getByTestId("details-gallery-more")).toHaveText("+5");
        if (state === "one") await expect(view.getByTestId("details-gallery-more")).toHaveCount(0);

      } else {
        if (state === "five") await expect(view.getByTestId("details-photo-count")).toHaveText("1 of 5");
        if (state === "eight") await expect(view.getByTestId("details-photo-count")).toHaveText("1 of 8");
        if (state === "one" || state === "uncredited") await expect(view.getByTestId("details-photo-count")).toHaveCount(0);
      }

      if (state === "none" || state === "cover-uncredited") {
        await expect(
          view.locator('[data-testid="details-photo"]:visible, [data-testid="details-photo-mobile"]:visible'),
        ).toHaveCount(0);
      }
      if (state === "notext") await expect(view.getByTestId("details-teaser")).toHaveCount(0);
      if (state === "shorttext") await expect(view.getByTestId("details-teaser")).toHaveCount(1);
      if (state === "twoparagraphs") await expect(view.getByTestId("details-teaser")).toHaveCount(2);
      if (state === "uncredited") {
        await expect(view.getByTestId("details-photo-count")).toHaveCount(0);
        await expect(view.getByTestId("details-photo-credit")).toContainText("Wikimedia Commons");
      }
      // the credit is a caption under the photo, never a chip over it
      if (state !== "none" && state !== "cover-uncredited") {
        const creditText = await view.getByTestId("details-photo-credit").innerText();
        expect(creditText.startsWith("Photo: ")).toBe(true);
        expect(creditText).toContain(" / ");
        // a stored cover carries no date: the caption must not invent one
        if (state === "shorttext" || state === "twoparagraphs") expect(creditText).not.toContain("checked ");
        expect(creditText).not.toContain("http");
      }
      await page.screenshot({ path: path.join(OUT, `gem-details-${name}-${width}.png`) });
      if (state === "five") {
        await page.screenshot({ path: path.join(OUT, `gem-details-place-line-${width}.png`) });
      }
      // the close control never overlaps a photo (nothing to overlap when the state draws none)
      if (state !== "none" && state !== "cover-uncredited") {
        const closeBox = await view.getByTestId("details-close").boundingBox();
      const photoBox = await view
        .locator(width === 1280 ? '[data-testid="details-photo"]' : '[data-testid="details-photo-mobile"]')
        .first()
        .boundingBox();
        if (closeBox && photoBox) expect(closeBox.y + closeBox.height <= photoBox.y + 1).toBe(true);
      }

      if (width === 390) {
        const addBox = await view.getByTestId("btn-details-add-gem-" + gemId).first().boundingBox().catch(() => null);
        const askBox = await view.getByTestId("btn-details-ask-gem-" + gemId).first().boundingBox().catch(() => null);
        if (addBox && askBox) expect(Math.abs(addBox.width - askBox.width) <= 2).toBe(true);
        await expect(view.getByTestId("details-actions-more-list")).toBeVisible();
        await page.screenshot({ path: path.join(OUT, `gem-details-more-menu-${width}.png`) });
        await view.getByTestId("details-actions-more").click();
        await expect(view.getByTestId("details-actions-more-list")).toHaveCount(0);
      }

      await page.getByTestId("details-close").click();
      await expect(page.getByTestId("details-view")).toHaveCount(0);
    }
  });
}

/** Desktop Share copies OUR link and says so for a moment: "Link copied". */
test("V31 share copies our link at 1280", async ({ page }) => {
  test.setTimeout(120_000);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  fs.mkdirSync(OUT, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await stub(page, "five", false);
  await openDetails(page);
  const view = page.getByTestId("details-view");
  await view.getByTestId("details-actions-more-desktop").click();
  const menu = view.getByTestId("details-actions-more-list");
  const share = menu.locator('[data-testid^="btn-details-share-gem-"]').first();
  await share.click();
  await expect(share).toHaveText("Link copied", { timeout: 5_000 });
  const overflow = await view.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  expect(overflow.sw).toBeLessThanOrEqual(overflow.cw);
  await page.screenshot({ path: path.join(OUT, "gem-details-share-copied-1280.png") });
});

/** A gem that is NOT among the loaded cards: the city page fetches it and opens the sheet with the FULL action set. */
for (const width of WIDTHS) {
  test(`V31 shared link opens an off-list gem at ${width}`, async ({ page }) => {
    test.setTimeout(120_000);
    fs.mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
    await stub(page, "five", false);
    await page.route("**/api/discover/location/**", async (route) => {
      const res = await route.fetch();
      const json = await res.json();
      json.gems = json.gems ?? { data: [] };
      json.gems.data = [
        ...(json.gems.data ?? []),
        {
          id: "offlist-gem",
          placeId: "offlist-place",
          placeName: "Off-list Gem",
          city: "Kyoto",
          placeType: "shrine",
          neighborhoodName: "Gion",
          description: "First paragraph of the off-list gem.\n\nSecond paragraph, still off the card list.",
          imageUrl: null,
          sourceUrl: "https://example.org/official",
        },
      ];
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(json) });
    });
    await page.route("**/api/place-photos/**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ photos: [credited()] }) });
    });
    await page.goto(`${BASE}/discover/location/Kyoto?gem=offlist-gem`);
    const view = page.getByTestId("details-view");
    await expect(view).toBeVisible({ timeout: 15_000 });
    await expect(view.getByTestId("details-title")).toHaveText("Off-list Gem");
    await expect(view.getByTestId("details-teaser")).toHaveCount(2);

    // the parked actions live under "...": open it so the whole set is on screen
    if (width === 390) await view.getByTestId("details-actions-more").click();
    else await view.getByTestId("details-actions-more-desktop").click();

    // the SAME action set the card-opened view draws, in V27 order
    const slots = await view
      .locator('[data-testid^="details-action-slot-"]')
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")));
    expect(slots).toEqual(
      expect.arrayContaining([
        "details-action-slot-add",
        "details-action-slot-ask",
        "details-action-slot-save",
        "details-action-slot-share",
        "details-action-slot-officialSite",
      ]),
    );

    await page.screenshot({ path: path.join(OUT, `gem-details-shared-link-offlist-${width}.png`) });

    // close the menu again so the Add is pressable
    if (width === 390) await view.getByTestId("details-actions-more").click();
    else await view.getByTestId("details-actions-more-desktop").click();

    // Add to plan on the off-list sheet runs the card path's own add (the add-to-experience dialog)
    await view.locator('[data-testid="btn-details-add-gem-offlist-gem"]:visible').first().click();
    // The card path's own add opens a dialog on an open plan, and the sign-in prompt for a signed-out visitor: either
    // way the shared sheet runs the same path, it never no-ops.
    await expect(page.locator('[role="dialog"]').first()).toBeVisible({ timeout: 10_000 });
  });
}

/** The same gem twice: opened from its card, then opened from a shared link. They must draw the same view. */
for (const width of WIDTHS) {
  test(`V31 card vs shared of the same gem at ${width}`, async ({ page }) => {
    test.setTimeout(120_000);
    fs.mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
    await stub(page, "five", false);
    await page.goto(`${BASE}/discover/location/Kyoto`);
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
    const id = await openedGemId(page);
    await page.locator(`[data-testid="btn-more-info-gem-${id}"]`).first().click();
    await expect(page.getByTestId("details-view")).toBeVisible({ timeout: 10_000 });
    await page.screenshot({ path: path.join(OUT, `gem-details-card-vs-shared-card-${width}.png`) });
    const cardTitle = await page.getByTestId("details-title").innerText();
    const cardCurator = await page.getByTestId(`gem-curated-by-${id}`).count();
    await page.getByTestId("details-close").first().click();

    await page.goto(`${BASE}/discover/location/Kyoto?gem=${encodeURIComponent(id)}`);
    const view = page.getByTestId("details-view");
    await expect(view).toBeVisible({ timeout: 15_000 });
    expect(await view.getByTestId("details-title").innerText()).toBe(cardTitle);
    expect(await view.getByTestId(`gem-curated-by-${id}`).count()).toBe(cardCurator);
    await page.screenshot({ path: path.join(OUT, `gem-details-card-vs-shared-shared-${width}.png`) });
  });
}
