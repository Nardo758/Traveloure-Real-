/**
 * flows.ts — best-effort UI flows shared by the supply specs (application,
 * admin approval, listing creation via ServiceForm). Written from the real
 * page source (data-testid greps against client/src on 2026-09-25); a step
 * whose selector has drifted is the spec's own job to catch and file as a
 * finding, not to silently skip.
 *
 * Every helper here returns only after CONFIRMING the effect it was called for — the action's own
 * server response (`actAndAwait`), or the element it needs (`appears`) — never on a timer (ledger
 * `2026-09-27-e2e-helpers-confirm-effect`). `true` means the server said yes; `false` means it did
 * not, or the request was never sent.
 */
import type { Page } from '@playwright/test';
import { q } from './db';
import { fileFinding } from './findings';
import { testid, fillIfVisible, clickIfVisible, checkIfVisible, appears, actAndAwait, ok2xx, LIST_LOAD_MS } from './ui';
import { pickPlanDates } from '../../../playwright/tests/_plan-dates-calendar';

export async function selectByTrigger(page: Page, triggerTestId: string, optionText?: string): Promise<void> {
  await testid(page, triggerTestId).click();
  const options = page.getByRole('option');
  if (!(await appears(options.first()))) return;
  if (optionText) {
    const match = page.getByRole('option', { name: optionText, exact: false });
    if ((await match.count()) > 0) { // count-ok: the option list has rendered (awaited above)
      await match.first().click();
      return;
    }
  }
  await options.first().click();
}

/** services-provider.tsx application: 5 steps, `button-next-step` then `button-submit`. */
export async function applyAsProvider(
  page: Page,
  opts: { businessName: string; categoryKey: string; email: string; city?: string; country?: string; handle?: string },
): Promise<boolean> {
  await page.goto('/become-provider');
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});

  // Step 1: Business Info
  await fillIfVisible(page, 'input-business-name', opts.businessName);
  await selectByTrigger(page, 'select-business-type');
  await fillIfVisible(page, 'input-email', opts.email);
  await fillIfVisible(page, 'input-phone', '+81-3-0000-0000');
  await testid(page, 'button-next-step').click();

  // Step 2: Service Categories
  await clickIfVisible(page, `button-category-${opts.categoryKey}`);
  await fillIfVisible(page, 'textarea-description', `${opts.businessName} — e2e supply-demand fixture.`);
  await testid(page, 'button-next-step').click();

  // Step 3: Location & Details
  await fillIfVisible(page, 'input-address', '1 Kyoto Fixture Street');
  await fillIfVisible(page, 'input-city', opts.city ?? 'Kyoto');
  await fillIfVisible(page, 'input-country', opts.country ?? 'Japan');
  await clickIfVisible(page, 'radio-insurance-yes');
  await clickIfVisible(page, 'radio-license-yes');
  await testid(page, 'button-next-step').click();

  // Step 4: Review + terms
  await checkIfVisible(page, 'checkbox-terms');
  await testid(page, 'button-next-step').click();

  // Step 5: handle claim (optional)
  if (opts.handle) {
    await fillIfVisible(page, 'input-public-handle', opts.handle);
  }
  // The application exists only if the server accepted it.
  const status = await actAndAwait(page, () => testid(page, 'button-submit').click(), {
    method: 'POST',
    path: /^\/api\/provider-application$/,
  });
  return ok2xx(status);
}

/** travel-experts.tsx application: multi-step, ends at `button-submit` (step-handle-claim before it). */
const KNOWLEDGE_PROOF_WORD_BANK = [
  'Head to the small izakaya two streets back from the main shrine gate rather than the row of ' +
    'tourist restaurants right outside it — the queue looks longer everywhere else, but locals ' +
    'know this one turns tables fast and the grilled skewers come off the same charcoal the famous ' +
    'place next door uses, at half the price and none of the photo-taking crowd blocking the counter.',
  'Almost every first-time visitor tries to cram the whole old town into one morning and misses ' +
    'that most shops and the best small museum stay shut until mid-morning — the local move is to ' +
    'start at the hillside overlook at opening time for empty photos, then come back down once the ' +
    'street actually wakes up, rather than arriving early to streets that are still closed.',
  'Two blocks past where the guidebook map stops there is a covered arcade of family-run shops that ' +
    'never shows up in any write-up because it has no single "must-see" anchor — it rewards someone ' +
    'willing to browse slowly, is best for a traveler who already did the highlights and wants a ' +
    'quieter afternoon, and is exactly the kind of place a guidebook photo cannot really capture.',
];

/**
 * travel-experts.tsx: LOCAL EXPERT branch only (`?type=local_expert` — the S2 fixture is
 * explicitly "Expert E, Kyoto local"), 7 gated steps (`canProceed()`'s `isLocalExpert` switch).
 * Fills EXACTLY what each step's own gate requires — not a blind sweep of every field on the
 * page — then advances with `button-next-step`, checking the gate is actually satisfied before
 * each click so a missed field fails fast with a clear step number rather than hanging on
 * `button-next-step` staying disabled for the rest of the test's timeout budget.
 */
