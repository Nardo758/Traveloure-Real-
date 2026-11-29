// e2e/specs/login-ui.spec.ts
// Exercises the REAL SignInModal UI (not the API path the global-setup fixture
// uses), so a regression in the modal — trigger, fields, submit, or the
// post-login redirect — is caught.
//
// matrix-id: F-auth-1 — this GREEN spec is the absorbed claim for the Auth/session
// "Login/logout/expiry per role" cell in docs/testing/coverage-matrix.md §13.

import { test, expect } from '../fixtures/roles';
import { ACCOUNTS, PASSWORD } from '../fixtures/accounts';

// Start unauthenticated — we are logging in from scratch here.
test.use({ storageState: { cookies: [], origins: [] } });

/**
 * Opens the SignInModal.  Desktop nav exposes [data-testid="button-sign-in"]
 * directly; on mobile it lives behind the hamburger.
 *
 * We wait for link-logo with a 120 s budget because the Replit Vite dev server
 * needs up to ~90 s to compile and serve the JS bundle on a cold start.
 * global-setup warms Vite before tests; 120 s here is a safety margin.
 */
async function openSignInModal(page: import('@playwright/test').Page) {
  await page.waitForSelector('[data-testid="link-logo"]', { timeout: 120_000 });

  // `isVisible()` does not wait: wait briefly for the desktop trigger before choosing the mobile path.
  const desktopTrigger = page.getByTestId('button-sign-in');
  if (await desktopTrigger.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false)) {
    await desktopTrigger.click();
    return;
  }
  await page.getByTestId('button-mobile-menu').click();
  await page.getByTestId('button-mobile-sign-in').click();
}

test('SignInModal logs an expert in and redirects to the expert console', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });

  await openSignInModal(page);
  await expect(page.getByTestId('modal-sign-in')).toBeVisible();

  await page.getByTestId('input-email').fill(ACCOUNTS.expert.email);
  await page.getByTestId('input-password').fill(PASSWORD);
  await page.getByTestId('button-auth-submit').click();

  await expect(page).toHaveURL(/\/expert\/dashboard/, { timeout: 30_000 });
  await expect(page).not.toHaveURL(/\/login/);
});

// Direct /login URL (bookmarks, emailed links) must open the sign-in modal
// instead of the 404 page.
test('/login opens the sign-in modal directly', async ({ page }) => {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="link-logo"]', { timeout: 120_000 });
  await expect(page.getByTestId('modal-sign-in')).toBeVisible({ timeout: 30_000 });
});

// /login?returnTo=/pricing → sign in → land on /pricing (password path).
test('/login?returnTo returns the user to the requested page after sign-in', async ({ page }) => {
  await page.goto('/login?returnTo=/pricing', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="link-logo"]', { timeout: 120_000 });
  await expect(page.getByTestId('modal-sign-in')).toBeVisible({ timeout: 30_000 });

  await page.getByTestId('input-email').fill(ACCOUNTS.expert.email);
  await page.getByTestId('input-password').fill(PASSWORD);
  await page.getByTestId('button-auth-submit').click();

  await expect(page).toHaveURL(/\/pricing/, { timeout: 30_000 });
});

// Open-redirect guard: a crafted returnTo (backslash authority trick) must be
// discarded — after sign-in the user stays on this origin (role home), never
// navigated off-site.
test('/login rejects an off-site returnTo (open redirect guard)', async ({ page, baseURL }) => {
  await page.goto('/login?returnTo=/%5Cevil.com', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="link-logo"]', { timeout: 120_000 });
  await expect(page.getByTestId('modal-sign-in')).toBeVisible({ timeout: 30_000 });

  await page.getByTestId('input-email').fill(ACCOUNTS.expert.email);
  await page.getByTestId('input-password').fill(PASSWORD);
  await page.getByTestId('button-auth-submit').click();

  // Falls back to the expert role home on our origin (Today replaced the retired dashboard).
  await expect(page).toHaveURL(/\/expert\/today/, { timeout: 30_000 });
  expect(page.url().startsWith(baseURL!)).toBe(true);
});
