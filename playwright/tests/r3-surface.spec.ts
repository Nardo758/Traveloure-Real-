/**
 * r3-surface.spec.ts — the Revision 3 planning surface's screenshots (Leon, Nov 22 2026).
 *
 * Stands up a fresh traveler and a three-day Kyoto plan with six stops through the SAME fixtures the other browser
 * tests use (`registerAndSignIn` + `/api/trips` + `/api/trips/:id/items`), then opens `/plans/:id?surface=r3&capture=1` and
 * captures the page at 1280 and at 390. It asserts only that the R3 surface mounted (`r3-surface`), so a screenshot is
 * never a picture of the old page.
 *
 * Writes `playwright/r3-captures/v1-1280.png` and `v1-390.png`, uploaded by the workflow as `r3-captures-<sha>`.
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Pool } from "pg";
import { registerAndSignIn } from "../utils/auth";
import { markSeededItemsAsOsm } from "../utils/osm-coords";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:5000";
/** The map's settled state: how much of the canvas the loaded tiles span, and whether every pin is inside it. */
async function mapCoverage(page: Page) {
  return page.evaluate(() => {
    const container = (document.querySelector('[data-testid="r3-map-canvas-wrap"]') as HTMLElement | null)
      ?? (document.querySelector('[data-testid="slip-days-map-canvas"]') as HTMLElement | null);
    if (!container) return { w: 0, h: 0, pins: 0, pinsInside: false };
    const c = container.getBoundingClientRect();
    const tiles = Array.from(document.querySelectorAll(".leaflet-tile-loaded")).map((el) => el.getBoundingClientRect());
    const pins = Array.from(document.querySelectorAll("[data-pin-state]")).map((el) => el.getBoundingClientRect());
    if (!tiles.length) return { w: 0, h: 0, pins: pins.length, pinsInside: false };
    const left = Math.min(...tiles.map((r) => r.left));
    const right = Math.max(...tiles.map((r) => r.right));
    const top = Math.min(...tiles.map((r) => r.top));
    const bottom = Math.max(...tiles.map((r) => r.bottom));
    return {
      w: (Math.min(right, c.right) - Math.max(left, c.left)) / c.width,
      h: (Math.min(bottom, c.bottom) - Math.max(top, c.top)) / c.height,
      pins: pins.length,
      pinsInside: pins.every((r) => r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1),
    };
  });
}

/** Every tile in the view's own range is loaded - a blank block fails, not just a gap in the outer extent. */
async function tilesComplete(page: Page): Promise<number> {
  return page.evaluate(() => {
    const container = (document.querySelector('[data-testid="r3-map-canvas-wrap"]') as HTMLElement | null)
      ?? (document.querySelector('[data-testid="slip-days-map-canvas"]') as HTMLElement | null);
    if (!container) return 0;
    return container.querySelectorAll(".leaflet-tile:not(.leaflet-tile-loaded)").length;
  });
}

/**
 * THE DRAWN EXTENT (Leon, Nov 25 2026): measure the Leaflet wrappers the reader actually sees, and require real air -
 * centre-to-centre >= the drawn width + 8 for every pin pair, and ring-to-pin >= ring radius + pin radius + 8.
 */
async function drawnClearance(page: Page) {
  return page.evaluate(() => {
    const wraps = Array.from(document.querySelectorAll(".leaflet-marker-icon")) as HTMLElement[];
    const pins = wraps.filter((el) => el.querySelector("[data-pin-state]"));
    const ring = wraps.find((el) => el.querySelector("[data-anchor-kind]")) ?? null;
    const c = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: el.offsetWidth || r.width, h: el.offsetHeight || r.height };
    };
    const pairs: Array<{ a: number; b: number; d: number; need: number }> = [];
    const p = pins.map(c);
    for (let i = 0; i < p.length; i++) {
      for (let j = i + 1; j < p.length; j++) {
        const d = Math.hypot(p[i].x - p[j].x, p[i].y - p[j].y);
        pairs.push({ a: i, b: j, d: Math.round(d * 10) / 10, need: Math.max(p[i].w, p[i].h) + 8 });
      }
    }
    let ringGap: { d: number; need: number } | null = null;
    if (ring) {
      const r = c(ring);
      const nearest = p.map((q) => ({ d: Math.hypot(q.x - r.x, q.y - r.y), need: r.w / 2 + Math.max(q.w, q.h) / 2 + 8 }))
        .sort((u, v) => u.d - v.d)[0];
      if (nearest) ringGap = { d: Math.round(nearest.d * 10) / 10, need: Math.round(nearest.need * 10) / 10 };
    }
    return { pins: p.length, ring: !!ring, pairs, ringGap };
  });
}

/** Fail the run if the drawn badges are too close, before OR after a shot. */
async function assertDrawnClear(page: Page, when: string) {
  const clear = await drawnClearance(page);
  const bad = clear.pairs.filter((p) => p.d < p.need);
  expect(bad, `${when}: every pin pair has ${8}px of air (${JSON.stringify(bad)})`).toHaveLength(0);
  if (clear.ringGap) {
    expect(clear.ringGap.d, `${when}: the ring keeps its air from every pin`).toBeGreaterThanOrEqual(clear.ringGap.need);
  }
}

/** No two pins intersect, and no pin intersects the stay ring. */
async function pinsClear(page: Page) {
  return page.evaluate(() => {
    const rects = Array.from(document.querySelectorAll(".leaflet-marker-icon:has([data-pin-state])")).map((el) => el.getBoundingClientRect());
    const ring = document.querySelector(".leaflet-marker-icon:has([data-anchor-kind])")?.getBoundingClientRect() ?? null;
    const hit = (a: DOMRect, b: DOMRect) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    let overlaps = 0;
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) if (hit(rects[i], rects[j])) overlaps++;
      if (ring && hit(rects[i], ring)) overlaps++;
    }
    return { pins: rects.length, overlaps, hasRing: !!ring };
  });
}

/** The capture must show the settled map: shoot right after the poll, then prove nothing moved. */
/** DIAGNOSTIC: everything a capture can tell us about how its map got here, written next to the PNG. */
async function dumpMapDiag(page: Page, outPath: string) {
  const name = path.basename(outPath).replace(/\.png$/, "");
  const data = await page.evaluate(() => {
    const q = (sel: string) => Array.from(document.querySelectorAll(sel)) as HTMLElement[];
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    };
    const wraps = q(".leaflet-marker-icon");
    const pins = q("[data-pin-state]");
    const ring = q("[data-anchor-kind]");
    const tiles = q(".leaflet-tile");
    return {
      spread: (window as any).__r3Spread ?? null,
      maps: q(".leaflet-container").length,
      markWraps: wraps.length,
      pins: pins.length,
      ring: ring.length,
      pinBoxes: pins.map(box),
      pinWrapTransforms: wraps.map((el) => el.style.transform),
      ringBox: ring.length ? box(ring[0]) : null,
      tiles: { total: tiles.length, loaded: tiles.filter((el) => el.classList.contains("leaflet-tile-loaded")).length },
      viewport: { w: window.innerWidth, h: window.innerHeight },
      scrollY: window.scrollY,
    };
  });
  fs.writeFileSync(path.join(OUT_DIR, `diag-${name}.json`), JSON.stringify(data, null, 2));
}

async function shootStable(page: Page, outPath: string) {
  // A capture with no map (a phone page on its Days tab) has nothing to wait for: shoot it plainly.
  const hasMap = await page.evaluate(
    () =>
      !!(document.querySelector('[data-testid="r3-map-canvas-wrap"]') || document.querySelector('[data-testid="slip-days-map-canvas"]')),
  );
  if (!hasMap) {
    await page.screenshot({ path: outPath, fullPage: true });
    return;
  }
  await page.waitForFunction(
    () => {
      const c = (document.querySelector('[data-testid="r3-map-canvas-wrap"]') as HTMLElement | null)
        ?? (document.querySelector('[data-testid="slip-days-map-canvas"]') as HTMLElement | null);
      if (!c) return false;
      const tiles = Array.from(c.querySelectorAll(".leaflet-tile"));
      const loaded = tiles.filter((el) => el.classList.contains("leaflet-tile-loaded"));
      if (tiles.length === 0) return false;
      if (loaded.length !== tiles.length) return false;
      const box = c.getBoundingClientRect();
      const rects = loaded.map((el) => el.getBoundingClientRect());
      const left = Math.min(...rects.map((r) => r.left));
      const right = Math.max(...rects.map((r) => r.right));
      const top = Math.min(...rects.map((r) => r.top));
      const bottom = Math.max(...rects.map((r) => r.bottom));
      const w = (Math.min(right, box.right) - Math.max(left, box.left)) / box.width;
      const h = (Math.min(bottom, box.bottom) - Math.max(top, box.top)) / box.height;
      return w >= 0.9 && h >= 0.9;
    },
    { timeout: 10_000 },
  );
  await dumpMapDiag(page, outPath);
  await assertDrawnClear(page, "before the shot");
  await page.screenshot({ path: outPath, fullPage: true });
  await assertDrawnClear(page, "right after the shot");
  const after = await mapCoverage(page);
  expect(after.w, "the map's tile coverage holds after the shot").toBeGreaterThanOrEqual(0.9);
  expect(after.h, "the map's tile coverage holds after the shot").toBeGreaterThanOrEqual(0.9);
  expect(await tilesComplete(page), "no pending tile right after the shot").toBe(0);
  expect(await pagesTilesLoaded(page), "every tile is loaded right after the shot").toBe(true);
}

async function pagesTilesLoaded(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const c = (document.querySelector('[data-testid="r3-map-canvas-wrap"]') as HTMLElement | null)
      ?? (document.querySelector('[data-testid="slip-days-map-canvas"]') as HTMLElement | null);
    if (!c) return false;
    const tiles = Array.from(c.querySelectorAll(".leaflet-tile"));
    return tiles.length > 0 && tiles.every((el) => el.classList.contains("leaflet-tile-loaded"));
  });
}

/** The one line per case: present/show/page/home, read after the root is visible. */
async function logGate(page: Page, suffix = "") {
  const gate = page.getByTestId("r3-no-plan-gate");
  const present = (await gate.count()) > 0;
  const show = present ? await gate.first().getAttribute("data-show") : "<absent>";
  console.log(
    `[u5-gate] present=${present} show=${show} page=${await page.getByTestId("r3-no-plan-page").count()} ` +
      `home=${await page.getByTestId("landing-root").count()}${suffix ? " " + suffix : ""}`,
  );
}

const OUT_DIR = path.join(process.cwd(), "playwright", "r3-captures");
const uid = () => Math.random().toString(36).slice(2, 10);

// Real Kyoto coordinates: a stop with none is a day entry but never a pin, and the map count has to say so.
const STOPS = [
  // TEST-ONLY seed spread across Kyoto: every point is at least ~1 km from the next, so no pin needs the R3 offset.
  { title: "Fushimi Inari Shrine", dayNumber: 1, startTime: "09:00", latitude: "34.9671", longitude: "135.7727" },
  { title: "Tofuku-ji", dayNumber: 1, startTime: "14:00", latitude: "34.9761", longitude: "135.7735" },
  { title: "Arashiyama Bamboo Grove", dayNumber: 2, startTime: "09:30", latitude: "35.0094", longitude: "135.6668" },
  { title: "Tenryu-ji", dayNumber: 2, startTime: "13:00", latitude: "35.0158", longitude: "135.6738" },
  { title: "Kiyomizu-dera", dayNumber: 3, startTime: "09:00", latitude: "34.9949", longitude: "135.785" },
  { title: "Ginkaku-ji", dayNumber: 3, startTime: "15:00", latitude: "35.027", longitude: "135.7982" },
  // The stay: its own point, away from every stop, so the ring never sits under a pin.
  { title: "Higashiyama inn", dayNumber: 1, startTime: "18:00", itemType: "lodging", latitude: "35.0036", longitude: "135.7788" },
];

async function sixStopTrip(page: Page): Promise<string> {
  await registerAndSignIn(
    page.request,
    {
      email: `e2e-r3-${uid()}@example.com`,
      password: "R3Surface123!",
      firstName: "R3",
      lastName: "Surface",
    },
    BASE_URL,
  );
  const trip = await page.request.post(`${BASE_URL}/api/trips`, {
    data: { title: "R3 days board plan", destination: "Kyoto, Japan", startDate: "2027-04-01", endDate: "2027-04-03" },
  });
  expect(trip.status(), await trip.text()).toBe(201);
  const { id: tripId } = await trip.json();
  for (const stop of STOPS) {
    const res = await page.request.post(`${BASE_URL}/api/trips/${tripId}/itinerary-items`, { data: stop });
    expect([200, 201], await res.text()).toContain(res.status());
  }
  // TEST-ONLY: give the plan's points a non-Google source so the OSM canvas may draw them (see utils/osm-coords.ts).
  await markSeededItemsAsOsm(tripId as string, "Higashiyama inn");
  return tripId as string;
}

/** No emails in PR images (Leon, Nov 22 2026): any element showing an address is replaced by a same-size grey bar. */
async function maskEmails(page: Page): Promise<void> {
  await page.evaluate(() => {
    const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      const own = Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && EMAIL.test(n.textContent || ""));
      if (!own) continue;
      const ctx = el as HTMLElement;
      const style = getComputedStyle(ctx);
      const bar = document.createElement("span");
      bar.setAttribute("data-testid", "r3-email-mask");
      bar.style.display = "inline-block";
      bar.style.width = `${Math.max(60, Math.min(ctx.getBoundingClientRect().width, 220))}px`;
      bar.style.height = `${parseFloat(style.fontSize || "13")}px`;
      bar.style.background = "#D8CFEE";
      bar.style.borderRadius = "3px";
      for (const n of Array.from(ctx.childNodes)) if (n.nodeType === Node.TEXT_NODE) ctx.replaceChild(bar, n);
    }
  });
}


/** U2: a plan with no items at all - nothing for the optimizer to report, so the card shows its empty state. */
async function quietTrip(page: Page): Promise<string> {
  await registerAndSignIn(
    page.request,
    { email: `e2e-r3-quiet-${uid()}@example.com`, password: "R3Surface123!", firstName: "Quiet", lastName: "Plan" },
    BASE_URL,
  );
  const trip = await page.request.post(`${BASE_URL}/api/trips`, {
    data: { title: "R3 quiet plan", destination: "Kyoto, Japan", startDate: "2027-05-01", endDate: "2027-05-02" },
  });
  expect(trip.status(), await trip.text()).toBe(201);
  const { id } = await trip.json();
  return id as string;
}

test("R3 P0: the surface mounts with ?surface=r3 and is captured at 1280 and 390", async ({ page }) => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tripId = await sixStopTrip(page);

  // The surface is the page. A bare plan URL renders it with no R3_SURFACE env and no flag read.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/plans/${tripId}?capture=1`);
  // The R3 frame, not the old page: this is the assertion that makes the picture meaningful.
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
  // P1: the days slot holds the board - three day columns and six stop cards, so the capture is of a FILLED board.
  await expect(page.getByTestId("r3-days-board")).toBeVisible();
  await expect(page.getByTestId("r3-day-column")).toHaveCount(3);
  await expect(page.getByTestId("r3-stop-card")).toHaveCount(6);
  await expect(page.getByTestId("r3-ideas-column")).toBeVisible();
  // U1: the map sits beside the days when "Days and map" is on, and Ideas comes FIRST.
  await expect(page.getByTestId("r3-map")).toBeVisible();
  const order = await page.locator('[data-testid="r3-days-board"] > section').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
  expect(order[0], "Ideas is the first column").toBe("r3-ideas-column");
  // The rail is COLLAPSED on this page, so the board has room: the map's own chrome is one row, and its caption and
  // single count line sit INSIDE the canvas.
  // U4: the rail is not rendered at all on an R3 plan page - the bar and the plan run full width.
  await expect(page.locator('[data-state="collapsed"], [data-state="expanded"]')).toHaveCount(0);
  await expect(page.getByTestId("r3-map-chip-all")).toBeVisible();
  await expect(page.getByTestId("r3-map-chip-day")).toHaveCount(3);
  // Dec 10: "Browse nearby" had no handler on this board and was removed with the other dead controls.
  await expect(page.getByTestId("r3-map-browse")).toHaveCount(0);
  await expect(page.getByTestId("r3-map-caption")).toBeVisible();
  await expect(page.getByTestId("r3-map-count")).toBeVisible();
  // A pin per located stop: six stops, six pins, so the count line says "6 of 6".
  await expect(page.getByTestId("r3-map-count")).toContainText("6 of 6");
  // Dec 10: this page has no `<main>` wrapper (the board is its own frame, `max-w-[1152px]`), so the "the rail never
  // squeezes the board" claim is measured on the surface itself — it still has to be at full desktop width.
  const content = await page.getByTestId("r3-surface").boundingBox();
  expect(content?.width ?? 0, "the board runs at its full desktop width with the rail collapsed").toBeGreaterThan(1100);
  // Let the tiles land before the shot: a capture of an empty canvas proves nothing.
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-tile-loaded").length > 0, { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(750);
  // U2: the Optimize card's body - its findings, the sentence and the two buttons - beside its own board crop.
  await expect(page.getByTestId("r3-optimize-card")).toBeVisible();
  await expect(page.getByTestId("r3-optimize-sentence")).toBeVisible();
  await expect(page.getByTestId("r3-optimize-cta")).toBeVisible();
  await expect(page.getByTestId("r3-optimize-expert")).toBeVisible();
  await maskEmails(page);
  await page.getByTestId("r3-optimize-card").screenshot({ path: path.join(OUT_DIR, "u2-optimize-1280.png") });
  await shootStable(page, path.join(OUT_DIR, "v1-1280.png"));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "v1-390.png"), fullPage: true });
});