export async function applyAsExpert(
  page: Page,
  opts: { firstName: string; lastName: string; email: string; city?: string; country?: string; handle?: string },
): Promise<{ reachedFinalStep: boolean; stoppedAtStep?: number }> {
  const city = opts.city ?? 'Kyoto';
  await page.goto(`/become-expert?type=local_expert&city=${encodeURIComponent(city)}`);
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});

  const nextBtn = testid(page, 'button-next-step');
  const advance = async (): Promise<boolean> => {
    if (!(await appears(nextBtn))) return false;
    if (await nextBtn.isDisabled().catch(() => false)) return false;
    await nextBtn.click().catch(() => {});
    return true; // the next step's own fields are probed with appears() before they are filled
  };

  // Step 1 — First/last name, email, phone.
  await fillIfVisible(page, 'input-first-name', opts.firstName);
  await fillIfVisible(page, 'input-last-name', opts.lastName);
  await fillIfVisible(page, 'input-email', opts.email);
  await fillIfVisible(page, 'input-phone', '+81-3-0000-0001');
  if (!(await advance())) return { reachedFinalStep: false, stoppedAtStep: 1 };

  // Step 2 — City, locality proof, languages, neighborhood claim (only if the catalog has rows).
  await fillIfVisible(page, 'input-local-city', city);
  await clickIfVisible(page, 'button-locality-born_raised');
  await clickIfVisible(page, 'badge-language-english');
  // The neighborhood options arrive from a debounced fetch keyed on the city text — wait for them
  // to render rather than counting once after a fixed delay (none rendering = the city has none).
  const anyNeighborhood = page.locator('[data-testid^="badge-neighborhood-"]');
  if (await appears(anyNeighborhood.first())) {
    await anyNeighborhood.first().click({ timeout: 3000 }).catch(() => {});
    await checkIfVisible(page, 'checkbox-neighborhood-consent');
  }
  if (!(await advance())) return { reachedFinalStep: false, stoppedAtStep: 2 };

  // Step 3 — Knowledge proof, 3 fixed questions, 50+ words each.
  for (let i = 0; i < KNOWLEDGE_PROOF_WORD_BANK.length; i++) {
    await fillIfVisible(page, `textarea-knowledge-proof-${i}`, KNOWLEDGE_PROOF_WORD_BANK[i]);
  }
  if (!(await advance())) return { reachedFinalStep: false, stoppedAtStep: 3 };

  // Step 4 — At least one local specialty (knowledge area).
  const anySpecialty = page.locator('[data-testid^="button-local-specialty-"]');
  if (await appears(anySpecialty.first())) {
    await anySpecialty.first().click({ timeout: 3000 }).catch(() => {});
  }
  if (!(await advance())) return { reachedFinalStep: false, stoppedAtStep: 4 };

  // Step 5 — At least one selected service/offering.
  const anyService = page.locator('[data-testid^="badge-service-"]');
  if (await appears(anyService.first())) {
    await anyService.first().click({ timeout: 3000 }).catch(() => {});
  }
  if (!(await advance())) return { reachedFinalStep: false, stoppedAtStep: 5 };

  // Step 6 — Availability, response time, hourly rate.
  await selectByTrigger(page, 'select-availability');
  await selectByTrigger(page, 'select-response-time');
  await fillIfVisible(page, 'input-hourly-rate', '40');
  if (!(await advance())) return { reachedFinalStep: false, stoppedAtStep: 6 };

  // Step 7 — Terms, then the optional handle-claim step, then submit.
  await checkIfVisible(page, 'checkbox-terms');
  await advance(); // -> handle-claim step, if the wizard renders one as a separate step

  if (opts.handle) {
    await fillIfVisible(page, 'input-public-handle', opts.handle);
  }

  const submitBtn = testid(page, 'button-submit');
  if (!(await appears(submitBtn))) {
    return { reachedFinalStep: false, stoppedAtStep: 7 };
  }
  // The application exists only if the server accepted it.
  const status = await actAndAwait(page, () => submitBtn.click({ timeout: 3000 }), {
    method: 'POST',
    path: /^\/api\/expert-application$/,
  });
  return ok2xx(status) ? { reachedFinalStep: true } : { reachedFinalStep: false, stoppedAtStep: 7 };
}

/** /admin/providers → Applications tab → approve by matching business name text within a card. */
export async function adminApproveProviderApplication(page: Page, businessName: string): Promise<boolean> {
  await page.goto('/admin/providers');
  await testid(page, 'button-tab-applications').click().catch(() => {});
  // The list is an async query: wait for THIS application's card, never a fixed sleep + one count.
  const card = page.locator('[data-testid^="card-application-"]', { hasText: businessName });
  if (!(await appears(card.first(), LIST_LOAD_MS))) return false;

  page.once('dialog', (d) => d.accept('e2e supply-demand fixture: admin override, verifications not completed (Stripe stubbed).'));
  const approveBtn = card.first().locator('[data-testid^="button-approve-"]');
  const status = await actAndAwait(page, () => approveBtn.click(), {
    method: 'PATCH',
    path: /^\/api\/admin\/provider-applications\/[^/]+\/status$/,
  });
  return ok2xx(status);
}

/**
 * A local expert cannot be approved until the city bank is signed off and the applicant has a
 * qualifying pass (ledger `2026-10-21-city-knowledge-test`). These specs approve a Kyoto applicant
 * so a later journey can hire them; they do not sit the 20-item exam. Sign-off goes through the
 * admin route. The pass row is a harness write, the same class as the identity seed: the committed
 * Kyoto file stays unverified, and this database row is what lets Approve enable.
 */
async function seedQualifyingCityKnowledgePass(page: Page, email: string): Promise<void> {
  const listed = await page.request.get('/api/admin/expert-applications');
  if (!listed.ok()) return;
  const forms: unknown = await listed.json().catch(() => null);
  if (!Array.isArray(forms)) return;
  const form = forms.find((row) => {
    const candidate = row as { email?: string; expertType?: string };
    return typeof candidate.email === 'string' && candidate.email.toLowerCase() === email.toLowerCase()
      && candidate.expertType === 'local_expert';
  }) as { id?: string; userId?: string; cityKnowledge?: { cityKey?: string | null } } | undefined;
  const cityKey = form?.cityKnowledge?.cityKey;
  if (!form?.id || !form.userId || !cityKey) return;

  const signed = await page.request.post(`/api/admin/city-knowledge/${cityKey}/sign-off`);
  if (!signed.ok()) return;
  const banks = await q<{ signed_off_hash: string | null }>(
    `SELECT signed_off_hash FROM city_knowledge_banks WHERE city_key = $1`,
    [cityKey],
  );
  const hash = banks[0]?.signed_off_hash;
  if (!hash) return;
  const already = await q(
    `SELECT id FROM city_knowledge_attempts
      WHERE application_id = $1 AND outcome = 'pass' AND attention_flag IS NOT TRUE
        AND result->>'bankContentHash' = $2
      LIMIT 1`,
    [form.id, hash],
  );
  if (already.length > 0) return;

  const result = {
    bankContentHash: hash,
    scoresComplete: true,
    numericPass: true,
    percents: { partA: 100, b1: 100, b2: 100 },
    partB: 100,
    overall: 100,
    topics: [],
    attentionReasons: [],
    partA: { correct: 20, drawn: 20 },
    briefs: [],
    answers: [],
  };
  // $2 cannot appear both as the inserted application id and inside the attempt-number
  // subquery: Postgres reports "inconsistent types deduced for parameter $2" and the
  // serial suite stops before Approve.
  const next = await q<{ n: number | string }>(
    `SELECT COALESCE(MAX(attempt_number), 0) + 1 AS n
       FROM city_knowledge_attempts WHERE application_id = $1`,
    [form.id],
  );
  const attemptNumber = Number(next[0]?.n ?? 1);
  await q(
    `INSERT INTO city_knowledge_attempts
       (id, user_id, application_id, city_key, attempt_number, status, outcome, result, attention_flag, scored_at, submitted_at)
     VALUES (gen_random_uuid()::text, $1, $2, $3, $4, 'scored', 'pass', $5::jsonb, false, NOW(), NOW())`,
    [form.userId, form.id, cityKey, attemptNumber, JSON.stringify(result)],
  );
  fileFinding({
    id: `city-knowledge-pass-seed-${form.id}`,
    journey: 'harness',
    step: 'admin-approve-expert:city-knowledge-pass',
    class: 'SPEC_DIVERGENCE',
    severity: 'P3',
    known: '2026-10-21-city-knowledge-test',
    title: 'seeded step: a qualifying city-knowledge pass so a local-expert application can be approved',
    expected: 'Approve stays disabled until the bank is signed off and the applicant has a qualifying pass',
    actual:
      `POST /api/admin/city-knowledge/${cityKey}/sign-off, then INSERT city_knowledge_attempts ` +
      `(outcome=pass, attention_flag=false, result.bankContentHash=${hash}) for application ${form.id}. ` +
      'The sitting itself is not this harness\'s subject. The Kyoto file in the repo stays unverified.',
    where: 'e2e/supply-demand/lib/flows.ts seedQualifyingCityKnowledgePass',
    behavioural: true,
  });
}

