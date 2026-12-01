/**
 * earn-captures.spec.ts — Lane 2 (Experts & Services earn-grammar) visual capture.
 *
 * NOT a behavioral gate. This spec drives the public Experts & Services surfaces at
 * a fixed 1280px desktop viewport (and 375px for mobile nav) and writes full-page
 * PNG screenshots to `playwright/earn-captures/`. The discover-tabs-gate workflow
 * runs it after the behavioral suite and uploads the directory as the CI artifact
 * `earn-captures-<sha>` — the ROOTPREVIEW evidence the lane reviews each phase, so a
 * merge never depends on a hand-run Replit preview.
 *
 * Captures (spec §3.7–3.11 + the FIND HELP nav):
 *   1. /experts?role=local_expert            (Lamp masthead)
 *   2. /experts?role=travel_expert           (Waypoints masthead)
 *   3. /experts?role=event_planner           (Wine masthead — seeds have 0, so this
 *                                              captures the empty state, a real proof)
 *   4. first /experts/:id                    (open-card profile)
 *   5. /s/test-provider-qa                    (storefront money page)
 *   6. /providers                             (Service Providers directory)
 *   7. desktop nav, FIND HELP dropdown open  (leaf icons from NAV_LEAF_ICONS)
 *   8. mobile nav (375px), menu open          (same icon source, mobile sheet)
 *
 * Resilience: captures are evidence, not assertions. Each capture navigates, settles,
 * and screenshots; a navigation hiccup fails only its own capture, and the workflow
 * step is non-blocking (continue-on-error) so the authoritative behavioral gate stays
 * discover-tabs-smoke. All surfaces are public — no auth setup.
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const OUT_DIR = path.join(process.cwd(), "playwright", "earn-captures");
const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 375, height: 812 };

test.beforeAll(() => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
});

/** Navigate + let the API-heavy surfaces settle, tolerating slow networkidle. */
async function settle(page: Page, url: string) {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  // A short beat for card grids / hero images to paint before the shot.
  await page.waitForTimeout(1_200);
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: path.join(OUT_DIR, `${name}.png`), fullPage: true });
}