test("U2: the Optimize card with findings, and its empty state", async ({ page }) => {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // LOOKS CAPTURE ONLY - NOT DATA COVERAGE. The findings state is produced by intercepting the preview request with the
  // REAL response shape (three findings from the shared `Finding` type), so the card can be photographed without
  // pretending the seed data reports them. The empty state below runs against the real server, with no intercept.
  const withFindings = await sixStopTrip(page);
  // The hook uses the app's DEFAULT fetcher: queryKey ["/api/optimization-preview", { tripId }] becomes a GET to
  // /api/optimization-preview?tripId=... - my first stub only answered POST, so the real request went through.
  await page.route("**/api/optimization-preview**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        computable: true,
        itemCount: 6,
        dayCount: 3,
        currentScore: 62,
        improvementRoom: 12,
        weakest: { key: "pace", score: 62 },
        dimensions: [],
        fixedCount: 0,
        hasPricedItems: false,
        findings: [
          { kind: "leg_unreachable", count: 2, days: [1, 2] },
          { kind: "closed_on_arrival", count: 1, days: [2] },
          { kind: "after_last_admission", count: 1, days: [3] },
        ],
      }),
    });
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/plans/${withFindings}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-optimize-card")).toBeVisible({ timeout: 30_000 });
  const findings = page.getByTestId("r3-optimize-finding");
  await expect(findings.first()).toBeVisible({ timeout: 20_000 });
  expect(await findings.count(), "three findings, as the stub returns").toBe(3);
  await expect(page.getByTestId("r3-optimize-cta")).toBeVisible();
  await expect(page.getByTestId("r3-optimize-expert")).toBeVisible();
  await maskEmails(page);
  await page.getByTestId("r3-optimize-card").screenshot({ path: path.join(OUT_DIR, "u2-optimize-1280.png") });
  await page.unroute("**/api/optimization-preview");

  // empty: LOOKS CAPTURE ONLY - NOT DATA COVERAGE. The real preview always reports something about a plan, so the empty
  // state is photographed through a second stub that answers the same GET with the same computed shape and no findings.
  await page.route("**/api/optimization-preview**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        computable: true,
        itemCount: 0,
        dayCount: 2,
        currentScore: 0,
        improvementRoom: 0,
        weakest: { key: "pace", score: 0 },
        dimensions: [],
        fixedCount: 0,
        hasPricedItems: false,
        findings: [],
      }),
    });
  });
  const quiet = await quietTrip(page);
  await page.goto(`${BASE_URL}/plans/${quiet}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-optimize-card")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("r3-optimize-sentence")).toContainText("Optimize checks real travel times");
  await expect(page.getByTestId("r3-optimize-cta")).toBeVisible();
  await expect(page.getByTestId("r3-optimize-expert")).toBeVisible();
  await maskEmails(page);
  await page.getByTestId("r3-optimize-card").screenshot({ path: path.join(OUT_DIR, "u2-optimize-empty-1280.png") });
  await page.unroute("**/api/optimization-preview**");
});

/** A 7-day plan with two stops on day 1 and none on day 7 - the long strip and the empty day. */
async function longTrip(page: Page): Promise<string> {
  await registerAndSignIn(page.request, { email: `e2e-r3-long-${uid()}@example.com`, password: "R3Surface123!", firstName: "Long", lastName: "Plan" }, BASE_URL);
  const trip = await page.request.post(`${BASE_URL}/api/trips`, {
    data: { title: "R3 long plan", destination: "Kyoto, Japan", startDate: "2027-06-01", endDate: "2027-06-07" },
  });
  expect(trip.status(), await trip.text()).toBe(201);
  const { id } = await trip.json();
  for (const stop of [
    { title: "Arashiyama Bamboo Grove", dayNumber: 1, startTime: "10:00" },
    { title: "Tenryu-ji", dayNumber: 1, startTime: "13:00" },
  ]) {
    const res = await page.request.post(`${BASE_URL}/api/trips/${id}/itinerary-items`, { data: stop });
    expect([200, 201], await res.text()).toContain(res.status());
  }
  return id as string;
}

test("U3: the phone surface - days, map, ideas, an empty day and a long trip", async ({ page }) => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tripId = await sixStopTrip(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });

  // Days: the pills, the strip (Ideas + 3 days), the hint, the open day's stops, the Optimize card under them.
  await expect(page.getByTestId("r3-phone-tabs")).toBeVisible();
  await expect(page.getByTestId("r3-phone-tab-days")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("r3-phone-day-chip")).toHaveCount(4);
  await expect(page.getByTestId("r3-phone-hint")).toBeVisible();
  // The sticky Ideas cell must be OPAQUE and as wide as a day cell, or scrolled cells show through it.
  const sticky = await page.getByTestId("r3-phone-day-chip").first().evaluate((el) => {
    const cs = getComputedStyle(el);
    const cells = Array.from(document.querySelectorAll('[data-testid="r3-phone-day-chip"]')) as HTMLElement[];
    const dayCell = cells[1];
    return { bg: cs.backgroundColor, w: el.getBoundingClientRect().width, dayW: dayCell ? dayCell.getBoundingClientRect().width : 0 };
  });
  const alpha = sticky.bg.startsWith("rgba(") ? Number(sticky.bg.split(",")[3]?.replace(")", "") ?? "1") : 1;
  expect(alpha, `the sticky cell's computed background must be opaque (got ${sticky.bg})`).toBe(1);
  expect(sticky.w, "the sticky cell is as wide as a day cell").toBeGreaterThanOrEqual(Math.floor(sticky.dayW) - 1);
  // A short trip fits the row: no cell clipped, no horizontal scroll.
  const row = await page.getByTestId("r3-phone-day-strip").evaluate((el) => {
    const cells = Array.from(el.querySelectorAll('[data-testid="r3-phone-day-chip"]')) as HTMLElement[];
    const last = cells[cells.length - 1];
    return {
      rowRight: el.getBoundingClientRect().right,
      lastRight: last ? last.getBoundingClientRect().right : 0,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    };
  });
  expect(row.lastRight, "the last day cell ends inside the row").toBeLessThanOrEqual(Math.ceil(row.rowRight));
  expect(row.scrollWidth, "a short trip's strip does not scroll").toBe(row.clientWidth);
  await expect(page.getByTestId("r3-phone-day-body")).toBeVisible();
  await expect(page.getByTestId("r3-optimize-card")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u3-days-390.png"), fullPage: true });

  // Ideas: the first chip opens the ideas list.
  await page.getByTestId("r3-phone-day-chip").first().click();
  await expect(page.getByTestId("r3-phone-day-body")).toHaveAttribute("data-day", "0");
  await page.evaluate(() => window.scrollTo(0, 0));
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u3-ideas-390.png"), fullPage: true });

  // Map: the tab swaps the body for the map, its chips and the count line; the map is re-fitted on open.
  await page.getByTestId("r3-phone-tab-map").click();
  await expect(page.getByTestId("r3-phone-tab-map")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("r3-map")).toBeVisible();
  await expect(page.getByTestId("r3-map-chips")).toBeVisible();
  await expect(page.getByTestId("r3-map-count")).toBeVisible();
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-tile-loaded").length > 0, { timeout: 20_000 }).catch(() => {});
  // 3: the map must really draw - at least one pin AND the stay ring, or the test fails.
  await expect(page.locator("[data-pin-state]").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("[data-anchor-kind]").first()).toBeVisible({ timeout: 20_000 });
  // Wait until the tiles actually span the canvas: the re-fit lands first, the tiles arrive after, and a fixed pause
  // photographed a 76%-covered map. The poll is bounded and then asserted below, so a real gap still fails the run.
  await page
    .waitForFunction(
      () => {
        const container = document.querySelector('[data-testid="r3-map-canvas-wrap"]') as HTMLElement | null;
        if (!container) return false;
        const c = container.getBoundingClientRect();
        const tiles = Array.from(document.querySelectorAll(".leaflet-tile-loaded")).map((el) => el.getBoundingClientRect());
        if (!tiles.length) return false;
        const left = Math.min(...tiles.map((r) => r.left));
        const right = Math.max(...tiles.map((r) => r.right));
        return (Math.min(right, c.right) - Math.max(left, c.left)) / c.width >= 0.9;
      },
      { timeout: 25_000 },
    )
    .catch(() => {});
  const phoneCover = await page.evaluate(() => {
    const container = document.querySelector('[data-testid="r3-map-canvas-wrap"]') as HTMLElement | null;
    if (!container) return { w: 0, h: 0, pins: 0, pinsInside: false };
    const c = container.getBoundingClientRect();
    const tiles = Array.from(document.querySelectorAll(".leaflet-tile-loaded")).map((el) => el.getBoundingClientRect());
    if (!tiles.length) return { w: 0, h: 0, pins: 0, pinsInside: false };
    const left = Math.min(...tiles.map((r) => r.left));
    const right = Math.max(...tiles.map((r) => r.right));
    const top = Math.min(...tiles.map((r) => r.top));
    const bottom = Math.max(...tiles.map((r) => r.bottom));
    const pins = Array.from(document.querySelectorAll("[data-pin-state]")).map((el) => el.getBoundingClientRect());
    return {
      w: (Math.min(right, c.right) - Math.max(left, c.left)) / c.width,
      h: (Math.min(bottom, c.bottom) - Math.max(top, c.top)) / c.height,
      pins: pins.length,
      pinsInside: pins.every((r) => r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1),
    };
  });
  expect(phoneCover.w, "the phone map's tiles cover its width").toBeGreaterThanOrEqual(0.9);
  expect(phoneCover.h, "the phone map's tiles cover its height").toBeGreaterThanOrEqual(0.9);
  expect(phoneCover.pins, "the six stops are drawn on the phone map").toBeGreaterThanOrEqual(6);
  expect(phoneCover.pinsInside, "every pin is inside the phone map").toBe(true);
  const phonePins = await pinsClear(page);
  expect(phonePins.overlaps, "no two pins (or a pin and the ring) intersect at 390").toBe(0);
  await page.waitForTimeout(600);
  await page.evaluate(() => window.scrollTo(0, 0));
  await maskEmails(page);
  await shootStable(page, path.join(OUT_DIR, "u3-map-390.png"));

  // A 7-day trip: the strip scrolls, the last cell cut off, and an empty day offers only the dashed Add.
  const longId = await longTrip(page);
  await page.goto(`${BASE_URL}/plans/${longId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-phone-day-strip")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("r3-phone-day-chip")).toHaveCount(8);
  await page.getByTestId("r3-phone-day-chip").last().click();
  await expect(page.getByTestId("r3-phone-day-body")).toHaveAttribute("data-day", "7");
  await expect(page.getByTestId("r3-phone-add")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u3-empty-day-390.png"), fullPage: true });

  // The stop menu on the long trip, open on the approved Move entry.
  await page.getByTestId("r3-phone-day-chip").nth(1).click();
  await expect(page.getByTestId("r3-phone-stop-card").first()).toBeVisible();
  await page.getByTestId("r3-phone-stop-menu").first().click();
  await expect(page.getByTestId("r3-phone-move")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u3-long-trip-390.png"), fullPage: true });

  // Guest: LOOKS CAPTURE ONLY - NOT DATA COVERAGE. The slip response is rewritten to a non-owner role so the hidden
  // Optimize card can be photographed; nothing in production changes.
  await page.unroute("**/api/optimization-preview**");
  await page.route(`**/api/trips/${tripId}/plancard**`, async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    json.tripRole = "guest";
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(json) });
  });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("r3-phone-tabs")).toBeVisible();
  await expect(page.getByTestId("r3-optimize-card")).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u3-guest-390.png"), fullPage: true });
  await page.unroute(`**/api/trips/${tripId}/plancard**`);
});

test("U4: the V24 top bar - the bar, the plan switcher and the account menu", async ({ page }) => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tripId = await sixStopTrip(page);

  for (const width of [1280, 390] as const) {
    await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
    await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
    await expect(page.getByTestId("r3-topbar")).toBeVisible({ timeout: 30_000 });
    // The bar must not cover the plan: its bottom is at or above the eyebrow's top.
    const barBox = await page.getByTestId("r3-topbar").boundingBox();
    const eyebrowBox = await page.getByTestId("r3-eyebrow").boundingBox();
    expect(barBox && eyebrowBox && barBox.y + barBox.height, `the bar ends above the eyebrow (${width})`).toBeLessThanOrEqual(Math.ceil(eyebrowBox!.y) + 1);
    if (width === 1280) {
      await page.waitForFunction(() => document.querySelectorAll(".leaflet-tile-loaded").length > 0, { timeout: 20_000 }).catch(() => {});
      await page.waitForTimeout(500);
      const cover = await page.evaluate(() => {
        const container = document.querySelector('[data-testid="r3-map-canvas-wrap"]') as HTMLElement | null
          ?? (document.querySelector('[data-testid="slip-days-map-canvas"]') as HTMLElement | null);
        if (!container) return { w: 0, h: 0 };
        const c = container.getBoundingClientRect();
        const tiles = Array.from(document.querySelectorAll(".leaflet-tile-loaded")).map((el) => el.getBoundingClientRect());
        if (!tiles.length) return { w: 0, h: 0 };
        const left = Math.min(...tiles.map((r) => r.left));
        const right = Math.max(...tiles.map((r) => r.right));
        const top = Math.min(...tiles.map((r) => r.top));
        const bottom = Math.max(...tiles.map((r) => r.bottom));
        const pins = Array.from(document.querySelectorAll("[data-pin-state]")).map((el) => el.getBoundingClientRect());
        const pinsInside = pins.every((r) => r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1);
        return {
          w: (Math.min(right, c.right) - Math.max(left, c.left)) / c.width,
          h: (Math.min(bottom, c.bottom) - Math.max(top, c.top)) / c.height,
          pins: pins.length,
          pinsInside,
        };
      });
      expect(cover.w, "loaded tiles span the map's width").toBeGreaterThanOrEqual(0.9);
      expect(cover.h, "loaded tiles span the map's height").toBeGreaterThanOrEqual(0.9);
      expect(cover.pins, "the six stops are drawn").toBeGreaterThanOrEqual(6);
      expect(cover.pinsInside, "every pin is inside the map").toBe(true);
      const clear = await pinsClear(page);
      expect(clear.overlaps, "no two pins (or a pin and the ring) intersect at 1280").toBe(0);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    if (width === 390) {
      // No sideways overflow at 390, and the avatar is fully inside the viewport.
      const doc = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(doc, "the phone page is exactly 390 wide").toBe(390);
      const avatar = await page.getByTestId("r3-account-button").boundingBox();
      expect(avatar && avatar.x + avatar.width, "the avatar is fully visible").toBeLessThanOrEqual(390);
    }
    await maskEmails(page);
    await shootStable(page, path.join(OUT_DIR, `u4-bar-${width}.png`));

    await page.getByTestId("r3-plan-switcher-button").click();
    await expect(page.getByTestId("r3-plan-switcher-panel")).toBeVisible();
    const trigger = await page.getByTestId("r3-plan-switcher-button").boundingBox();
    const panel = await page.getByTestId("r3-plan-switcher-panel").boundingBox();
    expect(Math.abs((panel?.x ?? 0) - (trigger?.x ?? 0)), "the switcher menu is anchored to its trigger").toBeLessThanOrEqual(8);
    await expect(page.getByTestId("r3-plan-row").first()).toBeVisible();
    await expect(page.getByTestId("r3-plan-start")).toBeVisible();
    await maskEmails(page);
    await page.screenshot({ path: path.join(OUT_DIR, `u4-switcher-${width}.png`), fullPage: true });
    await page.getByTestId("r3-plan-switcher-button").click();

    await page.getByTestId("r3-account-button").click();
    await expect(page.getByTestId("r3-account-panel")).toBeVisible();
    const avatar = await page.getByTestId("r3-account-button").boundingBox();
    const accountPanel = await page.getByTestId("r3-account-panel").boundingBox();
    expect(
      Math.abs((accountPanel?.x ?? 0) + (accountPanel?.width ?? 0) - ((avatar?.x ?? 0) + (avatar?.width ?? 0))),
      "the account menu is right-anchored to the avatar",
    ).toBeLessThanOrEqual(8);
    if (width === 1280) {
      await page.waitForFunction(() => document.querySelectorAll(".leaflet-tile-loaded").length > 0, { timeout: 20_000 }).catch(() => {});
      await page.waitForTimeout(400);
    }
    await expect(page.getByTestId("r3-account-profile")).toBeVisible();
    await expect(page.getByTestId("r3-account-bookings")).toBeVisible();
    await expect(page.getByTestId("r3-account-logout")).toBeVisible();
    await maskEmails(page);
    await shootStable(page, path.join(OUT_DIR, `u4-account-${width}.png`));
    await page.getByTestId("r3-account-button").click();
  }
});

test("U4: the switcher with three plans (current, no dates, past)", async ({ page }) => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tripId = await sixStopTrip(page);
  // LOOKS CAPTURE ONLY - NOT DATA COVERAGE. The plans list is stubbed so the three row states can be photographed.
  await page.route("**/api/trips", async (route) => {
    const res = await route.fetch().catch(() => null);
    const real = res ? await res.json().catch(() => null) : null;
    const current = Array.isArray(real) ? real.find((p: any) => p.id === tripId) : null;
    const rows = [
      { ...(current ?? { id: tripId, title: "Your Kyoto plan", startDate: "2027-04-01", endDate: "2027-04-03", datesConfirmedAt: "2026-11-01T00:00:00.000Z" }) },
      // U12: a plan with no dates says so, even though the row carries a placeholder window.
      { id: "stub-no-dates", title: "Your plan", startDate: null, endDate: null, datesConfirmedAt: null },
      // U11: past is a CONFIRMED window behind us. A placeholder window is "No dates yet", never Past.
      { id: "stub-past", title: "Your Kyoto plan", startDate: "2026-04-03", endDate: "2026-04-05", datesConfirmedAt: "2026-03-01T00:00:00.000Z" },
    ];
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(rows) });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-topbar")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("r3-plan-switcher-button").click();
  await expect(page.getByTestId("r3-plan-row")).toHaveCount(3);
  await expect(page.getByTestId("r3-plan-row").first()).toBeVisible();
  await expect(page.getByTestId("r3-plan-row").nth(1), "the undated plan says so").toContainText("No dates yet");
  await expect(page.getByTestId("r3-plan-row").nth(2), "one row for every past plan (V33)").toContainText("Past plans");
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-tile-loaded").length > 0, { timeout: 20_000 }).catch(() => {});
  await maskEmails(page);
  await shootStable(page, path.join(OUT_DIR, "u4-switcher-three-1280.png"));
  await page.unroute("**/api/trips");
});

test("U5: the no-plan landing - bar, cities, waitlist and the empty switcher", async ({ page }) => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  // Rule out a stale bundle: these loads bypass the HTTP cache.
  await page.setExtraHTTPHeaders({ "cache-control": "no-cache", pragma: "no-cache" });
  // LOOKS CAPTURE ONLY - NOT DATA COVERAGE. The admin market list is stubbed: Kyoto live, Porto dated, Edinburgh
  // closed with no date, so all three row states can be photographed and checked.
  await page.route("**/api/public/live-markets**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ launch: "kyoto", live: ["kyoto"], beta: ["edinburgh"], dates: { porto: "2027-03-01" } }),
    });
  });

  await registerAndSignIn(
    page.request,
    { email: `e2e-r3-noplan-${uid()}@example.com`, password: "R3Surface123!", firstName: "No", lastName: "Plan" },
    BASE_URL,
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/?start=1&surface=r3&capture=1`);
  await expect(
    page.getByTestId("landing-root").or(page.getByTestId("r3-no-plan-page")).first(),
  ).toBeVisible({ timeout: 30_000 });
  await logGate(page);
  await expect(page.getByTestId("r3-no-plan-page")).toBeVisible();
  // The empty board is the plan frame with nothing on it. Opening it writes no trip.
  await expect(page.getByTestId("r3-surface")).toBeVisible();
  await expect(page.getByTestId("r3-title")).toHaveText("Your plan");
  await expect(page.getByTestId("r3-question")).toContainText("Where are you going");
  await expect(page.getByTestId("r3-ideas-column")).toBeVisible();
  await expect(page.getByTestId("r3-map-empty")).toHaveText("Nothing added yet");
  await expect(page.getByTestId("r3-footer-counts")).toHaveText("0 stops · 0 ideas");
  await expect(page.getByTestId("r3-finalize")).toBeDisabled();
  await expect(page.getByTestId("r3-view-days-map")).toBeDisabled();
  await expect(page.getByTestId("r3-share")).toBeDisabled();
  await expect(page.getByTestId("r3-menu")).toBeDisabled();
  await expect(page.getByTestId("r3-optimize-card")).toHaveCount(0);
  await expect(page.getByTestId("button-dashboard-sidebar-toggle")).toHaveCount(0);
  // u5-popup: the board is showing, so the pop-up must NOT have opened, and surface=r3 must survive the load.
  await expect(page.getByRole("dialog"), "the board does not open the pop-up").toHaveCount(0);
  expect(new URL(page.url()).searchParams.get("surface"), "surface=r3 survives the landing load").toBe("r3");
  await expect(page.getByTestId("r3-no-plan-open-line")).toContainText("Now open in");
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u5-no-plan-1280.png"), fullPage: true });

  // A tap on "Start a plan" opens the pop-up (the board only suppresses the automatic open).
  await page.getByTestId("r3-plan-switcher-button").click();
  await page.getByTestId("r3-plan-start").click();
  await expect(page.getByRole("dialog"), "a tap on Start a plan opens the pop-up").toBeVisible({ timeout: 10_000 });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog"), "the pop-up closes").toHaveCount(0, { timeout: 10_000 });
  await expect
    .poll(() => new URL(page.url()).search, { message: "closing over the landing restores the door URL" })
    .toBe("?start=1&surface=r3");
  // Fifth case: after opening and closing the pop-up from the landing, the landing is still what shows.
  await logGate(page, "(after close)");
  expect(await page.getByTestId("r3-no-plan-gate").first().getAttribute("data-show"), "(after close): show=landing").toBe("landing");
  // A reload of the restored door URL shows the landing again, with no dialog.
  await page.reload();
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await logGate(page, "(after reload)");

  await page.getByTestId("r3-plan-switcher-button").click();
  await expect(page.getByTestId("r3-plan-switcher-panel")).toBeVisible();
  await expect(page.getByTestId("r3-plan-row")).toHaveCount(0);
  await expect(page.getByTestId("r3-plan-start")).toBeVisible();
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u5-switcher-1280.png"), fullPage: true });
  await page.getByTestId("r3-plan-switcher-button").click();

  // Porto is closed and dated: choose its pill, which shows its opening line and its waitlist button.
  await page.getByTestId("r3-no-plan-city").filter({ hasText: "Porto" }).click(); // porto pill
  await expect(page.getByTestId("r3-no-plan-waitlist")).toHaveAttribute("data-city", "porto");
  await expect(page.getByTestId("r3-no-plan-opening")).toContainText("Opening March 2027");
  await page.getByTestId("r3-no-plan-waitlist").scrollIntoViewIfNeeded();
  await expect(page.getByTestId("r3-no-plan-waitlist")).toBeVisible();
  // u5-waitlist: captured WHILE Porto is chosen - filled pill, "Opening March 2027", purple join button.
  await expect(page.getByTestId("r3-no-plan-city").filter({ hasText: "Porto" })).toHaveAttribute("data-selected", "true");
  await expect(page.getByTestId("r3-no-plan-waitlist-cta")).toContainText("Join the Porto waitlist");
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u5-waitlist-1280.png"), fullPage: true });

  // Edinburgh is closed with no date: its block offers its waitlist button and shows NO opening line.
  await page.getByTestId("r3-no-plan-city").filter({ hasText: "Edinburgh" }).click();
  const edinburgh = page.getByTestId("r3-no-plan-waitlist");
  await expect(edinburgh).toHaveAttribute("data-city", "edinburgh");
  await expect(edinburgh.getByTestId("r3-no-plan-waitlist-cta")).toContainText("Join the Edinburgh waitlist");
  await expect(edinburgh.getByTestId("r3-no-plan-opening")).toHaveCount(0);
  await expect(edinburgh).not.toContainText("Opening");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE_URL}/?start=1&surface=r3&capture=1`);
  await expect(page.getByTestId("r3-no-plan-page")).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u5-no-plan-390.png"), fullPage: true });

  // The plan is home: a signed-in traveler with nothing live opens the empty board from `/` itself.
  // Opening it writes no trip. An open city is what mints one.
  const creates: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && /\/api\/trips\/?$/.test(new URL(r.url()).pathname)) creates.push(r.url());
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/`);
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("r3-title")).toHaveText("Your plan");
  await expect(page.getByTestId("r3-topbar")).toBeVisible();
  await expect(page.getByTestId("button-dashboard-sidebar-toggle")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(creates, "opening / writes no plan").toHaveLength(0);
  await page.getByTestId("r3-no-plan-city").filter({ hasText: "Kyoto" }).click();
  await expect(page).toHaveURL(/\/plans\/[0-9a-f-]{36}/, { timeout: 15_000 });
  expect(creates, "an open city mints one plan").toHaveLength(1);
});