/** /admin/experts → Applications tab → approve by matching applicant name/email text. */
export async function adminApproveExpertApplication(page: Page, matchText: string): Promise<boolean> {
  await seedQualifyingCityKnowledgePass(page, matchText);
  await page.goto('/admin/experts');
  await testid(page, 'button-tab-applications').click().catch(() => {});
  const card = page.locator('[data-testid^="card-application-"]', { hasText: matchText });
  // "applications" is already the page's default tab (admin/experts.tsx useState default), and
  // the card DOES render the email (app.email at line ~406) — a prior "not found" reading was a
  // pure RACE: the list is an async useQuery that resolves after navigation, and a flat 500ms
  // sleep after page.goto does not reliably outlast that fetch under load. Poll instead of
  // guessing a fixed delay, matching every other admin-list lookup in this harness.
  if (!(await appears(card.first(), LIST_LOAD_MS))) return false;
  // admin/experts.tsx's Approve handler opens a window.prompt() override-reason dialog
  // whenever identity verification is incomplete (always true here, HELD:stripe) — same
  // pattern as adminApproveProviderApplication. Missing this handler is exactly why an
  // earlier run's "approve" click silently did nothing (the unhandled prompt auto-dismissed,
  // cancelling the mutation) while reporting success.
  page.once('dialog', (d) => d.accept('e2e supply-demand fixture: admin override, verifications not completed (Stripe stubbed).'));
  const approveBtn = card.first().locator('[data-testid^="button-approve-"]');
  const status = await actAndAwait(page, () => approveBtn.click(), {
    method: 'PATCH',
    path: /^\/api\/admin\/expert-applications\/[^/]+\/status$/,
  });
  return ok2xx(status);
}

/** /admin/providers → Platform tab → "Mark Verified" (background check) for a provider row matching businessName. */
export async function adminMarkProviderVerified(page: Page, businessName: string): Promise<boolean> {
  await page.goto('/admin/providers');
  await testid(page, 'button-tab-platform').click().catch(() => {});
  const card = page.locator('[data-testid^="card-provider-"]', { hasText: businessName });
  if (!(await appears(card.first(), LIST_LOAD_MS))) return false;
  const verifyBtn = card.first().locator('[data-testid^="button-verify-"]');
  if (!(await appears(verifyBtn.first()))) return false;
  const status = await actAndAwait(page, () => verifyBtn.first().click(), {
    method: 'PATCH',
    path: /^\/api\/admin\/users\/[^/]+\/verification$/,
  });
  return ok2xx(status);
}

/**
 * Open /admin/service-approvals and resolve the pending card for `titleMatch` from the
 * queue's OWN response — never from a fixed sleep (ledger 2026-09-27-s1-approval-queue-load-race).
 *
 * The page renders a Skeleton while `GET /api/admin/provider-services/pending` is in flight,
 * and that request only starts after the SPA has booted and resolved the session. The old
 * helpers slept 500 ms after `goto` and counted cards ONCE, so on a slow runner they counted
 * the skeleton and reported "no pending card" for a listing that was in the queue (PR #1114,
 * run 36289311438: providerC's screenshot shows the skeleton; its listing read "In review").
 *
 * Now: wait for that GET, find the row by title in the body the page itself renders from,
 * then wait for THAT row's card (by id, not `.first()` over a text match). null means the
 * queue answered and the listing is genuinely not in it — the only case that should fail.
 */
async function openPendingServiceCard(page: Page, titleMatch: string) {
  const pendingResponse = page
    .waitForResponse(
      (r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/admin/provider-services/pending',
      { timeout: 30_000 },
    )
    .catch(() => null);
  await page.goto('/admin/service-approvals');
  const resp = await pendingResponse;
  if (!resp || !resp.ok()) return null;
  const rows: unknown = await resp.json().catch(() => null);
  if (!Array.isArray(rows)) return null;
  const row = rows.find((r: any) => typeof r?.title === 'string' && r.title.includes(titleMatch));
  if (!row?.id) return null;
  const card = page.locator(`[data-testid="pending-service-${row.id}"]`);
  const shown = await card.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false);
  return shown ? card : null;
}

/** /admin/service-approvals → approve by matching listing title text. */
export async function adminApproveService(page: Page, titleMatch: string): Promise<boolean> {
  const card = await openPendingServiceCard(page, titleMatch);
  if (!card) return false;
  const approveBtn = card.locator('[data-testid^="button-approve-"]');
  // The approve request fires on the first click or, when the page asks, on its confirm button.
  const status = await actAndAwait(
    page,
    async () => {
      await approveBtn.click();
      const confirmBtn = page.locator('[data-testid^="button-approve-confirm-"]');
      if (await appears(confirmBtn)) await confirmBtn.click();
    },
    { method: 'POST', path: /^\/api\/admin\/provider-services\/[^/]+\/approve$/ },
  );
  return ok2xx(status);
}

/** /admin/service-approvals → reject by matching listing title text, with a reason. */
export async function adminRejectService(page: Page, titleMatch: string, reason: string): Promise<boolean> {
  const card = await openPendingServiceCard(page, titleMatch);
  if (!card) return false;
  const reasonBox = card.locator('[data-testid^="reject-reason-"]');
  if (await appears(reasonBox.first())) await reasonBox.first().fill(reason).catch(() => {});
  const rejectBtn = card.locator('[data-testid^="button-reject-"]');
  const status = await actAndAwait(page, () => rejectBtn.click(), {
    method: 'POST',
    path: /^\/api\/admin\/provider-services\/[^/]+\/reject$/,
  });
  return ok2xx(status);
}

/**
 * ServiceForm wizard (/provider/services/new or /expert/services/new).
 * Best-effort: fills the fields ServiceForm exposes at the Basics/Details
 * steps this fixture needs, walks forward with button-step-next, and stops
 * at the review step without submitting (submit is a separate call so the
 * spec can screenshot/assert the pre-submit state).
 */
