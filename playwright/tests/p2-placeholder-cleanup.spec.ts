/**
 * P2 placeholder cleanup — the five audit rows, plus the expert-settings leaderboard tab.
 *
 * Proves the removals (no expert Leaderboard tab/card, no Leaderboard Visibility settings tab,
 * no Security & Backup panel) and the kept/renamed empty states (`No active services for …`,
 * `Not recorded`, `None yet`). `/admin/users` is masked before every capture.
 *
 * After-captures go to shots/p2-placeholder-cleanup/ in the pack when `P2_CAPTURE_DIR` is set;
 * otherwise they land in `playwright/p2-placeholder-cleanup/` for CI (not uploaded).
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { loginAs } from "../utils/auth";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:5000";
const OUT = process.env.P2_CAPTURE_DIR
  ? path.resolve(process.env.P2_CAPTURE_DIR)
  : path.resolve("playwright/p2-placeholder-cleanup");

/** No emails in PR images: any element showing an address is replaced by a same-size grey bar. */
async function maskEmails(page: Page): Promise<void> {
  await page.evaluate(() => {
    const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      const own = Array.from(el.childNodes).some(
        (n) => n.nodeType === Node.TEXT_NODE && EMAIL.test(n.textContent || ""),
      );
      if (!own) continue;
      const box = el as HTMLElement;
      box.style.color = "transparent";
      box.style.background = "#d1d5db";
      box.style.borderRadius = "3px";
    }
  });
}

async function shot(page: Page, name: string): Promise<void> {
  fs.mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, `after-${name}.png`), fullPage: true });
}

/**
 * The three empty states are SEEDED for this spec, not left to whatever the database happens to hold: one provider
 * with no active services, one user with a null sign-up source and an empty waitlist. Every UI assertion below then
 * runs unconditionally — a missing string fails the run instead of silently skipping the probe.
 */
const NO_ACTIVE_PROVIDER = {
  id: "p2-provider-no-active",
  userId: "p2-provider-user",
  businessName: "P2 Placeholder Provider",
  businessType: "Sole Proprietorship",
  offeringTypeKey: null,
  country: "Japan",
  address: "Kyoto",
  serviceOffers: [],
  description: "",
  hasInsurance: null,
  hasLicense: null,
  createdAt: "2026-11-01T00:00:00.000Z",
  user: { id: "p2-provider-user", name: "P2 Provider", email: "p2-provider@example.test", profileImageUrl: null },
  services: [],
  totalBookings: 0,
  totalRevenue: 0,
  activeServices: 0,
  stripeAccountId: null,
  stripeAccountStatus: null,
  canReceivePayments: false,
  reminderCooldownEndsAt: null,
};

const NO_SOURCE_USER = {
  id: "p2-user-no-source",
  name: "P2 No Source",
  email: "p2-user@example.test",
  role: "user",
  status: "active",
  joined: "Dec 1, 2026",
  signupSource: null,
  isTest: false,
  trips: 0,
  spent: "$0",
};

const EMPTY_WAITLIST = {
  marketSlug: null,
  referrers: [],
  travelers: { total: 0, consented: 0, byTripType: [], bySource: [] },
  providers: { total: 0, consented: 0, byServiceType: [] },
  qaExcluded: 0,
  byMarket: [],
};

async function seedEmptyStates(page: Page): Promise<void> {
  await page.route(/\/api\/admin\/platform-service-providers(?:\?.*)?$/, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([NO_ACTIVE_PROVIDER]) }),
  );
  await page.route(/\/api\/admin\/users(?:\?.*)?$/, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ users: [NO_SOURCE_USER], total: 1, stats: { active: 1, suspended: 0, newToday: 0 }, page: 1, limit: 20 }),
    }),
  );
  await page.route(/\/api\/admin\/waitlist(?:\?.*)?$/, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(EMPTY_WAITLIST) }),
  );
  await page.route("**/api/admin/waitlist/entries*", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ rows: [] }) }),
  );
}

test.describe("admin P2 pages", () => {
  test.beforeEach(async ({ page }) => {
    await seedEmptyStates(page);
    await loginAs(page, "ci-admin@traveloure.test", "CITestAdmin!99");
  });

  test("removed panels and the kept/named empty states", async ({ page }) => {
    expect(fs.readFileSync("client/src/pages/admin/providers.tsx", "utf8")).toContain("No active services for {provider.businessName}");
    expect(fs.readFileSync("client/src/pages/admin/users.tsx", "utf8")).toContain("\"Not recorded\"");
    expect(fs.readFileSync("client/src/pages/admin/waitlist.tsx", "utf8")).toContain("None yet");
    await page.goto(`${BASE_URL}/admin/system`, { waitUntil: "networkidle" });
    await expect(page.getByText("Security & Backup")).toHaveCount(0);
    await expect(page.getByText("Infrastructure monitoring is coming soon")).toHaveCount(0);
    await shot(page, "admin-system-1280");
    await page.setViewportSize({ width: 390, height: 844 });
    await shot(page, "admin-system-390");

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${BASE_URL}/admin/providers`, { waitUntil: "networkidle" });
    await expect(page.getByText(/No active services for/).first()).toBeVisible();
    await shot(page, "admin-providers-1280");
    await page.setViewportSize({ width: 390, height: 844 });
    await shot(page, "admin-providers-390");

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${BASE_URL}/admin/users`, { waitUntil: "networkidle" });
    await expect(page.getByTestId(`text-signup-source-${NO_SOURCE_USER.id}`)).toHaveText("Not recorded");
    await maskEmails(page);
    await shot(page, "admin-users-1280");
    await page.setViewportSize({ width: 390, height: 844 });
    await maskEmails(page);
    await shot(page, "admin-users-390");

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${BASE_URL}/admin/waitlist`, { waitUntil: "networkidle" });
    await expect(page.getByText("None yet").first()).toBeVisible();
    await shot(page, "admin-waitlist-1280");
    await page.setViewportSize({ width: 390, height: 844 });
    await shot(page, "admin-waitlist-390");
  });
});

test.describe("expert leaderboard removal", () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, "ci-expert@traveloure.test", "CITestExpert!99");
  });

  test("no Leaderboard tab/card and no Leaderboard Visibility settings tab", async ({ page }) => {
    await page.goto(`${BASE_URL}/expert/leaderboard`, { waitUntil: "networkidle" });
    await expect(page.getByText("Leaderboard Coming Soon")).toHaveCount(0);
    await expect(page.getByTestId("tab-leaderboard")).toHaveCount(0);
    await shot(page, "expert-leaderboard-1280");
    await page.setViewportSize({ width: 390, height: 844 });
    await shot(page, "expert-leaderboard-390");

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${BASE_URL}/expert/settings`, { waitUntil: "networkidle" });
    await expect(page.getByRole("tab", { name: /Leaderboard/i })).toHaveCount(0);
    await expect(page.getByText("Leaderboard Visibility")).toHaveCount(0);
    await expect(page.getByTestId("toggle-leaderboard")).toHaveCount(0);
    await shot(page, "expert-settings-1280");
    await page.setViewportSize({ width: 390, height: 844 });
    await shot(page, "expert-settings-390");
  });
});