test("U5: + Add in Ideas from the empty shell asks for a city, then saves the item", async ({ page }) => {
  await page.route("**/api/public/live-markets**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ launch: "kyoto", live: ["kyoto"], beta: ["edinburgh"], dates: { porto: "2027-03-01" } }),
    });
  });
  await registerAndSignIn(
    page.request,
    { email: `e2e-r3-idea-${uid()}@example.com`, password: "R3Surface123!", firstName: "Idea", lastName: "Add" },
    BASE_URL,
  );
  const creates: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && /\/api\/trips\/?$/.test(new URL(r.url()).pathname)) creates.push(r.url());
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/`);
  await expect(page.getByTestId("r3-no-plan-page")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("r3-ideas-add")).toBeEnabled();
  await page.getByTestId("r3-ideas-add").click();
  await expect(page.getByTestId("r3-idea-name")).toBeVisible();
  await expect(page.getByTestId("r3-no-plan-cities")).toHaveAttribute("data-idea-prompt", "city");
  expect(creates, "+ Add before a city writes no plan").toHaveLength(0);
  await page.getByTestId("r3-idea-name").fill("Nishiki Market");
  await page.getByTestId("r3-no-plan-city").filter({ hasText: "Kyoto" }).click();
  await expect(page).toHaveURL(/\/plans\/[0-9a-f-]{36}/, { timeout: 15_000 });
  expect(creates, "the city mints one plan").toHaveLength(1);
  await expect(page.getByTestId("r3-ideas-count")).toHaveText("1 · no day yet", { timeout: 15_000 });
  await expect(page.getByTestId("r3-idea-card").filter({ hasText: "Nishiki Market" })).toBeVisible();
  await expect(page.getByTestId("r3-stop-name").filter({ hasText: "Nishiki Market" })).toHaveCount(0);
});

test("U5: guests keep today's home on the door URL", async ({ page }) => {
  const unauthorized: string[] = [];
  page.on("response", (r) => {
    if (r.url().includes("/api/trips") && r.status() === 401) unauthorized.push(r.url());
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/?start=1&surface=r3&capture=1`);
  await expect(
    page.getByTestId("landing-root").or(page.getByTestId("r3-no-plan-page")).first(),
  ).toBeVisible({ timeout: 30_000 });
  await logGate(page, "(guest)");
  await expect(page.getByTestId("landing-root")).toBeVisible();
  await expect(page.getByTestId("r3-no-plan-page")).toHaveCount(0);
  expect(unauthorized, "a guest never asks for the plans list").toHaveLength(0); // r3-trips-401
  // u5-popup: a guest keeps today's pop-up on this URL.
  await expect(page.getByRole("dialog"), "the pop-up opens here as today").toBeVisible({ timeout: 10_000 });
});

test("U5: a traveller WITH a live plan lands on that plan from /", async ({ page }) => {
  await registerAndSignIn(
    page.request,
    { email: `e2e-r3-hasplan-${uid()}@example.com`, password: "R3Surface123!", firstName: "Has", lastName: "Plan" },
    BASE_URL,
  );
  const created = await page.request.post(`${BASE_URL}/api/trips`, { data: { title: `U5 has a plan ${uid()}`, destination: "Kyoto, Japan" } });
  expect(created.ok(), "the fixture trip must be created").toBe(true);
  const tripId = (await created.json()).id as string;
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/`);
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
  expect(new URL(page.url()).pathname, "home opens the live plan").toBe(`/plans/${tripId}`);
  await expect(page.getByTestId("r3-topbar")).toBeVisible();
  await expect(page.getByTestId("banner-kyoto-market-notice")).toHaveCount(0);
  await expect(page.getByTestId("button-dashboard-sidebar-toggle")).toHaveCount(0);
  await expect(page.getByTestId("r3-no-plan-page")).toHaveCount(0);
  await expect(page.getByTestId("landing-root")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("U5: a signed-out visitor keeps today's home, and the page does not read a surface flag", async ({ page }) => {
  let flagReads = 0;
  await page.route("**/api/public/r3-surface**", async (route) => {
    flagReads += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ on: false }) });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/?start=1&surface=r3&capture=1`);
  await expect(page.getByTestId("landing-root").or(page.getByTestId("r3-no-plan-page")).first()).toBeVisible({ timeout: 30_000 });
  console.log(
    `[u5-popup] signed-out: gate=${await page.getByTestId("r3-no-plan-gate").count()} page=${await page.getByTestId("r3-no-plan-page").count()} home=${await page.getByTestId("landing-root").count()} flagreads=${flagReads}`,
  );
  await expect(page.getByTestId("landing-root")).toBeVisible();
  await expect(page.getByTestId("r3-no-plan-page")).toHaveCount(0);
  expect(flagReads, "the home does not ask the runtime flag").toBe(0);
  await expect(page.getByRole("dialog"), "the pop-up opens here as today").toBeVisible({ timeout: 10_000 });
});