export async function createListingBasics(
  page: Page,
  opts: {
    role: 'provider' | 'expert';
    title: string;
    /** service_offering_types.offering_type_key — ServiceForm is offering-first (picker auto-opens on create); category derives from it. */
    offeringTypeKey?: string;
    /** expert_offering_types.offering_type_key — ServiceForm.tsx's "What you sell" tile picker
     *  (option-tier-<key>), the ONE canonical offering column for role='expert' (§4/migration 292).
     *  Required for an expert's final submit (service-form-required.ts "tier" row). */
    expertOfferingTypeKey?: string;
    /** A category NAME to pick from the native `#category` Select — role='expert' only. Providers
     *  never see this control (their category is DERIVED from offeringTypeKey). Required for both
     *  roles' final submit (service-form-required.ts "category" row, applicable: true). */
    expertCategoryName?: string;
    deliveryMethod?: string; // ServiceForm UI value, e.g. 'in-person'
    priceCents?: number;
    description: string;
  },
): Promise<void> {
  const path = opts.role === 'provider' ? '/provider/services/new' : '/expert/services/new';
  await page.goto(path);
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});

  // The offering picker is a Dialog that opens ONLY on clicking button-choose-offering
  // (ServiceForm.tsx ~3157) — it does NOT auto-open on a fresh create, despite an
  // earlier reading of the component assuming it did. "Pick an offering from the /earn
  // catalog first" stayed the publish gate's reason for every S1 provider until this
  // was corrected: the harness never opened the picker, so serviceOfferingTypeId was
  // always unset.
  if (opts.role === 'provider' && opts.offeringTypeKey) {
    const opener = testid(page, 'button-choose-offering');
    if (await appears(opener, 3000)) {
      await opener.click();
      const picker = testid(page, 'provider-offering-picker');
      await appears(picker, 3000);
      const opt = testid(page, `option-offering-${opts.offeringTypeKey}`);
      if (await appears(opt, 3000)) {
        await opt.click();
      } else {
        // Offering absent from this catalog view (search/filter drift) — fall back to
        // the first offering rather than blocking Basics entirely; the spec records this.
        await fillIfVisible(page, 'input-offering-search', '');
        const anyOption = page.locator('[data-testid^="option-offering-"]');
        if (await appears(anyOption.first())) await anyOption.first().click();
      }
      // The picker closes on selection; wait for that rather than a fixed beat.
      await picker.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {});
    }
  }

  await fillIfVisible(page, 'service-name', opts.title);

  if (opts.deliveryMethod) {
    await clickIfVisible(page, `method-tile-${opts.deliveryMethod}`);
  }

  if (opts.priceCents !== undefined) {
    const dollars = (opts.priceCents / 100).toFixed(2);
    // ServiceForm.tsx: the price input's testid depends on priceType ("Fixed" default ⇒
    // input-base-price; "Hourly" ⇒ input-hourly-rate; "Per-event" ⇒ input-event-rate). Exactly one
    // renders, so wait for whichever it is rather than probing all three (two always absent).
    const priceInput = page
      .locator('[data-testid="input-base-price"], [data-testid="input-hourly-rate"], [data-testid="input-event-rate"]')
      .first();
    if (await appears(priceInput)) await priceInput.fill(dollars, { timeout: 3000 }).catch(() => {});
  }

  await fillIfVisible(page, 'service-description', opts.description);

  // The EXPERT-only "What you sell" tile picker (ServiceForm.tsx ~3686, `option-tier-<key>`,
  // required for role='expert' final submit) and the native `#category` Select (both roles,
  // required: `service-form-required.ts` "category" row is `applicable: true` for everyone,
  // but only role='provider' derives it automatically from an offering — an expert must pick
  // one directly). Neither was ever driven before this fix, which is why the expert wizard's
  // final-step control (`button-submit-service`) stayed permanently disabled behind "Still
  // needed: Category, What you sell" with no error the harness ever read.
  if (opts.role === 'expert' && opts.expertOfferingTypeKey) {
    const tile = testid(page, `option-tier-${opts.expertOfferingTypeKey}`);
    if (await appears(tile, 3000)) {
      await tile.click({ timeout: 3000 }).catch(() => {});
    } else {
      const anyTile = page.locator('[data-testid^="option-tier-"]');
      if (await appears(anyTile.first())) await anyTile.first().click({ timeout: 3000 }).catch(() => {});
    }
  }

  if (opts.role === 'expert' && opts.expertCategoryName) {
    const trigger = page.locator('#category');
    if (await appears(trigger, 3000)) {
      await trigger.click({ timeout: 3000 }).catch(() => {});
      const option = page.getByRole('option', { name: opts.expertCategoryName, exact: false });
      if (await appears(option.first(), 3000)) {
        await option.first().click({ timeout: 3000 }).catch(() => {});
      } else {
        // Named category not in the list (drift) — pick the first real option rather than
        // leaving the required field permanently empty.
        const anyOption = page.getByRole('option');
        if (await appears(anyOption.first())) await anyOption.first().click({ timeout: 3000 }).catch(() => {});
      }
    }
  }
}

/**
 * ONE neighborhood picker (ServiceForm.tsx ~1889, `renderNeighborhoodPicker`), rendered on the
 * Logistics step in EITHER the "Meeting Location" card (in-person/hybrid) or the "Where you're
 * based" card (every other delivery method) — same testids either way
 * (`option-neighborhood-<slug>`). Composes `provider_services.location`/`city` server-side
 * (ServiceForm.tsx ~1440); skipping it is exactly why every S1/S2 listing in the prior pass was
 * born `location='Unknown'`, `city=NULL` and invisible on every location-scoped surface.
 * Deliberately a SEPARATE call from `walkServiceFormToReview` (not baked into every wizard walk)
 * so a spec can choose NOT to call it — S3's throwaway listing stays deliberately
 * neighbourhood-less, the one proof for the product finding this gap causes.
 */
