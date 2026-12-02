/**
 * /for-providers — the provider outreach page, and the two doors that point at it
 * (ledger `2026-12-01-for-providers-landing`).
 *
 * F1 the page draws Leon's approved copy: the document title, the eyebrow, the H1, the subhead, all six tool cards in
 *    order, the USD note, and a CTA at the top and the bottom that both go to /become-provider
 * F2 it fits at 390 with zero horizontal overflow (and the cards stack)
 * F3 /providers still renders `ProvidersDirectoryPage` — the directory is NOT the outreach page and was not touched
 * F4 /earn's provider role links to /for-providers (the two surfaces cannot contradict each other)
 * F5 /services with ZERO listings draws the empty state and its provider invitation, which links to /for-providers
 *
 * The screenshots are CI artifacts only: `playwright/for-providers-captures/` is gitignored, so no PNG enters the tree.
 *
 * WORDS COME FROM THE MODULE, never re-typed here: `client/src/lib/for-providers-copy.ts` is the one source, and
 * `for-providers-copy.test.ts` pins the copy rules (no fee number, no city, no banned word).
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import {
  FOR_PROVIDERS_BOTTOM_HEADING,
  FOR_PROVIDERS_CTA,
  FOR_PROVIDERS_CURRENCY_NOTE,
  FOR_PROVIDERS_EYEBROW,
  FOR_PROVIDERS_SUBHEAD,
  FOR_PROVIDERS_TITLE,
  FOR_PROVIDERS_TOOLS,
  SERVICES_PROVIDER_INVITE_CTA,
  SERVICES_PROVIDER_INVITE_LINE,
} from "../../client/src/lib/for-providers-copy";

const BASE = process.env.BASE_URL || "http://localhost:5000";
const OUT = path.resolve("playwright/for-providers-captures");
fs.mkdirSync(OUT, { recursive: true });

async function gotoPainted(page: Page, route: string) {
  await page.goto(`${BASE}${route}`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.waitForFunction(() => document.body.innerText.trim().length >= 40, undefined, { timeout: 60_000 });
  await page.waitForTimeout(400);
}

/** No horizontal scrollbar: the one honest measure of "fits". */
async function noHorizontalOverflow(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
}

test("F1/F2: /for-providers draws the approved copy and fits at both widths", async ({ page }) => {
  test.setTimeout(120_000);

  for (const width of [1280, 390] as const) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await gotoPainted(page, "/for-providers");

    await expect(page).toHaveTitle("For service providers | Traveloure");
    await expect(page.getByTestId("page-for-providers")).toBeVisible();
    await expect(page.getByTestId("for-providers-title")).toHaveText(FOR_PROVIDERS_TITLE);
    await expect(page.getByText(FOR_PROVIDERS_EYEBROW, { exact: true })).toHaveCount(1);
    await expect(page.getByTestId("for-providers-subhead")).toHaveText(FOR_PROVIDERS_SUBHEAD);

    // the six tool cards, in the approved order, each with its own words
    await expect(page.getByTestId("for-providers-tools").locator("article")).toHaveCount(FOR_PROVIDERS_TOOLS.length);
    for (const tool of FOR_PROVIDERS_TOOLS) {
      const card = page.getByTestId(`for-providers-tool-${tool.key}`);
      await expect(card, tool.title).toBeVisible();
      await expect(card.getByRole("heading", { name: tool.title, exact: true })).toHaveCount(1);
      await expect(card).toContainText(tool.body);
    }
    await expect(page.getByTestId("for-providers-currency")).toHaveText(FOR_PROVIDERS_CURRENCY_NOTE);

    // both CTAs: same words, both to the provider application
    const top = page.getByTestId("for-providers-cta-top");
    const bottom = page.getByTestId("for-providers-cta-bottom");
    await expect(top).toHaveAttribute("href", "/become-provider");
    await expect(bottom).toHaveAttribute("href", "/become-provider");
    await expect(top).toContainText(FOR_PROVIDERS_CTA);
    await expect(bottom).toContainText(FOR_PROVIDERS_CTA);
    await expect(page.getByTestId("for-providers-bottom-cta")).toContainText(FOR_PROVIDERS_BOTTOM_HEADING);

    expect(await noHorizontalOverflow(page), `no horizontal overflow at ${width}`).toBe(true);
    await page.screenshot({ path: path.join(OUT, `for-providers-${width}.png`), fullPage: width === 1280 });
    console.log(
      `[for-providers:${width}] h1=ok tools=${FOR_PROVIDERS_TOOLS.length} ctas=2 overflow=${await noHorizontalOverflow(page) ? "none" : "YES"}`,
    );
  }
});