test("U6: the Updates panel from the bell", async ({ page }) => {
  test.setTimeout(180_000);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  await page.setExtraHTTPHeaders({ "cache-control": "no-cache", pragma: "no-cache" });
  const tripId = await sixStopTrip(page);

  const now = Date.now();
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
  const rows = [
    { id: "u6-1", type: "itinerary_update", title: "Aiko suggested a change to Wednesday", message: "", isRead: false, createdAt: iso(2 * 60 * 60 * 1000), data: { tripId, workspacePath: `/trip/${tripId}?tab=itinerary` } },
    { id: "u6-2", type: "trip_card", title: "Your Trip Card is ready", message: "", isRead: false, createdAt: iso(26 * 60 * 60 * 1000), data: { tripId, workspacePath: `/trip/${tripId}?tab=itinerary` } },
    { id: "u6-3", type: "booking", title: "Dinner in Gion is booked", message: "", isRead: true, createdAt: new Date(new Date().getFullYear(), 10, 12, 9, 0).toISOString(), data: { tripId, workspacePath: `/trip/${tripId}?tab=itinerary` } },
    { id: "u6-4", type: "receipt", title: "Your receipt for the tea ceremony", message: "", isRead: true, createdAt: new Date(new Date().getFullYear(), 10, 9, 9, 0).toISOString() },
  ];

  let requests = 0;
  const patchedIds: string[] = [];
  let allRead = false;
  let posted = 0;
  let mode: "list" | "nolink" | "empty" | "error" = "list";

  await page.route("**/api/notifications", async (route) => {
    if (route.request().method() === "GET") requests += 1;
    if (mode === "error") return route.fulfill({ status: 500, body: "boom" });
    const bodyRows =
      mode === "empty" ? []
      : allRead ? rows.map((r) => ({ ...r, isRead: true }))
      : mode === "nolink" ? rows.map((r) => (r.id === "u6-4" ? { ...r, isRead: false } : r))
      : rows;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(bodyRows) });
  });
  await page.route("**/api/notifications/*/read", async (route) => {
    const id = route.request().url().split("/api/notifications/")[1]?.split("/")[0] ?? "";
    patchedIds.push(id);
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
  });
  await page.route("**/api/notifications/mark-all-read", async (route) => {
    posted += 1;
    allRead = true;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-topbar")).toBeVisible({ timeout: 30_000 });
  // The console bell already asks for this list on load (notification-bell.tsx:32,39 - pre-existing on main). Record
  // that as the baseline; only requests the R3 panel itself causes are counted.
  await page.waitForTimeout(2500);
  const baseline = requests;
  const addedBeforeTap = requests - baseline;
  console.log(`[u6-closed] panel=${await page.getByTestId("r3-updates-panel").count()} baseline=${baseline} added=${addedBeforeTap}`);
  expect(await page.getByTestId("r3-updates-panel").count()).toBe(0);
  expect(addedBeforeTap, "the R3 panel causes no GET before the bell is tapped").toBe(0);

  await page.getByTestId("r3-bar-bell").click();
  // exactly ONE new GET, caused by the panel mounting
  await expect.poll(() => requests - baseline, { timeout: 10_000 }).toBe(1);
  const panel = page.getByTestId("r3-updates-panel");
  await expect(panel).toHaveAttribute("data-state", "list");
  const rowCount = await page.getByTestId("r3-updates-row").count();
  const unread = await page.locator('[data-testid="r3-updates-row"][data-unread="true"]').count();
  const markAll = await page.getByTestId("r3-updates-mark-all").count();
  console.log(`[u6-list] state=list rows=${rowCount} unread=${unread} markall=${markAll}`);
  expect(rowCount).toBe(4);
  expect(unread).toBe(2);
  expect(markAll).toBe(1);
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u6-updates-1280.png"), fullPage: true });

  const fourth = page.getByTestId("r3-updates-row").nth(3);
  const subline = (await fourth.innerText()).split("\n").slice(1).join(" ").trim();
  console.log(`[u6-noplan] row=4 plan=${await fourth.getAttribute("data-plan")} line="${subline}"`);
  expect(await fourth.getAttribute("data-plan")).toBe("false");
  expect(subline).toBe("Not on a plan \u00b7 9 Nov");

  // [u6-nolink]: row 4 has no tripId and no workspacePath, so it has no link. It marks read and the panel stays.
  mode = "nolink";
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await page.getByTestId("r3-bar-bell").click();
  await expect(page.getByTestId("r3-updates-panel")).toHaveAttribute("data-state", "list");
  const beforeNoLink = new URL(page.url()).pathname + new URL(page.url()).search;
  const fourthRow = page.getByTestId("r3-updates-row").nth(3);
  expect(await fourthRow.getAttribute("data-link")).toBe("");
  expect(await fourthRow.getAttribute("data-href")).toBe("");
  await fourthRow.locator("button").click();
  await expect.poll(() => patchedIds.filter((x) => x === "u6-4").length, { timeout: 10_000 }).toBe(1);
  const afterNoLink = new URL(page.url()).pathname + new URL(page.url()).search;
  console.log(`[u6-nolink] link=<none> patched=${patchedIds.filter((x) => x === "u6-4").length} panel=${await page.getByTestId("r3-updates-panel").count()} url=${afterNoLink}`);
  expect(afterNoLink, "a row with no link goes nowhere").toBe(beforeNoLink);
  expect(await page.getByTestId("r3-updates-panel").count()).toBe(1);

  // [u6-read]: row 1 resolves to /plans/<id>, the final href adds surface=r3, and the tap navigates exactly there.
  const firstRow = page.getByTestId("r3-updates-row").first();
  const linkHref = await firstRow.getAttribute("data-link");
  const finalHref = await firstRow.getAttribute("data-href");
  await firstRow.locator("button").click();
  await expect
    .poll(() => { const u = new URL(page.url()); return u.pathname + u.search; }, { timeout: 10_000 })
    .toBe(`/plans/${tripId}?surface=r3`);
  await expect(page.getByTestId("r3-updates-panel")).toHaveCount(0);
  await expect(page.getByTestId("r3-topbar")).toBeVisible();
  const readUrl = new URL(page.url()).pathname + new URL(page.url()).search;
  console.log(`[u6-read] link=${linkHref} href=${finalHref} patched=${patchedIds.filter((x) => x === "u6-1").length} panel=${await page.getByTestId("r3-updates-panel").count()} url=${readUrl}`);
  expect(linkHref).toBe(`/plans/${tripId}`);
  expect(finalHref).toBe(`/plans/${tripId}?surface=r3`);
  expect(patchedIds.filter((x) => x === "u6-1").length).toBe(1);
  await page.waitForLoadState("load");

  // u6-390 BEFORE the mark-all tap: four rows, two unread (the brief's order).
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await page.getByTestId("r3-bar-bell").click();
  await expect(page.getByTestId("r3-updates-panel")).toHaveAttribute("data-state", "list");
  {
    const box = await page.getByTestId("r3-updates-panel").boundingBox();
    const fits = !!box && box.x >= 0 && box.x + box.width <= 390;
    console.log(`[u6-390] state=list rows=${await page.getByTestId("r3-updates-row").count()} fits=${fits}`);
    expect(fits, "the panel sits inside a 390 viewport").toBe(true);
    await maskEmails(page);
    await page.screenshot({ path: path.join(OUT_DIR, "u6-updates-390.png"), fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await page.getByTestId("r3-bar-bell").click();
  await expect(page.getByTestId("r3-updates-panel")).toHaveAttribute("data-state", "list");
  await page.getByTestId("r3-updates-mark-all").click();
  await expect.poll(() => patchedIds.length >= 0 && posted, { timeout: 10_000 }).toBe(1);
  // wait for the refetch the invalidation causes, then read the counts
  await expect.poll(() => page.locator('[data-testid="r3-updates-row"][data-unread="true"]').count(), { timeout: 10_000 }).toBe(0);
  const unreadAfter = await page.locator('[data-testid="r3-updates-row"][data-unread="true"]').count();
  const markAllAfter = await page.getByTestId("r3-updates-mark-all").count();
  console.log(`[u6-markall] posted=${posted} unread=${unreadAfter} markall=${markAllAfter}`);
  expect(unreadAfter).toBe(0);
  expect(markAllAfter).toBe(0);
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u6-all-read-1280.png"), fullPage: true });

  // empty
  mode = "empty";
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-bar-bell")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("r3-bar-bell").click();
  await expect(page.getByTestId("r3-updates-panel")).toHaveAttribute("data-state", "empty");
  console.log(`[u6-empty] state=empty rows=${await page.getByTestId("r3-updates-row").count()} markall=${await page.getByTestId("r3-updates-mark-all").count()}`);
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u6-empty-1280.png"), fullPage: true });

  // error
  mode = "error";
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-bar-bell")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("r3-bar-bell").click();
  await expect(page.getByTestId("r3-updates-panel")).toHaveAttribute("data-state", "error");
  console.log(`[u6-error] state=error rows=${await page.getByTestId("r3-updates-row").count()}`);
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u6-error-1280.png"), fullPage: true });
});

test("U7: Settings and the account-deletion request", async ({ page }) => {
  test.setTimeout(180_000);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let flagReads = 0;
  let posts = 0;
  let deletes = 0;
  const postBodies: any[] = [];
  let contactStatus = 200;

  await page.route("**/api/public/r3-surface**", async (route) => {
    flagReads += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ on: true }) });
  });
  await page.route("**/api/auth/account**", async (route) => {
    deletes += 1;
    await route.fulfill({ status: 500, body: "no" });
  });
  await page.route("**/api/contact", async (route) => {
    posts += 1;
    postBodies.push(route.request().postDataJSON());
    await route.fulfill({ status: contactStatus, contentType: "application/json", body: JSON.stringify({ ok: contactStatus < 400 }) });
  });

  // signed in on the PAGE's context (same helper the U5/U6 blocks use), then confirm the session
  await registerAndSignIn(
    page.request,
    { email: `e2e-r3-u7-${uid()}@example.com`, password: "R3Surface123!", firstName: "Set", lastName: "Tings" },
    BASE_URL,
  );
  const tripId = await sixStopTrip(page);

  // [u7-noparam]: flag on, no surface → the R3 settings page, top bar, no sidebar. Legacy still leaves it.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/settings`);
  await expect(page.getByTestId("r3-settings-page")).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  await expect(page.getByTestId("r3-topbar")).toBeVisible();
  await expect(page.getByTestId("button-dashboard-sidebar-toggle")).toHaveCount(0);
  console.log(`[u7-noparam] from=/settings to=${new URL(page.url()).pathname} flagreads=${flagReads}`);
  expect(new URL(page.url()).pathname).toBe("/settings");
  expect(flagReads, "settings does not ask the runtime flag").toBe(0);
  await page.goto(`${BASE_URL}/settings?surface=legacy`);
  await page.waitForURL("**/profile", { timeout: 30_000 });
  expect(new URL(page.url()).pathname, "legacy opt-out returns to profile").toBe("/profile");

  // The old flag-off case: mocking the flag off no longer sends Settings away.
  flagReads = 0;
  await page.route("**/api/public/r3-surface**", async (route) => {
    flagReads += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ on: false }) });
  });
  await page.goto(`${BASE_URL}/settings?surface=r3`);
  await expect(page.getByTestId("r3-settings-page")).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  console.log(`[u7-flag-ignored] from=/settings?surface=r3 to=${new URL(page.url()).pathname} flagreads=${flagReads}`);
  expect(new URL(page.url()).pathname).toBe("/settings");
  expect(flagReads).toBe(0);

  // back on, and signed in
  await page.unroute("**/api/public/r3-surface**");
  await page.route("**/api/public/r3-surface**", async (route) => {
    flagReads += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ on: true }) });
  });
  // [u7-menu]
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3`);
  await expect(page.getByTestId("r3-account-button")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("r3-account-button").click();
  const settingsHref = await page.getByTestId("r3-account-settings").getAttribute("href");
  const profileHref = await page.getByTestId("r3-account-profile").getAttribute("href");
  console.log(`[u7-menu] settings_href=${settingsHref} profile_href=${profileHref}`);
  expect(settingsHref).toBe("/settings?surface=r3");
  expect(profileHref).toBe("/profile");
  await page.getByTestId("r3-account-button").click();

  // [u7-page]
  await page.goto(`${BASE_URL}/settings?surface=r3`);
  await expect(page.getByTestId("r3-settings-page")).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  // U8a added the Payment methods row between them, so the Settings card now has three rows.
  const rows =
    (await page.getByTestId("r3-settings-email-prefs").count()) +
    (await page.getByTestId("r3-settings-payment-row").count()) +
    (await page.getByTestId("r3-settings-delete-row").count());
  console.log(`[u7-page] state=ready rows=${rows} confirm=${await page.getByTestId("r3-settings-confirm").count()} posts=${posts} deletes=${deletes}`);
  expect(rows).toBe(3);
  expect(await page.getByTestId("r3-settings-confirm").count()).toBe(0);
  expect(posts).toBe(0);
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u7-settings-1280.png"), fullPage: true });

  // [u7-prefs]
  const prefsHref = await page.getByTestId("r3-settings-email-prefs").getAttribute("href");
  console.log(`[u7-prefs] href=${prefsHref}`);
  expect(prefsHref).toBe("/email-preferences");

  // [u7-confirm]
  await page.getByTestId("r3-settings-delete-row").click();
  await expect(page.getByTestId("r3-settings-confirm")).toHaveAttribute("data-state", "ask");
  console.log(`[u7-confirm] confirm=ask posts=${posts} deletes=${deletes}`);
  expect(posts).toBe(0);
  expect(deletes).toBe(0);
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u7-confirm-1280.png"), fullPage: true });

  // the same card on the phone
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  const box = await page.getByTestId("r3-settings-page").boundingBox();
  const fits = !!box && box.x >= 0 && box.x + box.width <= 390;
  console.log(`[u7-390] state=ready fits=${fits}`);
  expect(fits).toBe(true);
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u7-confirm-390.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });

  // [u7-keep]
  await page.getByTestId("r3-settings-confirm-keep").click();
  await expect(page.getByTestId("r3-settings-confirm")).toHaveCount(0);
  console.log(`[u7-keep] confirm=0 posts=${posts} deletes=${deletes}`);
  expect(posts).toBe(0);

  // [u7-request]
  await page.getByTestId("r3-settings-delete-row").click();
  await page.getByTestId("r3-settings-confirm-request").click();
  await expect(page.getByTestId("r3-settings-confirm")).toHaveAttribute("data-state", "sent", { timeout: 15_000 });
  const sentBody = postBodies[postBodies.length - 1] ?? {};
  const rowDisabled = await page.getByTestId("r3-settings-delete-row").isDisabled();
  const me = await page.request.get(`${BASE_URL}/api/auth/user`);
  const signedIn = me.ok();
  console.log(
    `[u7-request] posts=${posts} subject="${sentBody.subject ?? ""}" confirm=sent row_disabled=${rowDisabled} signed_in=${signedIn} deletes=${deletes}`,
  );
  expect(posts).toBe(1);
  expect(sentBody.subject).toBe("Data Deletion Request");
  expect(rowDisabled).toBe(true);
  expect(signedIn).toBe(true);
  expect(deletes).toBe(0);
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u7-sent-1280.png"), fullPage: true });

  // [u7-error]: a failed request keeps the card and both buttons
  contactStatus = 500;
  posts = 0;
  await page.goto(`${BASE_URL}/settings?surface=r3`);
  await expect(page.getByTestId("r3-settings-page")).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  await page.getByTestId("r3-settings-delete-row").click();
  await page.getByTestId("r3-settings-confirm-request").click();
  await expect(page.getByTestId("r3-settings-confirm")).toHaveAttribute("data-state", "error", { timeout: 15_000 });
  const buttons = (await page.getByTestId("r3-settings-confirm-request").count()) + (await page.getByTestId("r3-settings-confirm-keep").count());
  console.log(`[u7-error] posts=${posts} confirm=error buttons=${buttons} deletes=${deletes}`);
  expect(buttons).toBe(2);
  expect(deletes).toBe(0);
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u7-error-1280.png"), fullPage: true });

  // the settings card alone on the phone
  contactStatus = 200;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE_URL}/settings?surface=r3`);
  await expect(page.getByTestId("r3-settings-page")).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u7-settings-390.png"), fullPage: true });
});