export async function pickNeighborhood(page: Page, slug: string): Promise<boolean> {
  const opt = testid(page, `option-neighborhood-${slug}`);
  if (process.env.PN_DEBUG) {
    const anyOpt = page.locator('[data-testid^="option-neighborhood-"]');
    const cnt = await anyOpt.count().catch(() => -1); // count-ok: PN_DEBUG diagnostics only, decides nothing
    const specificVisible = cnt > 0 ? await appears(opt, 500) : false;
    const specificCount = cnt > 0 ? await opt.count().catch(() => -1) : -1; // count-ok: PN_DEBUG diagnostics only
    let sampleIds = '';
    if (cnt > 0) {
      const ids = await anyOpt.evaluateAll((els) => els.slice(0, 15).map((e) => e.getAttribute('data-testid'))).catch(() => []);
      sampleIds = ids.join(',');
    }
    // eslint-disable-next-line no-console
    console.log(
      `[PN_DEBUG] slug=${slug} url=${page.url()} anyOptCount=${cnt} gionCount=${specificCount} gionVisible=${specificVisible} sample=${sampleIds}`,
    );
    if (cnt > 0) await page.screenshot({ path: `/tmp/claude-0/sp/pn-debug-${Date.now()}.png`, fullPage: true }).catch(() => {});
  }

  // Part 1a (Pass 2 finding candidate P2-S1-31/32, private_transportation fixture): the picker's
  // options come from a fetched list (`allNeighborhoods`), and the "Getting there" transport card
  // on the same Logistics step can still be settling its own async state (transportProvision
  // gates, attestations) when `walkServiceFormToReview`'s flat per-step wait fires — a plain
  // `isVisible` + click can land on a node an in-flight re-render is about to replace, so the click
  // fires but never registers (`selected` stays false, `aria-pressed="false"`). Verified live via
  // probe: the option and click both work reliably once the step settles; the fix here is to wait
  // for the option to be STABLE (present across a short poll) and to VERIFY + RETRY the click
  // against the button's own `aria-pressed` state (ServiceForm.tsx ~1958) rather than trusting a
  // single fire-and-forget click.
  // NOTE (found live, second iteration): the option is a TOGGLE
  // (`onClick={() => set("neighborhood", selected ? "" : n.slug)}`), so a retry-on-not-yet-true
  // scheme that RE-CLICKS is dangerous — if the first click genuinely succeeded but the
  // `aria-pressed` re-render just lags, a second click flips it straight back OFF. So this polls
  // the ALREADY-clicked state for longer before ever clicking again, and clicks at most twice.
  const clickAndVerify = async (): Promise<boolean> => {
    if (!(await appears(opt, 8000))) return false;
    for (let click = 0; click < 2; click++) {
      let clickErr: string | null = null;
      await opt.click({ timeout: 5000 }).catch((e) => { clickErr = String(e?.message ?? e); });
      if (process.env.PN_DEBUG) {
        // eslint-disable-next-line no-console
        console.log(`[PN_DEBUG] click#${click} err=${clickErr}`);
      }
      for (let poll = 0; poll < 10; poll++) {
        await page.waitForTimeout(300); // settle-ok: polling the option's own aria-pressed — the loop IS the confirmation
        const pressed = await opt.getAttribute('aria-pressed').catch((e) => `ERR:${e?.message ?? e}`);
        if (process.env.PN_DEBUG && poll === 0) {
          // eslint-disable-next-line no-console
          console.log(`[PN_DEBUG] click#${click} poll#${poll} pressed=${pressed}`);
        }
        if (pressed === 'true') return true;
      }
    }
    return false;
  };

  // Lead review (isVisible sweep, arithmetic fix): `walkServiceFormToReview` calls this on
  // EVERY wizard step, and only the Logistics step ever actually has this picker — under the
  // old (broken, non-waiting) `isVisible()` a miss on the other 4-7 steps cost nothing; under
  // the now-correct `appears()` a miss here used to cost a real 3000+2000=5000ms EACH, times
  // every wrong step, times two full wizard walks per fixture — comfortably enough on its own
  // to blow a 120s test timeout (confirmed: this is what pushed S1 providerA over). These two
  // outer PROBES ("is this even the right step") stay short; only `clickAndVerify`'s internal
  // wait — reached ONLY once presence is confirmed — gets the patient 8000ms budget that fixed
  // the real click/render-race bug.
  if (await appears(opt, 800)) {
    return await clickAndVerify();
  }
  // The picker may be behind a search box filtering the same list down — try the search first.
  const search = testid(page, 'input-neighborhood-search');
  if (await appears(search, 600)) {
    await search.fill(slug.replace(/[-_]/g, ' '), { timeout: 3000 }).catch(() => {});
    if (await appears(opt, 1800)) {
      return await clickAndVerify();
    }
  }
  return false;
}

/**
 * HandleClaimBanner (client/src/components/backoffice/handle-claim-banner.tsx), mounted once in
 * BackofficeShell and shown on every provider/expert console page until `users.handle` is set.
 * The input is pre-filled by `suggestHandle` from the account's name, so this only needs to open
 * and submit it — never type over the run-id-tagged handle the spec already minted, since the
 * server derives the canonical value itself and a mismatch would just be a second, unused guess.
 */
export async function claimHandle(page: Page, consoleHome: '/provider/dashboard' | '/expert/dashboard'): Promise<boolean> {
  await page.goto(consoleHome);
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
  const banner = testid(page, 'handle-claim-banner');
  if (!(await appears(banner, 5000))) {
    // No banner at all — either already claimed, or the account isn't recognized as an earner
    // role yet. Either way there is nothing this call can do; the caller checks users.handle.
    return false;
  }
  await clickIfVisible(page, 'button-open-handle-claim');
  const submit = testid(page, 'handle-claim-submit');
  if (!(await appears(submit, 3000))) return false;
  if (await submit.isDisabled().catch(() => false)) {
    // Prefilled suggestion was too short/empty — the input still needs a value.
    await fillIfVisible(page, 'handle-claim-input', `e2eh${Date.now().toString(36)}`.slice(0, 20));
  }
  if (await submit.isDisabled().catch(() => false)) return false;
  const status = await actAndAwait(page, () => submit.click({ timeout: 3000 }), {
    method: 'PATCH',
    path: /^\/api\/me\/handle$/,
  });
  return ok2xx(status);
}

/**
 * A new listing and a draft leaving review must name one catalog theme before submit
 * (ledger `2026-10-23-experience-themes`). The picker mounts only on Basics. Callers such
 * as D6b reach Review in their own loop and only then call this walk, so the picker is
 * gone and the submit click throws before any request. Open Basics when that happens.
 * An already-pressed catalog chip is left alone. "Other" is not chosen.
 */
async function pickListingTheme(page: Page): Promise<boolean> {
  const picker = testid(page, 'listing-theme-picker');
  if (!(await appears(picker, 1500))) {
    const basics = page.locator('[data-step-key="basics"]');
    if (!(await appears(basics, 2000))) return false;
    await basics.click({ timeout: 3000 }).catch(() => {});
    if (!(await appears(picker, 5000))) return false;
  }
  const catalog = picker.locator('[data-testid^="theme-option-"]:not([data-testid="theme-option-other"])');
  const already = catalog.locator('[aria-pressed="true"]');
  if ((await already.count()) > 0) return true; // count-ok: the picker has rendered (awaited above)
  const preferred = testid(page, 'theme-option-city_itinerary');
  const chip = (await appears(preferred, 8000)) ? preferred : catalog.first();
  if (!(await appears(chip, 8000))) return false;
  await chip.click({ timeout: 3000 }).catch(() => {});
  const handle = await chip.elementHandle();
  if (!handle) return false;
  const pressed = await page
    .waitForFunction((el) => el?.getAttribute('aria-pressed') === 'true', handle, { timeout: 3000 })
    .then(() => true)
    .catch(() => false);
  return pressed;
}