test("F2b: the tool cards stack to one column at 390", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoPainted(page, "/for-providers");
  const columns = await page.getByTestId("for-providers-tools").evaluate((el) => getComputedStyle(el).gridTemplateColumns);
  // `display: block` reports `none`, and "none".split(" ") is ONE token — which would let this test pass with no grid at
  // all. Refuse that first, then count the columns.
  expect(columns, "the tool strip is a real CSS grid, not a block").not.toBe("none");
  expect(columns.split(" ").length, `one column at 390 (got ${columns})`).toBe(1);
});

test("F3: /providers still renders the directory page, not the new page", async ({ page }) => {
  test.setTimeout(90_000);
  await gotoPainted(page, "/providers");
  await expect(page.getByTestId("page-providers-directory")).toBeVisible();
  await expect(page.getByTestId("page-for-providers")).toHaveCount(0);
});

test("F4: /earn's provider role links to /for-providers", async ({ page }) => {
  test.setTimeout(90_000);
  await gotoPainted(page, "/earn?role=service_provider");
  const link = page.getByTestId("earn-for-providers");
  await expect(link).toBeVisible({ timeout: 30_000 });
  await expect(link).toHaveAttribute("href", "/for-providers");
});

test("F5: /services with zero listings invites providers, and the link opens the page", async ({ page }) => {
  test.setTimeout(120_000);
  // The listings read is the ONLY thing stubbed — an honest empty result, not a broken request.
  await page.route(/\/api\/discover\?/, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ services: [], total: 0, suggestion: null }) }),
  );

  for (const width of [1280, 390] as const) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await gotoPainted(page, "/services");

    await expect(page.getByTestId("services-no-results")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("services-provider-invite")).toBeVisible();
    await expect(page.getByTestId("services-provider-invite-line")).toHaveText(SERVICES_PROVIDER_INVITE_LINE);
    const link = page.getByTestId("services-for-providers-link");
    await expect(link).toHaveText(SERVICES_PROVIDER_INVITE_CTA);
    await expect(link).toHaveAttribute("href", "/for-providers");
    expect(await noHorizontalOverflow(page), `no horizontal overflow at ${width}`).toBe(true);
    // The empty state ITSELF is the subject: a viewport shot puts the invitation under the fold at both widths.
    await page.getByTestId("services-no-results").scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.getByTestId("services-no-results").screenshot({ path: path.join(OUT, `services-empty-${width}.png`) });
    console.log(`[services-empty:${width}] invite=ok link=/for-providers overflow=${await noHorizontalOverflow(page) ? "none" : "YES"}`);
  }
});

test("F5b: an active search or filter hides the provider invitation (an empty result they narrowed is not an empty catalog)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.route(/\/api\/discover\?/, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ services: [], total: 0, suggestion: null }) }),
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await gotoPainted(page, "/services");

  // Baseline: the honest empty catalog is what earns the invitation.
  await expect(page.getByTestId("services-no-results")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("services-provider-invite")).toBeVisible();

  // A mistyped SEARCH still renders "no services found" — and must NOT pitch a provider page there.
  await page.getByTestId("input-search").fill("zzzz no such service");
  await expect(page.getByTestId("services-provider-invite")).toHaveCount(0);
  await expect(page.getByTestId("services-no-results")).toBeVisible();
  console.log("[services-empty:filters] search=zzzz → invite hidden");

  // An ACTIVE FILTER (a location the traveler chose) is the same case, not a different one.
  await page.getByTestId("input-search").fill("");
  await page.getByTestId("input-location").fill("Kyoto");
  await expect(page.getByTestId("services-provider-invite")).toHaveCount(0);
  await expect(page.getByTestId("services-no-results")).toBeVisible();
  console.log("[services-empty:filters] location=Kyoto → invite hidden");

  // Clearing both brings the invitation back: the gate follows the traveler's own narrowing, not a sticky flag.
  await page.getByTestId("input-location").fill("");
  await expect(page.getByTestId("services-provider-invite")).toBeVisible({ timeout: 30_000 });
  console.log("[services-empty:filters] cleared → invite back");

  // A chosen SERVICE TYPE is the same case as a filter (and is gated at the call site, never folded into
  // `hasActiveFilters` — that predicate also drives Clear-filters, which must not change).
  await page.getByTestId("service-type-filter-concierge").click();
  await expect(page.getByTestId("services-provider-invite")).toHaveCount(0);
  await expect(page.getByTestId("services-no-results")).toBeVisible();
  console.log("[services-empty:filters] serviceType=concierge → invite hidden");

  await page.getByTestId("service-type-filter-all").click();
  await expect(page.getByTestId("services-provider-invite")).toBeVisible({ timeout: 30_000 });
  console.log("[services-empty:filters] serviceType=all → invite back");
});