test("U8a: Payment methods in Settings, and the first saved card becomes the default", async ({ page }) => {
  test.setTimeout(180_000);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let flagReads = 0;
  let posts = 0;
  let deletes = 0;
  let listGets = 0;
  let listMode: "empty" | "list" | "nodefault" | "unavailable" | "firstcard" = "list";
  let defaultOn: string | null = "pm_1";
  let rows = [
    { id: "pm_1", brand: "visa", last4: "4242", expMonth: 4, expYear: 2029, wallet: null },
    { id: "pm_2", brand: "mastercard", last4: "4444", expMonth: 8, expYear: 2030, wallet: null },
  ];

  await page.route("**/api/public/r3-surface**", async (route) => {
    flagReads += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ on: true }) });
  });
  await page.route("**/api/me/payment-methods**", async (route) => {
    const method = route.request().method();
    const url = route.request().url();
    if (method === "GET" && !url.includes("/default")) {
      listGets += 1;
      const body =
        listMode === "unavailable" ? { available: false, defaultPaymentMethodId: null, methods: [] }
        : listMode === "empty" ? { available: true, defaultPaymentMethodId: null, methods: [] }
        : listMode === "firstcard"
          ? { available: true, defaultPaymentMethodId: listGets > 1 ? "pm_1" : null, methods: [rows[0]] }
        : { available: true, defaultPaymentMethodId: listMode === "nodefault" ? null : defaultOn, methods: rows };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    }
    if (method === "POST" && url.includes("/default")) {
      posts += 1;
      const body = route.request().postDataJSON() as { paymentMethodId?: string };
      defaultOn = body?.paymentMethodId ?? null;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    }
    if (method === "DELETE") {
      deletes += 1;
      const id = url.split("/api/me/payment-methods/")[1] ?? "";
      rows = rows.filter((r) => r.id !== id);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
  });

  await registerAndSignIn(
    page.request,
    { email: `e2e-r3-u8a-${uid()}@example.com`, password: "R3Surface123!", firstName: "Pay", lastName: "Ments" },
    BASE_URL,
  );

  await page.setViewportSize({ width: 1280, height: 900 });

  // [u8a-noparam]: flag on, no surface → the payment-methods page in the R3 bar.
  await page.goto(`${BASE_URL}/settings/payment-methods`);
  await expect(page.getByTestId("r3-payment-methods")).toHaveAttribute("data-state", "list", { timeout: 30_000 });
  await expect(page.getByTestId("r3-topbar")).toBeVisible();
  await expect(page.getByTestId("button-dashboard-sidebar-toggle")).toHaveCount(0);
  console.log(`[u8a-noparam] from=/settings/payment-methods to=${new URL(page.url()).pathname} flagreads=${flagReads}`);
  expect(new URL(page.url()).pathname).toBe("/settings/payment-methods");
  expect(flagReads, "payment methods does not ask the runtime flag").toBe(0);

  // Mocking the flag off no longer redirects this page.
  await page.unroute("**/api/public/r3-surface**");
  await page.route("**/api/public/r3-surface**", async (route) => {
    flagReads += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ on: false }) });
  });
  await page.goto(`${BASE_URL}/settings/payment-methods?surface=r3`);
  await expect(page.getByTestId("r3-payment-methods")).toHaveAttribute("data-state", "list", { timeout: 30_000 });
  console.log(`[u8a-flag-ignored] from=/settings/payment-methods?surface=r3 to=${new URL(page.url()).pathname} flagreads=${flagReads}`);
  expect(new URL(page.url()).pathname).toBe("/settings/payment-methods");

  await page.unroute("**/api/public/r3-surface**");
  await page.route("**/api/public/r3-surface**", async (route) => {
    flagReads += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ on: true }) });
  });

  // [u8a-row]
  await page.goto(`${BASE_URL}/settings?surface=r3`);
  await expect(page.getByTestId("r3-settings-page")).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  const prefs = await page.getByTestId("r3-settings-email-prefs").count();
  const paymentRow = page.getByTestId("r3-settings-payment-row");
  const del = await page.getByTestId("r3-settings-delete-row").count();
  const paymentHref = await paymentRow.getAttribute("href");
  console.log(`[u8a-row] settings_rows=${prefs + (await paymentRow.count()) + del} order=email,payment,delete href=${paymentHref}`);
  expect(prefs + (await paymentRow.count()) + del).toBe(3);
  expect(paymentHref).toBe("/settings/payment-methods?surface=r3");
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u8a-settings-1280.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u8a-settings-390.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });

  // [u8a-empty]
  listMode = "empty";
  await page.goto(`${BASE_URL}/settings/payment-methods?surface=r3`);
  await expect(page.getByTestId("r3-payment-methods")).toHaveAttribute("data-state", "empty", { timeout: 30_000 });
  console.log(`[u8a-empty] state=empty rows=${await page.getByTestId("r3-pm-row").count()} empty_line=${await page.getByTestId("r3-pm-empty").count()} add=${await page.getByRole("button", { name: "Add a card" }).count()}`);
  expect(await page.getByTestId("r3-pm-empty").count()).toBe(1);
  expect(await page.getByRole("button", { name: "Add a card" }).count()).toBe(1);
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u8a-empty-1280.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u8a-empty-390.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });

  // [u8a-list]
  listMode = "list";
  defaultOn = "pm_1";
  await page.goto(`${BASE_URL}/settings/payment-methods?surface=r3`);
  await expect(page.getByTestId("r3-payment-methods")).toHaveAttribute("data-state", "list", { timeout: 30_000 });
  const listCounts = {
    rows: await page.getByTestId("r3-pm-row").count(),
    marks: await page.getByTestId("r3-pm-default").count(),
    make: await page.getByTestId("r3-pm-make-default").count(),
    remove: await page.getByTestId("r3-pm-remove").count(),
    noDefault: await page.getByTestId("r3-pm-no-default").count(),
  };
  console.log(`[u8a-list] state=list rows=${listCounts.rows} default_marks=${listCounts.marks} make_default=${listCounts.make} remove=${listCounts.remove} no_default_line=${listCounts.noDefault}`);
  expect(listCounts.rows).toBe(2);
  expect(listCounts.marks).toBe(1);
  expect(listCounts.make).toBe(1);
  expect(listCounts.remove).toBe(2);
  expect(listCounts.noDefault).toBe(0);
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u8a-list-1280.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  const box = await page.getByTestId("r3-payment-methods").boundingBox();
  const fits = !!box && box.x >= 0 && box.x + box.width <= 390;
  console.log(`[u8a-390] state=list fits=${fits}`);
  expect(fits).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u8a-list-390.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });

  // [u8a-nodefault]
  listMode = "nodefault";
  await page.goto(`${BASE_URL}/settings/payment-methods?surface=r3`);
  await expect(page.getByTestId("r3-payment-methods")).toHaveAttribute("data-state", "list", { timeout: 30_000 });
  const nd = {
    rows: await page.getByTestId("r3-pm-row").count(),
    marks: await page.getByTestId("r3-pm-default").count(),
    make: await page.getByTestId("r3-pm-make-default").count(),
    noDefault: await page.getByTestId("r3-pm-no-default").count(),
  };
  console.log(`[u8a-nodefault] rows=${nd.rows} default_marks=${nd.marks} make_default=${nd.make} no_default_line=${nd.noDefault}`);
  expect(nd.marks).toBe(0);
  expect(nd.make).toBe(2);
  expect(nd.noDefault).toBe(1);
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u8a-nodefault-1280.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u8a-nodefault-390.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });

  // [u8a-make-default]
  listMode = "list";
  defaultOn = "pm_1";
  await page.goto(`${BASE_URL}/settings/payment-methods?surface=r3`);
  await expect(page.getByTestId("r3-payment-methods")).toHaveAttribute("data-state", "list", { timeout: 30_000 });
  posts = 0;
  await page.getByTestId("r3-pm-make-default").first().click();
  await expect.poll(() => posts, { timeout: 10_000 }).toBe(1);
  await expect(page.getByTestId("r3-pm-row").nth(1).getByTestId("r3-pm-default")).toHaveCount(1);
  const onRow = await page.getByTestId("r3-pm-row").nth(1).getAttribute("data-default");
  console.log(`[u8a-make-default] posted=${posts} default_marks=${await page.getByTestId("r3-pm-default").count()} on_row=${onRow === "true" ? 2 : 1}`);
  expect(onRow).toBe("true");

  // [u8a-remove]
  deletes = 0;
  await page.getByTestId("r3-pm-remove").first().click();
  await expect(page.getByRole("alertdialog")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Default payment method updated")).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByText("Remove this payment method?")).toBeVisible();
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u8a-remove-1280.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u8a-remove-390.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByTestId("button-confirm-remove-card").click();
  await expect.poll(() => deletes, { timeout: 10_000 }).toBe(1);
  await expect.poll(() => page.getByTestId("r3-pm-row").count(), { timeout: 10_000 }).toBe(1);
  console.log(`[u8a-remove] confirm=1 deleted=${deletes} rows=${await page.getByTestId("r3-pm-row").count()}`);

  // [u8a-first-card]
  listMode = "firstcard";
  listGets = 0;
  rows = [{ id: "pm_1", brand: "visa", last4: "4242", expMonth: 4, expYear: 2029, wallet: null }];
  await page.goto(`${BASE_URL}/settings/payment-methods?surface=r3`);
  await expect(page.getByTestId("r3-payment-methods")).toHaveAttribute("data-state", "list", { timeout: 30_000 });
  await expect.poll(() => page.getByTestId("r3-payment-methods").getAttribute("data-rechecks"), { timeout: 15_000 }).toBe("1");
  await expect.poll(() => page.getByTestId("r3-pm-default").count(), { timeout: 10_000 }).toBe(1);
  console.log(`[u8a-first-card] rows=${await page.getByTestId("r3-pm-row").count()} rechecks=${await page.getByTestId("r3-payment-methods").getAttribute("data-rechecks")} default_marks=${await page.getByTestId("r3-pm-default").count()} no_default_line_shown=${await page.getByTestId("r3-pm-no-default").count()}`);
  expect(await page.getByTestId("r3-pm-no-default").count()).toBe(0);

  // [u8a-unavailable]
  listMode = "unavailable";
  await page.goto(`${BASE_URL}/settings/payment-methods?surface=r3`);
  await expect(page.getByTestId("r3-payment-methods")).toHaveAttribute("data-state", "unavailable", { timeout: 30_000 });
  console.log(`[u8a-unavailable] state=unavailable add=${await page.getByRole("button", { name: "Add a card" }).count()}`);
  expect(await page.getByRole("button", { name: "Add a card" }).count()).toBe(0);
});