export async function walkServiceFormToReview(
  page: Page,
  maxSteps = 8,
  opts: { neighborhoodSlug?: string } = {},
): Promise<number> {
  // Basics may already be behind us. pickListingTheme opens that step, then the
  // loop below walks forward again. Form state (the theme, and a join link already
  // typed) is kept across the step change.
  await pickListingTheme(page);
  // The listing-home checklist's "Describe it in 140+ characters" row lands here — top it up
  // if it's short, regardless of how this function was reached (create or edit-mode entry).
  const descField = testid(page, 'service-description');
  if (await appears(descField, 2000)) {
    const current = (await descField.inputValue().catch(() => '')) ?? '';
    if (current.length < 140) {
      const filler =
        ' A hands-on, small-group experience led by a named local, with clear meeting details ' +
        'and everything travelers need to know before they book, written out in full so nothing ' +
        'is left unclear or unexplained here.';
      await descField.fill((current + filler).slice(0, 400), { timeout: 3000 }).catch(() => {});
    }
  }

  let clicks = 0;
  let neighborhoodPicked = false;
  for (let i = 0; i < maxSteps; i++) {
    if (await appears(testid(page, 'card-review-summary'))) break;
    // Let the step's own async state (neighborhood list fetch, category-specific cards like
    // "Getting there" for place-anchored transport listings) settle before probing it — a flat
    // per-step wait alone was not enough for the private_transportation fixture (Part 1a).
    await page.waitForLoadState('networkidle', { timeout: 2000 }).catch(() => {});

    // The neighborhood picker (Meeting Location or "Where you're based" card) lands on whichever
    // step the Logistics/"place" section resolves to — branch-dependent (service-form-steps.ts),
    // so this checks every step rather than assuming a step number. A no-op when not present or
    // when the caller passed no slug (S3's throwaway listing deliberately stays unset).
    if (opts.neighborhoodSlug) {
      const picked = await pickNeighborhood(page, opts.neighborhoodSlug);
      if (picked) neighborhoodPicked = true;
    }

    const next = testid(page, 'button-step-next');
    if (!(await appears(next))) break;
    if (await next.isDisabled().catch(() => false)) break;
    await next.click().catch(() => {});
    clicks += 1;
    await page.waitForTimeout(400); // settle-ok: a step transition; the loop's next pass CONFIRMS by probing for the review card / next control
  }
  // Last-chance retry: if the picker was never confirmed selected (aria-pressed="true") anywhere
  // in the walk above, the wizard may still be on the Logistics step (e.g. Next stayed enabled and
  // the loop moved past it before the click was verified) — try once more here before moving on.
  if (opts.neighborhoodSlug && !neighborhoodPicked) {
    await pickNeighborhood(page, opts.neighborhoodSlug);
  }
  // D9 attestations (service-attestations-card.tsx): a publish-blocking gate on the
  // Review & submit step, separate from identity/business verification. Renders one
  // `checkbox-attestation-<key>` per applicable attestation; tick every one present.
  // The review step's gates render with its summary card: count them only once that card is on
  // screen (it is when the walk reached review; if it did not, there is nothing to tick).
  const onReview = await appears(testid(page, 'card-review-summary'));
  const attestationBoxes = page.locator('[data-testid^="checkbox-attestation-"]');
  const count = onReview ? await attestationBoxes.count() : 0; // count-ok: after the review summary rendered
  for (let i = 0; i < count; i++) {
    const box = attestationBoxes.nth(i);
    const already = await box.getAttribute('data-state').then((s) => s === 'checked').catch(() => false);
    if (!already) {
      await box.click({ timeout: 3000 }).catch(() => {});
      // Confirm the tick took: the publish gate reads this state, so an unregistered click is a
      // blocked submit two steps later.
      await page
        .waitForFunction((el) => el?.getAttribute('data-state') === 'checked', await box.elementHandle(), { timeout: 3000 })
        .catch(() => {});
    }
  }

  // Part 1a follow-on (Pass 2, found live via a PN_DEBUG network trace): category-specific
  // REQUIRED fields (`GET /api/service-categories/:key/fields`, rendered on the Review step —
  // e.g. private_transportation's `vehicle_type`/`seats`) keep `button-publish-service`
  // permanently DISABLED when unfilled. Because F2 (migration 111) births every
  // `provider_services` row `approval_status='submitted'` already, admin can approve straight
  // off the Save-Draft snapshot with NO further PATCH ever required — so a category with such a
  // field went live anyway, but carrying only whatever Save Draft wrote BEFORE the wizard was
  // ever entered (in particular, no neighborhood: the picker's client-side state was set
  // correctly — confirmed via `aria-pressed` — but the PATCH that would have sent it never
  // fired, because Publish stayed disabled). Fill every category field generically here so
  // Publish can become enabled and the picked neighborhood actually reaches the server.
  const selectCatFields = page.locator('[data-testid^="select-cat-"]');
  const selectCatCount = onReview ? await selectCatFields.count().catch(() => 0) : 0; // count-ok: after the review summary rendered
  for (let i = 0; i < selectCatCount; i++) {
    const trigger = selectCatFields.nth(i);
    if (await appears(trigger, 1000)) {
      await trigger.click({ timeout: 2000 }).catch(() => {});
      const firstOption = page.getByRole('option').first();
      if (await appears(firstOption, 2000)) {
        await firstOption.click({ timeout: 2000 }).catch(() => {});
      } else {
        await page.keyboard.press('Escape').catch(() => {});
      }
    }
  }
  const inputCatFields = page.locator('[data-testid^="input-cat-"]');
  const inputCatCount = onReview ? await inputCatFields.count().catch(() => 0) : 0; // count-ok: after the review summary rendered
  for (let i = 0; i < inputCatCount; i++) {
    const field = inputCatFields.nth(i);
    if (await appears(field, 1000)) {
      const current = await field.inputValue().catch(() => '');
      if (!current) {
        const type = await field.getAttribute('type').catch(() => null);
        await field.fill(type === 'number' ? '2' : 'e2e supply-demand fixture', { timeout: 2000 }).catch(() => {});
      }
    }
  }
  const switchCatFields = page.locator('[data-testid^="switch-cat-"]');
  // Booleans are left at their default (never forced true) — a required boolean gate is not a
  // shape this fixture set has hit yet, and forcing every switch on would be guessing an answer
  // (§13 posture) rather than filling a blank the provider genuinely must state.
  void switchCatFields;

  return clicks;
}