test.describe("earn-grammar captures", () => {
  test.use({ viewport: DESKTOP });

  for (const role of ["local_expert", "travel_expert", "event_planner"] as const) {
    test(`experts — ${role}`, async ({ page }) => {
      await settle(page, `/experts?role=${role}`);
      await shot(page, `experts-${role}`);
    });
  }

  test("expert detail — first expert", async ({ page, request }) => {
    // Resolve a real expert id from the public API; skip honestly if the seed has none.
    let id: string | null = null;
    try {
      const res = await request.get("/api/experts");
      if (res.ok()) {
        const rows = (await res.json()) as Array<{ id?: string }>;
        id = rows.find((r) => r?.id)?.id ?? null;
      }
    } catch {
      /* fall through to skip */
    }
    test.skip(!id, "no experts in seed data");
    await settle(page, `/experts/${id}`);
    await shot(page, "expert-detail");
  });

  test("storefront — test-provider-qa", async ({ page }) => {
    await settle(page, "/s/test-provider-qa");
    await shot(page, "storefront-test-provider-qa");
  });

  test("providers directory", async ({ page }) => {
    await settle(page, "/providers");
    await shot(page, "providers");
  });

  test("desktop nav — FIND HELP dropdown open", async ({ page }) => {
    await settle(page, "/");
    // The "Experts & Services" (FIND HELP) group trigger opens on hover.
    const trigger = page.getByTestId("button-nav-dropdown-experts-&-services");
    await trigger.waitFor({ state: "visible", timeout: 10_000 });
    await trigger.hover();
    // Wait for the dropdown panel (role=menu) to animate in.
    await page.getByRole("menu").first().waitFor({ state: "visible", timeout: 5_000 }).catch(() => {});
    await page.waitForTimeout(500);
    await shot(page, "nav-desktop-find-help");
  });

  test("mobile nav — menu open", async ({ page }) => {
    await page.setViewportSize(MOBILE);
    await settle(page, "/");
    const menuBtn = page.getByTestId("button-mobile-menu");
    await menuBtn.waitFor({ state: "visible", timeout: 10_000 });
    await menuBtn.click();
    await page.getByRole("dialog").waitFor({ state: "visible", timeout: 5_000 }).catch(() => {});
    await page.waitForTimeout(500);
    await shot(page, "nav-mobile-menu");
  });

  // ── The 0% beta wording (ledger `2026-11-30-zero-platform-commission`), captured for the looks
  //    review: the /earn keep sentence, the Terms fee + commission sections, and the provider
  //    signup Review step (where the keep line is printed).
  const WIDTHS = [
    { width: DESKTOP.width, height: DESKTOP.height, suffix: "1280" },
    { width: MOBILE.width, height: MOBILE.height, suffix: "390" },
  ] as const;

  async function shotBothWidths(page: Page, url: string, name: string) {
    for (const w of WIDTHS) {
      await page.setViewportSize({ width: w.width, height: w.height });
      await settle(page, url);
      await shot(page, `${name}-${w.suffix}`);
    }
  }

  test("earn page — the keep sentence at 0%", async ({ page }) => {
    await settle(page, "/earn");
    await shot(page, "earn-keep-sentence");
  });

  test("terms — platform fees and commission sections, both widths", async ({ page }) => {
    // REVIEW 2: the capture must show Terms v1.2 — the 7.2 third-person wording, the November 30
    // 2026 footer and $10 on all three payout lines — at both widths.
    await shotBothWidths(page, "/terms", "terms");
  });

  test("provider signup — the Review step", async ({ page }) => {
    // The funnel restores an in-progress application from sessionStorage (`DRAFT_KEY` in
    // services-provider.tsx). Seeding step 4 lands the Review step without walking the form: the
    // same state a returning applicant sees, so the shot is the real review screen and its keep line.
    await page.addInitScript(() => {
      sessionStorage.setItem(
        "traveloure_provider_application_draft",
        JSON.stringify({ formData: {}, currentStep: 4, savedAt: new Date().toISOString() }),
      );
    });
    await settle(page, "/become-provider");
    await page.getByText("Review Your Registration").waitFor({ state: "visible", timeout: 10_000 });
    await shot(page, "become-provider-review");
  });

  // ── REVIEW 1 (Nov 30 2026): the seller-side note is gone from the traveler listing panel, and
  //    the earner-facing surfaces (the two waitlist forms and the "Becoming a local expert" help
  //    article) are captured at both widths for the looks review.
  test("waitlist provider form — both widths", async ({ page }) => {
    await shotBothWidths(page, "/waitlist/kyoto#providers", "waitlist-provider");
  });

  test("waitlist expert form — both widths", async ({ page }) => {
    await shotBothWidths(page, "/waitlist/kyoto#experts", "waitlist-expert");
  });

  test("help article — Becoming a local expert, both widths", async ({ page }) => {
    await shotBothWidths(page, "/help/become-a-local-expert", "help-become-a-local-expert");
  });

  test("listing page — the booking panel with no seller note, both widths", async ({ page, request }) => {
    // The note lived on /services/:id. Resolve a real public listing from the public browse read
    // (`GET /api/services`) rather than clicking a storefront card: the storefront's cards are not
    // guaranteed to link straight to a listing, and a capture of the storefront would prove nothing.
    let id: string | null = null;
    try {
      const res = await request.get("/api/services");
      if (res.ok()) {
        const rows = (await res.json()) as Array<{ id?: string }>;
        id = rows.find((r) => r?.id)?.id ?? null;
      }
    } catch {
      /* fall through to skip */
    }
    test.skip(!id, "no public service listing in seed data");
    for (const w of WIDTHS) {
      await page.setViewportSize({ width: w.width, height: w.height });
      await settle(page, `/services/${id}`);
      await shot(page, `listing-${w.suffix}`);
    }
  });
});