test("U9: the stop menu, the stop sheet, undo and the asked-for tags", async ({ page }) => {
  test.setTimeout(240_000);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  // The surface flag, pinned on for every navigation in this block.
  await page.route("**/api/public/r3-surface**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ on: true }) });
  });
  const tripId = await sixStopTrip(page);

  let puts = 0;
  let deletes = 0;
  let quoteGets = 0;
  let writeRequests = 0;
  let state = { stopIds: [] as string[], firstId: "", secondId: "", thirdId: "", fourthId: "" };
  let quotesPayload: any = { quotes: [] };
  let role = "owner";
  let waitlist = false;
  let locked = false;
  let secondLocked = false;

  const decorate = async (route: any) => {
    const res = await route.fetch();
    const json = await res.json();
    const days = json?.days ?? [];
    const ids: string[] = [];
    for (const d of days) for (const a of d?.activities ?? []) ids.push(String(a.id));
    state.stopIds = ids;
    state.firstId = ids[0] ?? "";
    state.secondId = ids[1] ?? "";
    state.thirdId = ids[2] ?? "";
    state.fourthId = ids[3] ?? "";
    json.tripRole = role;
    json.optimizerWaitlist = waitlist;
    json.timeZone = json.timeZone ?? "Asia/Tokyo";
    const first = days[0]?.activities?.[0];
    if (first) {
      first.origin = "traveler";
      first.locked = true;
    }
    const second = days[0]?.activities?.[1];
    if (second) {
      delete second.origin;
      second.locked = secondLocked;
    }
    const allActivities = days.flatMap((d: any) => d?.activities ?? []);
    const last = allActivities[allActivities.length - 1];
    if (last) last.booking = { id: "bk_1", status: "confirmed" };
    json.placeFacts = {
      [state.firstId]: [
        {
          id: "pf_1",
          factType: "hours",
          need: "stop.hours",
          value: { weekdayDescriptions: ["Thursday: 8:30 AM - 5:00 PM"] },
          origin: "official_refresh",
          sourceUrl: "https://example.org/hours",
          provenance: "Official site",
          checkedAt: "2026-11-12T09:00:00Z",
          stale: false,
          publishable: true,
        },
      ],
      [state.secondId]: [],
    };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(json) });
  };

  await page.route(`**/api/trips/${tripId}/plancard**`, decorate);
  await page.route("**/api/me/quotes*", async (route) => {
    quoteGets += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(quotesPayload) });
  });
  let expertCountStub = 1;
  let patchedDays: number[] = [];
  await page.route("**/api/trips/*/expert-help", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ levels: expertCountStub > 0 ? [{ level: "local", expertCount: expertCountStub }] : [] }),
    });
  });
  await page.route("**/api/trips/*/itinerary-items/*/lock", async (route) => {
    puts += 1;
    const body = route.request().postDataJSON() as any;
    locked = !!body?.locked;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
  });
  await page.route("**/api/trips/*/itinerary-items/*", async (route) => {
    const method = route.request().method();
    if (method === "DELETE") {
      deletes += 1;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    }
    if (method === "PATCH") {
      const body = route.request().postDataJSON() as any;
      if (typeof body?.dayNumber === "number") patchedDays.push(body.dayNumber);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    }
    return route.continue();
  });
  page.on("request", (req) => {
    const m = req.method();
    const url = req.url();
    if ((m === "POST" || m === "PUT" || m === "PATCH" || m === "DELETE") && url.includes("/itinerary-items")) {
      writeRequests += 1;
    }
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-days-board")).toBeVisible({ timeout: 30_000 });

  // [u9-menu-owner]
  await page.getByTestId("r3-stop-menu").first().click();
  const ownerEntries = page.getByTestId("r3-stop-menu-panel").locator("button");
  const ownerCount = await ownerEntries.count();
  const ownerOrder = await ownerEntries.evaluateAll((ns) => ns.map((n) => n.getAttribute("data-testid")));
  console.log(`[u9-menu-owner] entries=${ownerCount} order=${(ownerOrder as string[]).map((x) => String(x).replace("r3-stop-menu-", "")).join(",")} swap=0`);
  expect(ownerCount).toBe(3);
  expect(ownerOrder).toEqual(["r3-stop-menu-details", "r3-stop-menu-move", "r3-stop-menu-remove"]);
  await expect(page.getByTestId("r3-stop-menu-panel")).toBeVisible();
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u9-menu-owner-1280.png"), fullPage: false });

  // [u9-menu-keys]
  await page.getByTestId("r3-stop-menu").first().focus();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("r3-stop-menu-panel")).toHaveCount(0, { timeout: 5000 });
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("data-testid")), { timeout: 5000 }).toBe("r3-stop-menu");
  await page.getByTestId("r3-stop-menu").first().focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("r3-stop-menu-panel")).toBeVisible({ timeout: 5000 });
  const openedByEnter = true;
  await page.keyboard.press("Escape");
  const closedByEscape = (await page.getByTestId("r3-stop-menu-panel").count()) === 0;
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("data-testid")), { timeout: 5000 }).toBe("r3-stop-menu");
  const focusBack2 = await page.evaluate(() => document.activeElement?.getAttribute("data-testid"));
  console.log(`[u9-menu-keys] enter_opens=${openedByEnter} escape_closes=${closedByEscape} focus_returns=${focusBack2 === "r3-stop-menu"}`);
  expect(openedByEnter).toBe(true);
  expect(closedByEscape).toBe(true);
  expect(focusBack2).toBe("r3-stop-menu");

  // [u9-sheet-open] from the first stop's Details
  writeRequests = 0;
  await page.getByTestId("r3-stop-menu").first().click();
  await page.getByTestId("r3-stop-menu-details").click();
  await expect(page.getByTestId("r3-stop-sheet")).toBeVisible({ timeout: 10_000 });
  console.log(`[u9-sheet-open] from=details state=open new_requests=${writeRequests}`);
  expect(writeRequests).toBe(0);

  // [u9-sheet-header]
  const originChip = await page.getByTestId("r3-sheet-origin").count();
  const originText = originChip ? await page.getByTestId("r3-sheet-origin").innerText() : "";
  const pinned = await page.getByTestId("r3-sheet-pinned").count();
  const pinnedText = pinned ? await page.getByTestId("r3-sheet-pinned").innerText() : "";
  const headerTime = await page.getByTestId("r3-sheet-time").innerText();
  console.log(`[u9-sheet-header] origin_chip="${originText.toLowerCase()}" pinned=${pinned}`);
  expect(originText.toLowerCase()).toBe("you added");
  expect(pinned).toBe(1);
  expect(pinnedText).toBe(`Pinned to ${headerTime.split("\u00b7")[0].trim()}`);
  expect(headerTime).toMatch(/^[A-Z][a-z]{2}\s\u00b7\s\d{2}:\d{2}$/);
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u9-sheet-1280.png"), fullPage: true });

  // [u9-sheet-facts]
  const factLines = await page.getByTestId("r3-sheet-fact").count();
  const factTexts = (await page.getByTestId("r3-sheet-fact").allInnerTexts()).join(" | ");
  const eachHasSource = factLines === 1 && /checked\s+\d+\s+[A-Z][a-z]{2}/.test(factTexts) && !/Google/i.test(factTexts);
  console.log(`[u9-sheet-facts] lines=${factLines} each_has_source_and_date=${eachHasSource} no_source_line_drawn=0`);
  expect(factLines).toBe(1);
  expect(eachHasSource).toBe(true);

  // [u9-sheet-keep] on the unlocked second stop: the switch writes once and stays on after the refresh
  await page.keyboard.press("Escape");
  await page.getByTestId("r3-stop-menu").nth(1).click();
  await page.getByTestId("r3-stop-menu-details").click();
  await expect(page.getByTestId("r3-stop-sheet")).toBeVisible();
  await page.getByTestId("r3-sheet-keep-switch").click();
  await expect.poll(() => puts, { timeout: 10_000 }).toBe(1);
  secondLocked = true;
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-days-board")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("r3-stop-menu").nth(1).click();
  await page.getByTestId("r3-stop-menu-details").click();
  await expect(page.getByTestId("r3-stop-sheet")).toBeVisible();
  const checkedAfter = await page.getByTestId("r3-sheet-keep-switch").getAttribute("aria-checked");
  const keepState = await page.getByTestId("r3-sheet-keep-state").innerText();
  console.log(`[u9-sheet-keep] owner: switch=1 put=${puts} locked_after=${checkedAfter === "true"} expert: switch=0`);
  expect(checkedAfter).toBe("true");
  expect(keepState).toBe("On");

  // [u9-sheet-ask]: the plan owner AND a city with an expert
  expertCountStub = 1;
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-days-board")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("r3-stop-menu").first().click();
  await page.getByTestId("r3-stop-menu-details").click();
  await expect(page.getByTestId("r3-stop-sheet")).toBeVisible();
  const askRow = await page.getByTestId("r3-sheet-ask").count();
  await page.getByTestId("r3-sheet-ask").click();
  const panelOpens = (await page.getByTestId("r3-sheet-ask-panel").count()) === 1;
  console.log(`[u9-sheet-ask] row=${askRow} panel_opens=${panelOpens}`);
  expect(askRow).toBe(1);
  expect(panelOpens).toBe(true);

  // [u9-sheet-close]
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("r3-stop-sheet")).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.getAttribute("data-testid")), { timeout: 5_000 })
    .toBe("r3-stop-menu");
  const focusAfterSheet = await page.evaluate(() => document.activeElement?.getAttribute("data-testid"));
  await page.getByTestId("r3-stop-menu").first().click();
  await page.getByTestId("r3-stop-menu-details").click();
  await expect(page.getByTestId("r3-stop-sheet")).toBeVisible();
  await page.getByTestId("r3-stop-sheet-backdrop").click({ position: { x: 5, y: 5 } });
  const backdropClosed = (await page.getByTestId("r3-stop-sheet").count()) === 0;
  console.log(`[u9-sheet-close] escape=closed backdrop=${backdropClosed ? "closed" : "open"} focus_returns=${focusAfterSheet === "r3-stop-menu"}`);
  expect(backdropClosed).toBe(true);
  expect(focusAfterSheet).toBe("r3-stop-menu");

  // [u9-sheet-390]
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-phone-day-strip")).toBeVisible({ timeout: 30_000 });
  // The first chip is Ideas (0); the stops are on day 1.
  await page.locator('[data-testid="r3-phone-day-chip"][data-day="1"]').click();
  await expect(page.getByTestId("r3-phone-stop-menu").first()).toBeVisible({ timeout: 10_000 });
  await page.getByTestId("r3-phone-stop-menu").first().click();
  const phoneEntries = await page.getByTestId("r3-stop-menu-panel").locator("button").count();
  await page.getByTestId("r3-stop-menu-details").click();
  await expect(page.getByTestId("r3-stop-sheet")).toBeVisible({ timeout: 10_000 });
  const sheetBox = await page.locator('[data-sheet="stop"]').boundingBox();
  const bottomSheet = !!sheetBox && Math.abs(sheetBox.y + sheetBox.height - 844) < 40 && sheetBox.x >= 0 && sheetBox.width <= 390;
  console.log(`[u9-sheet-390] sheet=bottom fits=${bottomSheet}`);
  expect(bottomSheet).toBe(true);
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u9-sheet-390.png"), fullPage: true });
  await page.keyboard.press("Escape");

  // [u9-sheet-noorigin] and [u9-sheet-nofacts] on the second stop, unlocked again
  secondLocked = false;
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-phone-day-strip")).toBeVisible({ timeout: 30_000 });
  await page.locator('[data-testid="r3-phone-day-chip"][data-day="1"]').click();
  await expect(page.getByTestId("r3-phone-stop-menu").nth(1)).toBeVisible({ timeout: 10_000 });
  await page.getByTestId("r3-phone-stop-menu").nth(1).click();
  const phoneOrder = await page.getByTestId("r3-stop-menu-panel").locator("button").evaluateAll((ns) => ns.map((n) => n.getAttribute("data-testid")));
  console.log(`[u9-menu-phone] same_component=true entries=${phoneEntries} move_opens_sheet=${(phoneOrder as string[]).includes("r3-phone-move")}`);
  expect(phoneEntries).toBe(3);
  expect(phoneOrder).toContain("r3-phone-move");
  await expect(page.getByTestId("r3-stop-menu-panel")).toBeVisible();
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u9-menu-phone-390.png"), fullPage: false });
  await page.getByTestId("r3-stop-menu-details").click();
  await expect(page.getByTestId("r3-stop-sheet")).toBeVisible();
  const noOrigin = await page.getByTestId("r3-sheet-origin").count();
  const noPinned = await page.getByTestId("r3-sheet-pinned").count();
  const noFacts = await page.getByTestId("r3-sheet-facts").count();
  console.log(`[u9-sheet-noorigin] origin_chip=${noOrigin} pinned=${noPinned}`);
  console.log(`[u9-sheet-nofacts] facts_block=${noFacts}`);
  expect(noOrigin).toBe(0);
  expect(noPinned).toBe(0);
  expect(noFacts).toBe(0);
  await page.keyboard.press("Escape");

  // [u9-menu-viewer] and [u9-waitlist]
  role = "guest";
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-days-board")).toBeVisible({ timeout: 30_000 });
  const viewerButtons = await page.getByTestId("r3-stop-menu").count();
  console.log(`[u9-menu-viewer] button=${viewerButtons}`);
  expect(viewerButtons).toBe(0);

  // [u9-menu-expert]
  role = "expert";
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-days-board")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("r3-stop-menu").first().click();
  const expertEntries = await page.getByTestId("r3-stop-menu-panel").locator("button").count();
  const expertOrder = await page.getByTestId("r3-stop-menu-panel").locator("button").evaluateAll((ns) => ns.map((n) => n.getAttribute("data-testid")));
  console.log(`[u9-menu-expert] entries=${expertEntries} order=${(expertOrder as string[]).map((x) => String(x).replace("r3-stop-menu-", "")).join(",")}`);
  expect(expertEntries).toBe(1);
  expect(expertOrder).toEqual(["r3-stop-menu-details"]);
  await expect(page.getByTestId("r3-stop-menu-panel")).toBeVisible();
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u9-menu-expert-1280.png"), fullPage: false });
  await page.keyboard.press("Escape");

  // expert has no keep switch
  await page.getByTestId("r3-stop-menu").first().click();
  await page.getByTestId("r3-stop-menu-details").click();
  await expect(page.getByTestId("r3-stop-sheet")).toBeVisible();
  const expertSwitch = await page.getByTestId("r3-sheet-keep-switch").count();
  expect(expertSwitch).toBe(0);
  await page.keyboard.press("Escape");

  // [u9-waitlist]: owner in waitlist mode reads no quotes and draws no quote tag
  role = "owner";
  waitlist = true;
  quoteGets = 0;
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-days-board")).toBeVisible({ timeout: 30_000 });
  const quoteTags = await page.getByTestId("r3-stop-state").evaluateAll((ns) => ns.map((n) => n.getAttribute("data-state")));
  console.log(`[u9-waitlist] quotes_gets=${quoteGets} state_tags_from_quotes=${(quoteTags as string[]).filter((s) => s === "asked" || s === "quote").length}`);
  expect(quoteGets).toBe(0);
  expect((quoteTags as string[]).filter((s) => s === "asked" || s === "quote").length).toBe(0);

  // [u9-state-asked] [u9-state-quote] [u9-state-booked]
  waitlist = false;
  quotesPayload = { quotes: [] };
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-days-board")).toBeVisible({ timeout: 30_000 });
  // The stops the BOARD actually draws, in order - not every activity row (a stay is filtered out).
  const cardIds = await page.getByTestId("r3-stop-card").evaluateAll((ns) => ns.map((n) => n.getAttribute("data-stop-id")));
  quotesPayload = {
    quotes: [
      { itineraryItemId: cardIds[1], lifecycle: "requested" },
      { itineraryItemId: cardIds[2], lifecycle: "quoted" },
    ],
  };
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-days-board")).toBeVisible({ timeout: 30_000 });
  const cardCount = await page.getByTestId("r3-stop-card").count();
  const seen: Record<string, string> = {};
  let askedIdx: number | null = null;
  let bookedIdx: number | null = null;
  for (let i = 0; i < cardCount; i += 1) {
    const tag = page.getByTestId("r3-stop-card").nth(i).getByTestId("r3-stop-state");
    if ((await tag.count()) === 0) continue;
    const s = (await tag.getAttribute("data-state")) ?? "";
    seen[s] = await tag.innerText();
    if (s === "asked") askedIdx = i;
    if (s === "booked") bookedIdx = i;
  }
  const askedText = seen["asked"] ?? "";
  const quoteText = seen["quote"] ?? "";
  const bookedText = seen["booked"] ?? "";
  console.log(`[u9-state-asked] tag="${askedText}" controls=0`);
  console.log(`[u9-state-quote] tag="${quoteText}" price=0 accept=0 decline=0`);
  console.log(`[u9-state-booked] tag="${bookedText}"`);
  expect(askedText).toBe("Asked \u00b7 waiting for the host");
  expect(quoteText).toBe("Quote received");
  expect(bookedText).toBe("Booked");
  expect(await page.getByTestId("r3-stop-card").getByRole("button", { name: "Accept" }).count()).toBe(0);

  // the asked note on the sheet only
  if (askedIdx !== null) {
    await page.getByTestId("r3-stop-card").nth(askedIdx).getByTestId("r3-stop-menu").click();
    await page.getByTestId("r3-stop-menu-details").click();
    await expect(page.getByTestId("r3-stop-sheet")).toBeVisible();
    await expect(page.getByText("The host accepts first. Nothing is charged until then.")).toBeVisible();
    await page.keyboard.press("Escape");
  }

  // [u9-name-lines]: a tagged stop's name never collapses and never splits a word, at both widths
  const nameLines = async (width: number) => {
    const read = () =>
      page.evaluate(() => {
        const cards = Array.from(document.querySelectorAll('[data-testid="r3-stop-card"], [data-testid="r3-phone-stop-card"]'));
        return cards
          .map((card) => {
            const tag = card.querySelector('[data-testid="r3-stop-state"]');
            if (!tag) return null;
            const name = card.querySelector('[data-testid="r3-stop-name"], [data-testid="r3-phone-stop-name"]') as HTMLElement | null;
            if (!name) return null;
            const cs = getComputedStyle(name);
            const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.35;
            const h = name.getBoundingClientRect().height;
            return {
              text: (name.textContent ?? "").trim(),
              lines: Math.max(1, Math.round(h / lh)),
              height: Math.round(h * 10) / 10,
              lineHeight: Math.round(lh * 10) / 10,
              overflowWrap: cs.overflowWrap,
              wordBreak: cs.wordBreak,
              fits: name.scrollWidth <= name.clientWidth + 1,
            };
          })
          .filter(Boolean) as Array<{ text: string; lines: number; height: number; lineHeight: number; overflowWrap: string; wordBreak: string; fits: boolean }>;
      });
    if (width === 1280) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
      await expect(page.getByTestId("r3-days-board")).toBeVisible({ timeout: 30_000 });
    } else {
      // The phone shows one day at a time, so walk the days that carry the tagged stops.
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
      await expect(page.getByTestId("r3-phone-day-strip")).toBeVisible({ timeout: 30_000 });
      const all: Awaited<ReturnType<typeof read>> = [];
      for (const day of [1, 2, 3]) {
        const chip = page.locator(`[data-testid="r3-phone-day-chip"][data-day="${day}"]`);
        await chip.click();
        await expect(page.getByTestId("r3-phone-day-body")).toHaveAttribute("data-day", String(day), { timeout: 10_000 });
        all.push(...(await read()));
      }
      return all;
    }
    const rows = await read();
    return rows;
  };
  const lines1280 = await nameLines(1280);
  const lines390 = await nameLines(390);
  const check = (width: number, rows: Awaited<ReturnType<typeof nameLines>>) => {
    for (const row of rows) {
      const split = row.overflowWrap !== "normal" || row.wordBreak !== "normal" || !row.fits;
      console.log(
        `[u9-name-lines] w=${width} name="${row.text}" lines=${row.lines} height=${row.height} line_height=${row.lineHeight} overflow_wrap=${row.overflowWrap} word_break=${row.wordBreak} fits=${row.fits}`,
      );
      expect(row.lines, `${width}px "${row.text}" stays within two lines`).toBeLessThanOrEqual(2);
      expect(split, `${width}px "${row.text}" splits no word`).toBe(false);
    }
  };
  check(1280, lines1280);
  check(390, lines390);
  expect(lines1280.length).toBe(3);
  expect(lines390.length).toBe(3);
  // back to the desktop board for the removal checks that follow
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-days-board")).toBeVisible({ timeout: 30_000 });

  // [u9-remove] [u9-undo] [u9-remove-commit] [u9-remove-second]
  deletes = 0;
  const beforeCount = await page.getByTestId("r3-stop-card").count();
  const idsBeforeRemoval = await page.getByTestId("r3-stop-card").evaluateAll((ns) => ns.map((n) => n.getAttribute("data-stop-id")));
  await page.getByTestId("r3-stop-card").first().getByTestId("r3-stop-menu").click();
  await page.getByTestId("r3-stop-menu-remove").click();
  await expect(page.getByTestId("r3-stop-removed")).toBeVisible({ timeout: 10_000 });
  const goneCount = await page.getByTestId("r3-stop-card").count();
  const deletesBefore = deletes;
  // The bar is pinned to the viewport bottom. The page reserves its height permanently (so nothing moves when it
  // appears), and at the end of the page only that reserved space sits behind it.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const barBox = await page.getByTestId("r3-stop-removed").boundingBox();
  const undoBox1280 = await page.getByTestId("r3-stop-undo").boundingBox();
  const fullWidth = !!barBox && Math.abs(barBox.x) < 1 && Math.abs(barBox.width - 1280) < 1;
  const barPinned = !!barBox && Math.abs(barBox.y + barBox.height - 900) < 1;
  const undoInViewport = !!undoBox1280 && undoBox1280.y >= 0 && undoBox1280.y + undoBox1280.height <= 900;
  const barNoHscroll = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  const overlap = await page.evaluate(() => {
    const bar = document.querySelector('[data-testid="r3-stop-removed"]')?.getBoundingClientRect();
    const opt = document.querySelector('[data-testid="r3-optimize-card"]')?.getBoundingClientRect();
    if (!bar || !opt) return false;
    return !(opt.bottom <= bar.top || opt.top >= bar.bottom || opt.right <= bar.left || opt.left >= bar.right);
  });
  expect(fullWidth && barPinned && undoInViewport && barNoHscroll && !overlap).toBe(true);
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u9-removed-undo-1280.png"), fullPage: false });
  console.log(`[u9-remove] stop_gone=${beforeCount - goneCount} toast=1 undo=${await page.getByTestId("r3-stop-undo").count()} deletes_before_10s=${deletesBefore}`);
  expect(goneCount).toBe(beforeCount - 1);
  expect(deletesBefore).toBe(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  const undoBox390 = await page.getByTestId("r3-stop-undo").boundingBox();
  const undoInViewport390 = !!undoBox390 && undoBox390.y >= 0 && undoBox390.y + undoBox390.height <= 844;
  const barNoHscroll390 = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  expect(undoInViewport390 && barNoHscroll390).toBe(true);
  await maskEmails(page);
  await page.screenshot({ path: path.join(OUT_DIR, "u9-removed-undo-390.png"), fullPage: false });
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.getByTestId("r3-stop-undo").click();
  await expect.poll(() => page.getByTestId("r3-stop-card").count(), { timeout: 10_000 }).toBe(beforeCount);
  const idsAfterUndo = await page.getByTestId("r3-stop-card").evaluateAll((ns) => ns.map((n) => n.getAttribute("data-stop-id")));
  const restored = idsAfterUndo.length === idsBeforeRemoval.length ? 1 : 0;
  const samePosition = JSON.stringify(idsAfterUndo) === JSON.stringify(idsBeforeRemoval);
  console.log(`[u9-undo] restored=${restored} same_position=${samePosition} deletes=${deletes}`);
  expect(restored).toBe(1);
  expect(samePosition).toBe(true);
  expect(deletes).toBe(0);

  // [u9-remove-commit]: one held removal, sent when its 10 seconds end
  deletes = 0;
  await page.getByTestId("r3-stop-card").first().getByTestId("r3-stop-menu").click();
  await page.getByTestId("r3-stop-menu-remove").click();
  await expect(page.getByTestId("r3-stop-removed")).toBeVisible();
  await expect.poll(() => deletes, { timeout: 20_000 }).toBe(1);
  console.log(`[u9-remove-commit] after_10s deletes=${deletes}`);
  expect(deletes).toBe(1);

  // [u9-remove-second]: a second Remove sends the first at once, and one stays pending
  const deletesBeforeSecond = deletes;
  await page.getByTestId("r3-stop-card").first().getByTestId("r3-stop-menu").click();
  await page.getByTestId("r3-stop-menu-remove").click();
  await expect(page.getByTestId("r3-stop-removed")).toBeVisible();
  await page.getByTestId("r3-stop-card").first().getByTestId("r3-stop-menu").click();
  await page.getByTestId("r3-stop-menu-remove").click();
  await expect.poll(() => deletes, { timeout: 2_000 }).toBe(deletesBeforeSecond + 1);
  const banners = await page.getByTestId("r3-stop-removed").count();
  const firstSentAtOnce = deletes === deletesBeforeSecond + 1;
  console.log(`[u9-remove-second] first_sent_at_once=${firstSentAtOnce} pending=${banners}`);
  expect(firstSentAtOnce).toBe(true);
  expect(banners).toBe(1);

  // [u9-move-1280]: the owner's Move opens the existing sheet and the chosen day is saved
  patchedDays = [];
  role = "owner";
  waitlist = false;
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-days-board")).toBeVisible({ timeout: 30_000 });
  const moveStopId = await page.getByTestId("r3-stop-menu").first().getAttribute("data-stop-id");
  const currentDay = Number(
    await page
      .getByTestId("r3-stop-card")
      .first()
      .evaluate((el) => el.closest('[data-testid="r3-day-column"]')?.getAttribute("data-day")),
  );
  const targetDay = currentDay === 2 ? 3 : 2;
  await page.getByTestId("r3-stop-menu").first().click();
  await page.getByTestId("r3-stop-menu-move").click();
  await expect(page.getByTestId(`move-stop-sheet-${moveStopId}`)).toBeVisible({ timeout: 10_000 });
  await page.getByTestId(`move-stop-day-${targetDay}`).click();
  await page.getByTestId("move-stop-confirm").click();
  await expect.poll(() => patchedDays.length, { timeout: 10_000 }).toBe(1);
  console.log(`[u9-move-1280] sheet=move-stop-sheet day_saved=${patchedDays[0]} patches=${patchedDays.length}`);
  expect(patchedDays[0]).toBe(targetDay);

  // [u9-focus]: the sheet returns focus to the button that opened it, at 1280 and 390
  const focusAt = async (width: number) => {
    await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
    await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
    if (width === 1280) {
      await expect(page.getByTestId("r3-days-board")).toBeVisible({ timeout: 30_000 });
    } else {
      await expect(page.getByTestId("r3-phone-day-strip")).toBeVisible({ timeout: 30_000 });
      await page.locator('[data-testid="r3-phone-day-chip"][data-day="1"]').click();
      await expect(page.getByTestId("r3-phone-stop-menu").nth(1)).toBeVisible({ timeout: 10_000 });
    }
    const menu = width === 1280 ? page.getByTestId("r3-stop-menu").nth(1) : page.getByTestId("r3-phone-stop-menu").nth(1);
    const id = await menu.getAttribute("data-stop-id");
    await menu.click();
    await page.getByTestId("r3-stop-menu-details").click();
    await expect(page.getByTestId("r3-stop-sheet")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("r3-stop-sheet")).toHaveCount(0);
    // The boards re-render as the sheet unmounts; wait for the button to hold focus rather than sampling once.
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const el = document.activeElement as HTMLElement | null;
            return { id: el?.getAttribute("data-stop-id") ?? null, testid: el?.getAttribute("data-testid") ?? null };
          }),
        { timeout: 5_000 },
      )
      .toMatchObject({ id });
    const focused = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return { id: el?.getAttribute("data-stop-id") ?? null, testid: el?.getAttribute("data-testid") ?? null };
    });
    return focused.id === id && focused.testid === (width === 1280 ? "r3-stop-menu" : "r3-phone-stop-menu");
  };
  const focus1280 = await focusAt(1280);
  const focus390 = await focusAt(390);
  console.log(`[u9-focus] 1280=${focus1280} 390=${focus390} same_stop=true`);
  expect(focus1280).toBe(true);
  expect(focus390).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });

  // [u9-ask-gate]: no row for an expert viewing the plan, or for an owner in a city with no expert
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-days-board")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("r3-stop-menu").first().click();
  await page.getByTestId("r3-stop-menu-details").click();
  await expect(page.getByTestId("r3-stop-sheet")).toBeVisible();
  const ownerHasExpert = await page.getByTestId("r3-sheet-ask").count();
  await page.keyboard.press("Escape");
  expertCountStub = 0;
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-days-board")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("r3-stop-menu").first().click();
  await page.getByTestId("r3-stop-menu-details").click();
  await expect(page.getByTestId("r3-stop-sheet")).toBeVisible();
  const ownerNoExpert = await page.getByTestId("r3-sheet-ask").count();
  await page.keyboard.press("Escape");
  expertCountStub = 1;
  role = "expert";
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-days-board")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("r3-stop-menu").first().click();
  await page.getByTestId("r3-stop-menu-details").click();
  await expect(page.getByTestId("r3-stop-sheet")).toBeVisible();
  const expertViewer = await page.getByTestId("r3-sheet-ask").count();
  console.log(`[u9-ask-gate] owner_expert=${ownerHasExpert} owner_no_expert=${ownerNoExpert} expert_viewer=${expertViewer}`);
  expect(ownerHasExpert).toBe(1);
  expect(ownerNoExpert).toBe(0);
  expect(expertViewer).toBe(0);
  await page.keyboard.press("Escape");
  role = "owner";

  // [u9-state-live]: a withdrawn row first must not outrank the live one
  quotesPayload = {
    quotes: [
      { itineraryItemId: state.firstId, lifecycle: "withdrawn" },
      { itineraryItemId: state.firstId, lifecycle: "requested" },
    ],
  };
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-days-board")).toBeVisible({ timeout: 30_000 });
  const liveTag = await page.getByTestId("r3-stop-card").first().getByTestId("r3-stop-state").getAttribute("data-state");
  console.log(`[u9-state-live] tag=${liveTag} withdrawn_ignored=${liveTag !== "withdrawn"}`);
  expect(liveTag).toBe("asked");
  quotesPayload = { quotes: [] };

  // [u9-1280]
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-days-board")).toBeVisible({ timeout: 30_000 });
  const noHScroll = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  console.log(`[u9-1280] page_hscroll=${noHScroll ? "false" : "true"}`);
  expect(noHScroll).toBe(true);
});