/**
 * Catalog's `?availability=<id>` deep link opens `ProviderAvailabilityManager`
 * (client/src/components/logistics/provider-availability-manager.tsx) preselected
 * to the listing. Fills the first recurring-pattern row (Mon default) and saves —
 * "2 availability slots" per the Phase 0 fixture plan is read as "a saved weekly
 * pattern", since the manager has no bare N-slot picker.
 */
/**
 * REWRITTEN (lead review): `card-availability-patterns` / `input-pattern-start-0` /
 * `button-save-patterns` do not exist anywhere in the current client — that testid set was a
 * stale reading of `ProviderAvailabilityManager`, a component `/provider/services` explicitly
 * no longer mounts (its own comment: "No drawer import: availability is the standalone
 * /provider/availability page"). The real, currently-live editor is
 * `client/src/pages/provider/availability.tsx`'s `WeeklyPatternsRail`, which mounts only when
 * `needsScheduling({deliveryMethod, productShape})` is true (shared/service-fundamentals.ts) —
 * true for `in_person`/`hybrid`/`call`/`video`, false for `pdf`/`voice_notes`/`async_messaging`
 * (those render `NoCalendarPanel` instead, honestly: "This listing sells without a calendar").
 * Its day toggles and Save button carry no `data-testid` (style-only buttons), so they are
 * targeted by accessible name instead.
 *
 * Provider-only: no expert-facing availability route exists in this codebase (grepped) — an
 * expert offering is `draft`-only until admin approval and carries no calendar UI in this pass.
 */
export async function addAvailabilityViaUi(page: Page, role: 'provider' | 'expert', serviceId: string): Promise<boolean> {
  if (role !== 'provider') return false;
  await page.goto(`/provider/availability?serviceId=${serviceId}`);
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
  const mondayToggle = page.getByRole('button', { name: 'Mo', exact: true });
  if (!(await appears(mondayToggle, 6000))) {
    // Either NoCalendarPanel rendered (this delivery method carries no calendar — not a bug) or
    // the page never resolved the service. The caller can't tell which without reading the
    // delivery method itself, so it reports both possibilities.
    return false;
  }
  await mondayToggle.click({ timeout: 3000 }).catch(() => {});
  await fillIfVisible(page, 'input-patterns-start', '09:00');
  await fillIfVisible(page, 'input-patterns-capacity', '2');
  const saveBtn = page.getByRole('button', { name: /Save schedule/i });
  if (!(await appears(saveBtn, 3000))) return false;
  const status = await actAndAwait(page, () => saveBtn.click({ timeout: 3000 }), {
    method: 'PUT',
    path: /^\/api\/provider\/services\/[^/]+\/availability-patterns$/,
  });
  return ok2xx(status);
}

export type SubmitOutcome = { submitted: boolean; blockedByVerification: boolean; reason?: string };

/**
 * ServiceForm's final-step control differs by role: the EXPERT branch
 * (`button-submit-service`) always submits for review, unverified or not
 * (submitting is never blocked while unverified — only going live is). The
 * PROVIDER branch (`button-publish-service`) does BOTH create-and-submit in
 * one click and IS disabled while identity/business verification
 * (`verificationGateBlocked`) or the category's background check
 * (`publishBlocked`) is outstanding — in this environment that is EVERY
 * provider, since Stripe Identity/Connect cannot complete against the CI
 * stub key (HELD:stripe, see PHASE0_SUPPLY_DEMAND.md §1). Never blindly
 * click a disabled control — it never becomes enabled, and Playwright's
 * default actionability wait would burn the full test timeout retrying.
 */
/**
 * Clicks button-save-draft (present on every step's footer, createMutation.mutate("draft"))
 * and returns once the wizard's own draft indicators show it took. Draft save is NOT gated
 * on the Logistics step's required meeting pin (only Submit is), so this is the earliest
 * point a provider_services row id exists to seed against (see the meeting-pin fallback in
 * the S1 spec).
 */
export async function saveDraft(page: Page): Promise<boolean> {
  const btn = testid(page, 'button-save-draft');
  if (!(await appears(btn))) return false;
  // Both roles save through /api/provider/services (POST on create, PATCH in edit mode).
  const status = await actAndAwait(page, () => btn.click({ timeout: 3000 }), {
    method: ['POST', 'PATCH'],
    path: /^\/api\/provider\/services(\/[^/]+)?$/,
  });
  return ok2xx(status);
}

/**
 * A cold load of /provider/services/:id/edit renders the LISTING HOME summary/checklist
 * view (ServiceForm.tsx `view-listing-home`), NOT the step wizard — the wizard is reached
 * only by clicking a checklist row (`openChecklistRow`, which flips `viewListingHome` to
 * false and jumps to that row's step) or the "Photos" row, which opens a drawer INSTEAD of
 * a step. Cover photo is filled here, on listing-home, before ever entering the wizard.
 */
export async function fillCoverPhotoFromListingHome(page: Page, url: string): Promise<boolean> {
  const openBtn = testid(page, 'button-open-listing-photos');
  if (!(await appears(openBtn))) return false;
  await openBtn.click({ timeout: 3000 }).catch(() => {});
  const linkInput = testid(page, 'input-photos-paste-link');
  if (!(await appears(linkInput, 3000))) return false;
  await linkInput.fill(url, { timeout: 3000 }).catch(() => {});
  // service-photos-drawer.tsx savePastedLink: PATCH /api/provider/services/:id { serviceImage }.
  const status = await actAndAwait(page, () => testid(page, 'button-photos-save-link').click({ timeout: 3000 }), {
    method: 'PATCH',
    path: /^\/api\/provider\/services\/[^/]+$/,
  });
  // Close the drawer (Sheet) however it closes — Escape is the reliable cross-component way.
  await page.keyboard.press('Escape').catch(() => {});
  await linkInput.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {});
  return ok2xx(status);
}

/**
 * Enters the wizard from listing-home via any step-targeted checklist row (description140 is
 * always present pre-fill). The checklist renders only after the listing's GET answers, so wait
 * for IT (not a fixed 3 s + one count), then confirm the wizard actually opened.
 */