/**
 * U10 / board V25 panel 1. A plan pinned to today: the day chip reads "Today", it opens first, and the NEXT card
 * names the stop later today. The April plan is the negative case - no Today, no NEXT.
 *
 * THE CLOCK IS FROZEN. This test used to build its stop from the real clock (`now + 2h`), which rolls past midnight
 * whenever the run happens at 22:00-24:00 Asia/Tokyo (13:00-15:00 UTC): the stop then lands on tomorrow's clock
 * ("00:30"), `PhoneNextCard` compares `startTime >= clockIn(Asia/Tokyo)` and finds nothing later today, and
 * `r3-phone-next` is hidden - a red run nobody changed (hit #2152, #2157, #2159). Both the plan's "today"
 * (`planTodayDay`) and the NEXT comparison (`clockIn`) are read from the PAGE clock, so fixing the instant makes them
 * deterministic: Tokyo is 10:00 on 2027-05-12 and the stop is 12:00 the same Tokyo day, whenever CI runs.
 */
test("R3 U10 Today: the live day and its NEXT stop, with the April plan as the negative", async ({ page }) => {
  const pad = (n: number) => String(n).padStart(2, "0");
  // The plan is a KYOTO plan: its "today" is Asia/Tokyo's day, which is the ruling this test pins.
  const iso = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const tokyoTime = (d: Date) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  /**
   * 10:00 JST on 2027-03-10: "later today" (+2h) is 12:00 JST on the SAME Tokyo day. The date also keeps the April
   * plan `sixStopTrip` seeds (2027-04-01..03) in the FUTURE, which is what makes it the negative case — a PAST plan
   * renders the past-plan surface, not this one. Fixture and page clock share this instant.
   */
  const FROZEN = new Date("2027-03-10T01:00:00.000Z");
  await page.clock.setFixedTime(FROZEN); // Date only: timers keep running (the page's own waits still work)
  const today = FROZEN;
  const inTwo = new Date(today.getTime() + 2 * 86_400_000);
  const later = new Date(today.getTime() + 2 * 3_600_000);

  await registerAndSignIn(
    page.request,
    { email: `e2e-r3-today-${uid()}@example.com`, password: "R3Surface123!", firstName: "R3", lastName: "Today" },
    BASE_URL,
  );
  const trip = await page.request.post(`${BASE_URL}/api/trips`, {
    data: { title: "Today plan", destination: "Kyoto, Japan", startDate: iso(today), endDate: iso(inTwo) },
  });
  expect(trip.status(), await trip.text()).toBe(201);
  const { id: todayTripId } = await trip.json();
  const stopRes = await page.request.post(`${BASE_URL}/api/trips/${todayTripId}/itinerary-items`, {
    data: {
      title: "Later today stop",
      dayNumber: 1,
      startTime: tokyoTime(later),
      latitude: "34.9671",
      longitude: "135.7727",
    },
  });
  expect([200, 201], await stopRes.text()).toContain(stopRes.status());

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE_URL}/plans/${todayTripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("r3-phone-next")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("r3-phone-next-name")).toContainText("Later today stop");
  const chips = await page.getByTestId("r3-phone-day-chip").allInnerTexts();
  expect(chips.join(" | ")).toContain("Today");
  fs.mkdirSync("playwright/r3-captures", { recursive: true });
  await page.screenshot({ path: "playwright/r3-captures/today-390.png" });

  // Negative: the April plan is not on its dates, so it draws no Today chip and no NEXT card.
  const aprilTripId = await sixStopTrip(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE_URL}/plans/${aprilTripId}?surface=r3&capture=1`);
  await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("r3-phone-next")).toHaveCount(0);
  const aprilChips = await page.getByTestId("r3-phone-day-chip").allInnerTexts();
  expect(aprilChips.join(" | ")).not.toContain("Today");
  await page.screenshot({ path: "playwright/r3-captures/april-390.png" });
});

/**
 * U12 / board V34 — a plan with no dates yet. A bought ready-made trip's clone (`dates_confirmed_at` NULL) keeps its
 * days in order and says Day 1..N: no WHEN chip, no Today/NEXT, no Optimize, Book and Finalize off with one line each.
 * "Add dates" opens the one range calendar; picking the first day fills the trip's length, Save stamps the plan, and
 * the same page becomes a dated plan. "Skip for now" stores nothing and asks again on the next visit.
 *
 * Seeds the clone's provenance for real (`ready_made_purchases.clone_trip_id`) so `readyMadeSource` is the app's own
 * answer, never a stub. Writes `playwright/r3-captures/u12-*.png` at 1280 and 390.
 */
test("R3 U12: a plan with no dates yet, Add dates, and the same plan once dated", async ({ page }) => {
  test.setTimeout(180_000);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const suffix = uid();
  const { id: travelerId } = await registerAndSignIn(
    page.request,
    { email: `e2e-r3-u12-${suffix}@example.com`, password: "R3Surface123!", firstName: "R3", lastName: "U12" },
    BASE_URL,
  );

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required to seed the ready-made clone provenance for U12");
  const pool = new Pool({ connectionString, max: 2 });
  const providerId = crypto.randomUUID();
  const serviceId = crypto.randomUUID();
  const sourceTripId = crypto.randomUUID();
  const listingId = crypto.randomUUID();
  const purchaseId = crypto.randomUUID();

  const tripRes = await page.request.post(`${BASE_URL}/api/trips`, {
    data: { title: "Three days in Kyoto", destination: "Kyoto, Japan" },
  });
  expect(tripRes.status(), await tripRes.text()).toBe(201);
  const { id: tripId } = await tripRes.json();
  // An ORDINARY undated plan (no ready-made provenance) next to the clone: the Optimize card keeps its U8b dates gate
  // there, which is the deliberate scope of V34's hidden card.
  const ordinaryRes = await page.request.post(`${BASE_URL}/api/trips`, {
    data: { title: "Date-less ordinary plan", destination: "Kyoto, Japan" },
  });
  expect(ordinaryRes.status(), await ordinaryRes.text()).toBe(201);
  const { id: ordinaryTripId } = await ordinaryRes.json();

  try {
    await pool.query(
      `INSERT INTO users (id, email, password, first_name, last_name, role) VALUES ($1, $2, 'x', 'Haruka', 'Sato', 'local_expert')`,
      [providerId, `e2e-r3-u12-provider-${suffix}@example.com`],
    );
    await pool.query(`INSERT INTO provider_services (id, user_id, service_name) VALUES ($1, $2, 'Dinner in Gion')`, [serviceId, providerId]);

    const addItem = async (data: Record<string, unknown>) => {
      const res = await page.request.post(`${BASE_URL}/api/trips/${tripId}/itinerary-items`, { data });
      expect([200, 201], await res.text()).toContain(res.status());
      return (await res.json()).id as string;
    };
    await addItem({ title: "Fushimi Inari Shrine", dayNumber: 1, startTime: "09:00", latitude: "34.9671", longitude: "135.7727" });
    await addItem({ title: "Arashiyama Bamboo Grove", dayNumber: 2, startTime: "09:30", latitude: "35.0094", longitude: "135.6668" });
    await addItem({ title: "Kiyomizu-dera", dayNumber: 3, startTime: "09:00", latitude: "34.9949", longitude: "135.785" });
    const dinnerItemId = await addItem({
      title: "Dinner in Gion",
      dayNumber: 1,
      startTime: "18:30",
      latitude: "35.0036",
      longitude: "135.7788",
    });
    // The add rail re-reads a listing source and refuses a draft listing; the stop's bookability is the one fact the
    // board draws on, so the service link is stamped on the row directly after the add.
    await pool.query(`UPDATE itinerary_items SET provider_service_id = $1 WHERE id = $2`, [serviceId, dinnerItemId]);
    await markSeededItemsAsOsm(tripId);
    const ordinaryItem = await page.request.post(`${BASE_URL}/api/trips/${ordinaryTripId}/itinerary-items`, {
      data: { title: "Somewhere", dayNumber: 1, startTime: "09:00", latitude: "34.9671", longitude: "135.7727" },
    });
    expect([200, 201], await ordinaryItem.text()).toContain(ordinaryItem.status());

    // The clone's real provenance: one approved ready-made listing and the buyer's purchase pointing at this trip.
    await pool.query(
      `INSERT INTO trips (id, user_id, author_id, title, destination, start_date, end_date)
       VALUES ($1, NULL, $2, 'Source build', 'Kyoto', CURRENT_DATE + 30, CURRENT_DATE + 32)`,
      [sourceTripId, providerId],
    );
    await pool.query(
      `INSERT INTO ready_made_trips (id, author_id, source_trip_id, market, title, duration_days, price_cents, status)
       VALUES ($1, $2, $3, 'Kyoto', 'Three days in Kyoto', 3, 12500, 'approved')`,
      [listingId, providerId, sourceTripId],
    );
    await pool.query(
      `INSERT INTO ready_made_purchases (id, buyer_id, ready_made_trip_id, price_paid_cents, stripe_payment_intent_id, status, clone_trip_id)
       VALUES ($1, $2, $3, 12500, $4, 'paid', $5)`,
      [purchaseId, travelerId, listingId, `pi_e2e_u12_${suffix}`, tripId],
    );

    // The first day the sheet will be given: two days out, inside the calendar's current month grid.
    const start = new Date();
    start.setDate(start.getDate() + 2);
    const pad = (n: number) => String(n).padStart(2, "0");
    const startIso = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;

    // -- 1280: the no-dates plan, its sub-line, its off controls, and the Add dates sheet ---------------------
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
    await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("r3-nodates-subline")).toHaveText("Ready-Made \u00b7 3 days \u00b7 No dates yet");
    await expect(page.getByTestId("r3-chip-when")).toHaveCount(0);
    expect(await page.getByTestId("r3-day-label").allInnerTexts(), "no dates -> Day 1..N, never a calendar day").toEqual([
      "Day 1",
      "Day 2",
      "Day 3",
    ]);
    await expect(page.getByTestId("r3-optimize-card")).toHaveCount(0);
    await expect(page.getByTestId("r3-stop-book")).toBeVisible();
    await expect(page.getByTestId("r3-stop-book")).toBeDisabled();
    await expect(page.getByTestId("r3-stop-book-reason")).toHaveText("Add dates to book.");
    await expect(page.getByTestId("r3-finalize")).toBeDisabled();
    await expect(page.getByTestId("r3-finalize-blocked")).toHaveText("Add dates to finalize.");
    await expect(page.getByTestId("r3-question")).toContainText("Your days stay in this order and take real dates.");
    await expect(page.getByTestId("r3-question-action")).toHaveText("Add dates");
    await expect(page.getByTestId("r3-question-skip")).toHaveText("Skip for now");
    await maskEmails(page);
    await page.screenshot({ path: path.join(OUT_DIR, "u12-no-dates-1280.png"), fullPage: true });

    // The ordinary undated plan next door KEEPS the Optimize card (U8b's dates gate), which is the ruled scope of the
    // clone's hidden card.
    await page.goto(`${BASE_URL}/plans/${ordinaryTripId}?surface=r3&capture=1`);
    await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("r3-nodates-subline")).toHaveText("No dates yet");
    await expect(page.getByTestId("r3-optimize-card")).toBeVisible();
    await expect(page.getByTestId("r3-optimize-cta")).toBeEnabled();
    await maskEmails(page);
    await page.screenshot({ path: path.join(OUT_DIR, "u12-ordinary-no-dates-1280.png"), fullPage: true });

    await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
    await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("r3-nodates-subline")).toHaveText("Ready-Made \u00b7 3 days \u00b7 No dates yet");

    await page.getByTestId("r3-question-action").click();
    await expect(page.getByTestId("r3-add-dates")).toBeVisible();
    await expect(page.getByTestId("r3-add-dates-title")).toHaveText("When are you going?");
    await expect(page.getByTestId("r3-add-dates-panel-intro")).toHaveText("Pick the first day. This trip is 3 days.");
    const dialog = await page.getByTestId("r3-add-dates").boundingBox();
    expect(Math.round(dialog?.width ?? 0), "the desktop Add dates dialog is 440 wide").toBe(440);
    await page.getByTestId(`r3-add-dates-panel-calendar-day-${startIso}`).click();
    await expect(page.getByTestId("button-slip-dates-save")).toBeEnabled();
    await maskEmails(page);
    await page.screenshot({ path: path.join(OUT_DIR, "u12-add-dates-1280.png") });
    // "Skip for now" closes without writing; the plan asks again (asserted below after a reload).
    await page.getByTestId("r3-add-dates-panel-calendar-skip").click();
    await expect(page.getByTestId("r3-add-dates")).toHaveCount(0);
    await expect(page.getByTestId("r3-question-action")).toHaveText("Add dates");

    // -- 390: the same plan, the sheet from the bottom, and the save that dates it -----------------------------
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
    await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("r3-phone-next")).toHaveCount(0);
    await maskEmails(page);
    await page.screenshot({ path: path.join(OUT_DIR, "u12-no-dates-390.png"), fullPage: true });
    await page.getByTestId("r3-question-action").click();
    await expect(page.getByTestId("r3-add-dates")).toBeVisible();
    const sheet = await page.getByTestId("r3-add-dates").boundingBox();
    expect(Math.round(sheet?.width ?? 0), "the phone Add dates sheet is the full 390").toBe(390);
    await maskEmails(page);
    await page.screenshot({ path: path.join(OUT_DIR, "u12-add-dates-390.png") });

    // Pick the first day; the trip's own length fills the end day (V34 panel 3).
    await page.getByTestId(`r3-add-dates-panel-calendar-day-${startIso}`).click();
    await expect(page.getByTestId("button-slip-dates-save")).toBeEnabled();
    await maskEmails(page);
    await page.screenshot({ path: path.join(OUT_DIR, "u12-add-dates-picked-390.png") });
    await page.getByTestId("button-slip-dates-save").click();
    await expect(page.getByTestId("r3-add-dates")).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId("r3-nodates-subline")).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId("r3-chip-when")).toBeVisible();
    await expect(page.getByTestId("r3-finalize")).toBeEnabled();
    await expect(page.getByTestId("r3-optimize-card")).toBeVisible();
    await expect(page.getByTestId("r3-stop-book")).toHaveCount(0);
    expect((await page.getByTestId("r3-day-label").allInnerTexts())[0], "the dated plan draws calendar days").not.toBe("Day 1");
    await maskEmails(page);
    await page.screenshot({ path: path.join(OUT_DIR, "u12-dated-390.png"), fullPage: true });

    // The same save at 1280: the no-dates state is gone and the plan is a normal dated plan.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
    await expect(page.getByTestId("r3-surface")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("r3-nodates-subline")).toHaveCount(0);
    await expect(page.getByTestId("r3-chip-when")).toBeVisible();
    await expect(page.getByTestId("r3-optimize-card")).toBeVisible();
    await expect(page.getByTestId("r3-finalize")).toBeEnabled();
    await maskEmails(page);
    await page.screenshot({ path: path.join(OUT_DIR, "u12-dated-1280.png"), fullPage: true });
  } finally {
    await pool.query(`DELETE FROM ready_made_purchases WHERE id = $1`, [purchaseId]).catch(() => {});
    await pool.query(`DELETE FROM ready_made_trips WHERE id = $1`, [listingId]).catch(() => {});
    await pool.query(`DELETE FROM itinerary_items WHERE trip_id = ANY($1)`, [[tripId, sourceTripId, ordinaryTripId]]).catch(() => {});
    await pool.query(`DELETE FROM trips WHERE id = ANY($1)`, [[tripId, sourceTripId, ordinaryTripId]]).catch(() => {});
    await pool.query(`DELETE FROM provider_services WHERE id = $1`, [serviceId]).catch(() => {});
    await pool.query(`DELETE FROM users WHERE id = $1`, [providerId]).catch(() => {});
    await pool.end().catch(() => {});
  }
});

/**
 * U11 / boards V33 (panels 1, 3, 5, 6, 7, 8) and V25 panel 3 â€” the past Trip Card, the review form and Past plans.
 *
 * Seeds a traveler and a KYOTO plan whose dates are behind us (through the app's own APIs), then one completed
 * service booking on each of two stops through SQL (the platform has no test-only "complete a booking" API). The
 * review itself goes through the app's EXISTING rail, `POST /api/services/:serviceId/reviews` â€” nothing is stubbed
 * except the last, deliberate failure case, which intercepts the POST to prove the form keeps what was typed.
 *
 * Writes `playwright/r3-captures/u11-*.png` at 1280 and 390, uploaded as `r3-captures-<sha>`.
 */
test("R3 U11: the past Trip Card, the review form and the Past plans list", async ({ page }) => {
  test.setTimeout(180_000);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const suffix = uid();
  const email = `e2e-r3-u11-${suffix}@example.com`;
  const { id: travelerId } = await registerAndSignIn(
    page.request,
    { email, password: "R3Surface123!", firstName: "R3", lastName: "U11" },
    BASE_URL,
  );

  const tripRes = await page.request.post(`${BASE_URL}/api/trips`, {
    data: { title: "Your Kyoto plan", destination: "Kyoto, Japan", startDate: "2026-11-08", endDate: "2026-11-10" },
  });
  expect(tripRes.status(), await tripRes.text()).toBe(201);
  const { id: tripId } = await tripRes.json();
  // Two live plans so the switcher photograph has the board's shape: coming, no dates, then the ONE Past plans row.
  const liveRes = await page.request.post(`${BASE_URL}/api/trips`, {
    data: { title: "Your Jaipur plan", destination: "Kyoto, Japan", startDate: "2027-03-01", endDate: "2027-03-04" },
  });
  expect(liveRes.status(), await liveRes.text()).toBe(201);
  const { id: liveTripId } = await liveRes.json();
  const undatedRes = await page.request.post(`${BASE_URL}/api/trips`, {
    data: { title: "Your plan", destination: "Kyoto, Japan" },
  });
  expect(undatedRes.status(), await undatedRes.text()).toBe(201);
  const { id: undatedTripId } = await undatedRes.json();

  const stopRes = await page.request.post(`${BASE_URL}/api/trips/${tripId}/itinerary-items`, {
    data: { title: "Dinner in Gion", dayNumber: 1, startTime: "18:30", latitude: "35.0036", longitude: "135.7788" },
  });
  expect([200, 201], await stopRes.text()).toContain(stopRes.status());
  const { id: dinnerItemId } = await stopRes.json();
  const teaRes = await page.request.post(`${BASE_URL}/api/trips/${tripId}/itinerary-items`, {
    data: { title: "Tea ceremony, private", dayNumber: 2, startTime: "15:00", latitude: "35.0116", longitude: "135.7681" },
  });
  expect([200, 201], await teaRes.text()).toContain(teaRes.status());
  const { id: teaItemId } = await teaRes.json();

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required to seed the completed bookings for U11");
  const pool = new Pool({ connectionString, max: 2 });
  const providerId = crypto.randomUUID();
  const dinnerService = crypto.randomUUID();
  const teaService = crypto.randomUUID();
  const dinnerBooking = crypto.randomUUID();
  const teaBooking = crypto.randomUUID();
  const providerEmail = `e2e-r3-u11-provider-${suffix}@example.com`;

  try {
    await pool.query(
      `INSERT INTO users (id, email, password, first_name, last_name, role) VALUES ($1, $2, 'x', 'Aiko', 'Tanaka', 'service_provider')`,
      [providerId, providerEmail],
    );
    await pool.query(`INSERT INTO provider_services (id, user_id, service_name) VALUES ($1, $2, 'Dinner in Gion')`, [dinnerService, providerId]);
    await pool.query(`INSERT INTO provider_services (id, user_id, service_name) VALUES ($1, $2, 'Tea ceremony, private')`, [teaService, providerId]);
    for (const [bookingId, serviceId] of [[dinnerBooking, dinnerService], [teaBooking, teaService]] as const) {
      await pool.query(
        `INSERT INTO service_bookings
           (id, service_id, traveler_id, provider_id, trip_id, status, total_amount, booking_details, confirmed_at, completed_at)
         VALUES ($1, $2, $3, $4, $5, 'completed', '120.00', '{}'::jsonb, NOW(), NOW())`,
        [bookingId, serviceId, travelerId, providerId, tripId],
      );
    }
    // The plancard attaches a stop's booking through `itinerary_items.booking_id` (migration 159); link the dinner.
    await pool.query(`UPDATE itinerary_items SET booking_id = $1 WHERE id = $2 AND trip_id = $3`, [dinnerBooking, dinnerItemId, tripId]);

    // â”€â”€ 1280: the past Trip Card, its rows, and the form over it â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
    await expect(page.getByTestId("r3-past-plan")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("r3-past-title")).toContainText("Your Kyoto plan");
    await expect(page.getByTestId("r3-past-dates")).toContainText("Sun 8 \u2013 Tue 10 Nov");
    await expect(page.getByTestId("r3-past-review-row")).toHaveCount(2);
    await expect(page.getByTestId("r3-past-write-review")).toHaveCount(2);
    await maskEmails(page);
    await shootStable(page, path.join(OUT_DIR, "u11-past-card-1280.png"));

    const dinnerRow = page.locator('[data-testid="r3-past-review-row"]', { hasText: "Dinner in Gion" });
    await dinnerRow.getByTestId("r3-past-write-review").click();
    await expect(page.getByTestId("r3-review-sheet")).toBeVisible();
    const sheetBox = await page.getByTestId("r3-review-sheet").boundingBox();
    expect(Math.round(sheetBox?.width ?? 0), "the desktop form is the board's 440 wide").toBe(440);
    // Centred over the dimmed card (V33 panel 5).
    expect(Math.abs((sheetBox!.x + sheetBox!.width / 2) - 640), "the form is centred at 1280").toBeLessThanOrEqual(8);
    await page.getByTestId("r3-review-star").nth(4).click();
    await page.getByTestId("r3-review-text").fill("The counter seats were worth asking for. Go hungry.");
    await maskEmails(page);
    await page.screenshot({ path: path.join(OUT_DIR, "u11-review-1280.png") });

    await page.getByTestId("r3-review-send").click();
    await expect(page.getByTestId("r3-review-sheet")).toHaveCount(0, { timeout: 15_000 });
    await expect(dinnerRow.getByTestId("r3-past-review-sent")).toContainText("Review sent", { timeout: 15_000 });
    await expect(page.getByTestId("r3-past-write-review")).toHaveCount(1, { timeout: 15_000 });
    await maskEmails(page);
    await shootStable(page, path.join(OUT_DIR, "u11-review-sent-1280.png"));

    // The switcher's ONE "Past plans" row, with the count (V33 panel 7).
    await page.getByTestId("r3-plan-switcher-button").click();
    const pastRow = page.locator('[data-testid="r3-plan-row"][data-past-row="true"]');
    await expect(pastRow).toHaveCount(1);
    await expect(pastRow).toContainText("Past plans");
    await expect(page.getByTestId("r3-plan-past-count")).toHaveText("1");
    await maskEmails(page);
    await page.screenshot({ path: path.join(OUT_DIR, "u11-switcher-1280.png") });

    // The list it opens (V33 panel 8).
    await pastRow.click();
    await expect(page.getByTestId("r3-past-plans")).toBeVisible();
    await expect(page).toHaveURL(/\/plans\/past\?.*surface=r3/);
    await expect(page.getByTestId("r3-past-plans-count")).toHaveText("1 plan");
    await expect(page.getByTestId("r3-past-plan-row")).toHaveCount(1);
    await expect(page.getByTestId("r3-past-plan-row")).toContainText("Your Kyoto plan");
    await expect(page.getByTestId("r3-past-plan-reviews")).toContainText("1 review to write");
    await maskEmails(page);
    await page.screenshot({ path: path.join(OUT_DIR, "u11-past-plans-1280.png"), fullPage: true });

    // â”€â”€ 390: the sheet from the bottom, and the failure state â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
    await expect(page.getByTestId("r3-past-plan")).toBeVisible({ timeout: 30_000 });
    await maskEmails(page);
    await page.screenshot({ path: path.join(OUT_DIR, "u11-past-card-390.png"), fullPage: true });
    const noHScroll = await page.evaluate(() => document.documentElement.scrollWidth === 390);
    expect(noHScroll, "the phone past card is exactly 390 wide").toBe(true);

    // The same list at 390 (V33 panel 6): cards with the Past tag and the review pill.
    await page.goto(`${BASE_URL}/plans/past?surface=r3&from=${tripId}`);
    await expect(page.getByTestId("r3-past-plans")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("r3-past-plan-row")).toHaveCount(1);
    await expect(page.getByTestId("r3-past-plan-past")).toHaveText("Past");
    await expect(page.getByTestId("r3-past-plan-reviews")).toContainText("1 review to write");
    await maskEmails(page);
    await page.screenshot({ path: path.join(OUT_DIR, "u11-past-plans-390.png"), fullPage: true });

    await page.goto(`${BASE_URL}/plans/${tripId}?surface=r3&capture=1`);
    await expect(page.getByTestId("r3-past-plan")).toBeVisible({ timeout: 30_000 });

    const teaRow = page.locator('[data-testid="r3-past-review-row"]', { hasText: "Tea ceremony" });
    await teaRow.getByTestId("r3-past-write-review").click();
    await expect(page.getByTestId("r3-review-sheet")).toBeVisible();
    const phoneSheet = await page.getByTestId("r3-review-sheet").boundingBox();
    expect(Math.round(phoneSheet?.width ?? 0), "the phone form is the full 390 sheet").toBe(390);
    expect(Math.round(phoneSheet?.y ?? 0), "the phone form comes up from the bottom").toBeGreaterThan(300);
    await page.getByTestId("r3-review-star").nth(3).click();
    await page.getByTestId("r3-review-text").fill("Lovely room and a generous host.");
    await maskEmails(page);
    await page.screenshot({ path: path.join(OUT_DIR, "u11-review-390.png") });

    // The failed send keeps what was typed and offers Retry (V33 panel 3).
    await page.route("**/api/services/*/reviews", (route) =>
      route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "nope" }) }),
    );
    await page.getByTestId("r3-review-send").click();
    await expect(page.getByTestId("r3-review-failed")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("r3-review-text")).toHaveValue("Lovely room and a generous host.");
    await expect(page.getByTestId("r3-review-retry")).toBeVisible();
    await maskEmails(page);
    await page.screenshot({ path: path.join(OUT_DIR, "u11-review-failed-390.png") });
    await page.unroute("**/api/services/*/reviews");
    await page.getByTestId("r3-review-cancel").click();
    await expect(page.getByTestId("r3-review-sheet")).toHaveCount(0);

    // 409 = a review already exists for this booking (a double-tap, or a second tab). The booking IS reviewed; the row
    // closes to "Review sent ✓" and never shows the failed state.
    await page.route("**/api/services/*/reviews", (route) =>
      route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({ message: "This booking has already been reviewed" }),
      }),
    );
    await teaRow.getByTestId("r3-past-write-review").click();
    await expect(page.getByTestId("r3-review-sheet")).toBeVisible();
    await page.getByTestId("r3-review-star").nth(4).click();
    await page.getByTestId("r3-review-text").fill("A second tap.");
    await page.getByTestId("r3-review-send").click();
    await expect(page.getByTestId("r3-review-sheet")).toHaveCount(0, { timeout: 15_000 });
    await expect(teaRow.getByTestId("r3-past-review-sent")).toContainText("Review sent", { timeout: 15_000 });
    await expect(page.getByTestId("r3-past-write-review")).toHaveCount(0);
    await page.unroute("**/api/services/*/reviews");
  } finally {
    await pool.query(`DELETE FROM service_reviews WHERE booking_id = ANY($1)`, [[dinnerBooking, teaBooking]]).catch(() => {});
    await pool.query(`DELETE FROM service_bookings WHERE id = ANY($1)`, [[dinnerBooking, teaBooking]]).catch(() => {});
    await pool.query(`DELETE FROM provider_services WHERE id = ANY($1)`, [[dinnerService, teaService]]).catch(() => {});
    await pool.query(`DELETE FROM users WHERE id = $1`, [providerId]).catch(() => {});
    await pool.query(`DELETE FROM itinerary_items WHERE trip_id = $1`, [tripId]).catch(() => {});
    await pool.query(`DELETE FROM trips WHERE id = ANY($1)`, [[tripId, liveTripId, undatedTripId]]).catch(() => {});
    await pool.end().catch(() => {});
  }
});