export async function enterWizardFromListingHome(page: Page): Promise<boolean> {
  if (!(await appears(testid(page, 'list-checklist'), LIST_LOAD_MS))) return false;
  const preferred = testid(page, 'checklist-row-description140');
  const anyRow = page.locator('[data-testid^="checklist-row-"]:not([data-testid="checklist-row-coverPhoto"]):not([data-testid="checklist-row-availability"])');
  const row = (await preferred.count()) > 0 ? preferred : anyRow.first(); // count-ok: the checklist has rendered (awaited above)
  if (!(await appears(row))) return false;
  await row.click({ timeout: 3000 }).catch(() => {});
  // Confirm: the wizard's step controls are on screen and the listing home is gone.
  return appears(page.locator('[data-testid="button-step-next"], [data-testid="button-submit-service"], [data-testid="button-publish-service"]').first());
}

export async function submitListingForReview(page: Page): Promise<SubmitOutcome> {
  if (process.env.PN_DEBUG) {
    page.on('request', (req) => {
      if (/\/api\/(provider|expert)\/services/.test(req.url()) && ['POST', 'PATCH'].includes(req.method())) {
        const body = req.postData();
        let neighborhoodField: string | undefined;
        let locationField: string | undefined;
        try {
          const parsed = body ? JSON.parse(body) : null;
          neighborhoodField = parsed?.neighborhood;
          locationField = parsed?.location;
        } catch {}
        // eslint-disable-next-line no-console
        console.log(
          `[PN_DEBUG submit] ${req.method()} ${req.url()} neighborhood=${JSON.stringify(neighborhoodField)} location=${JSON.stringify(locationField)}`,
        );
      }
    });
  }
  const btn = testid(page, 'button-submit-service');
  if (await appears(btn)) {
    if (await btn.isDisabled().catch(() => false)) {
      return { submitted: false, blockedByVerification: false, reason: 'button-submit-service present but disabled' };
    }
    const status = await actAndAwait(page, () => btn.click(), { method: ['POST', 'PATCH'], path: /^\/api\/provider\/services(\/[^/]+)?$/ });
    return ok2xx(status)
      ? { submitted: true, blockedByVerification: false }
      : { submitted: false, blockedByVerification: false, reason: `submit answered ${status}` };
  }
  const publishBtn = testid(page, 'button-publish-service');
  if (await appears(publishBtn)) {
    if (await publishBtn.isDisabled().catch(() => false)) {
      const title = await publishBtn.getAttribute('title').catch(() => null);
      return {
        submitted: false,
        blockedByVerification: true,
        reason: title ?? 'button-publish-service disabled (verification/background-check gate)',
      };
    }
    const status = await actAndAwait(page, () => publishBtn.click(), { method: ['POST', 'PATCH'], path: /^\/api\/provider\/services(\/[^/]+)?$/ });
    return ok2xx(status)
      ? { submitted: true, blockedByVerification: false }
      : { submitted: false, blockedByVerification: false, reason: `publish answered ${status}` };
  }
  return { submitted: false, blockedByVerification: false, reason: 'neither submit control found' };
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Demand-journey helpers (Pass 2, Part 2 / D1-D7). Adapted from the lead's own proven driver
// `docs/audits/journeys/harness/lib.mjs` fillPlanModal once mirrored the old modal walk; that harness is
// not run by CI and is listed stale by E2.
// ─────────────────────────────────────────────────────────────────────────────────────────────

export function futureDateRange(offsetDays = 40, lenDays = 5): { start: string; end: string } {
  const s = new Date();
  s.setDate(s.getDate() + offsetDays);
  const e = new Date(s);
  e.setDate(e.getDate() + lenDays);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { start: iso(s), end: iso(e) };
}

/**
 * Walks PlanEntry (E2, ledger `2026-10-09-e2-plan-entry`): "Plan around…" a DATE (Pick dates, so the
 * plan carries real dates), the city as a chip, then the occasion (the group default, or a slug
 * through "More specific"). Stops when Start a plan is visible, WITHOUT clicking it.
 */
export async function fillPlanEntryToStart(
  page: Page,
  destination: string,
  opts: { occasionSlug?: string; offsetDays?: number; lenDays?: number } = {},
): Promise<boolean> {
  const entry = testid(page, 'plan-entry');
  if (!(await appears(entry, 10_000))) return false;
  const { start, end } = futureDateRange(opts.offsetDays ?? 40, opts.lenDays ?? 5);
  const marketKey = destination.split(',')[0].trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  await testid(page, 'plan-entry-around-date').click().catch(() => {});
  await testid(page, 'plan-entry-date-pick').click().catch(() => {});
  await pickPlanDates(testid(page, 'plan-entry-dates'), start, end).catch(() => {});
  const city = testid(page, `plan-entry-city-${marketKey}`).first();
  if (!(await appears(city, 3000))) return false;
  await city.click().catch(() => {});
  await testid(page, 'button-plan-entry-next').click().catch(() => {});

  // A-8 (ledger `2026-11-05-lane3-occasion`): an occasion is stored only when one is picked, so "travel" is the Trips
  // chip pressed, never a default left in place.
  if (opts.occasionSlug === 'travel') {
    await testid(page, 'plan-entry-group-trips').click().catch(() => {});
  } else if (opts.occasionSlug) {
    await testid(page, 'plan-entry-more-specific').click().catch(() => {});
    const seeAll = testid(page, 'occasion-see-all');
    if (await appears(seeAll, 1500)) await seeAll.click().catch(() => {});
    const occ = testid(page, `option-occasion-${opts.occasionSlug}`);
    if (await appears(occ, 2000)) await occ.click().catch(() => {});
  }
  return appears(testid(page, 'button-plan-entry-start'), 3000);
}

/**
 * Presses Start a plan and waits for the plan to be created and landed on, returning the tripId
 * parsed from `/plans/:tripId`, or null when none was created.
 */
export async function clickPlanStart(page: Page): Promise<string | null> {
  const btn = testid(page, 'button-plan-entry-start');
  if (!(await appears(btn, 3000))) return null;
  const startUrl = page.url();
  await btn.click().catch(() => {});
  // The start mints server-side, then navigates — poll for the URL to change rather than trusting
  // one snapshot of "idle" (up to ~25s).
  await page
    .waitForURL((u) => u.toString() !== startUrl && /\/plans\/[0-9a-f-]{36}/.test(u.pathname), { timeout: 25_000 })
    .catch(() => {});
  const url = page.url();
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
  const m = url.match(/\/plans\/([0-9a-f-]{36})/);
  return m ? m[1] : null;
}

/**
 * Opens PlanEntry from the hero's planning button on the given page.
 * The page MUST be the legacy home (`/?surface=legacy`): V24's default `/` is the R3 board,
 * which carries no `button-plan-trip`.
 */
export async function openPlanEntryFromHero(page: Page): Promise<boolean> {
  const btn = testid(page, 'button-plan-trip');
  if (!(await appears(btn, 5000))) return false;
  await btn.click().catch(() => {});
  return await appears(testid(page, 'plan-entry'), 5000);
}
