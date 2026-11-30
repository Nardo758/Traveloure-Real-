/**
 * PAYOUT PARITY — HTTP ROUTE LEG. Closes the negative space documented in
 * .github/workflows/payout-parity-gate.yml: payout-parity.db.test.ts stamps bookings via the
 * same resolver/insurance helpers the checkout route imports, but it does NOT drive the HTTP
 * route — so a route change that stamps a different figure (reordering the insurance deduction,
 * bypassing safeParseRate, recomputing the split) stayed invisible to the gate.
 *
 * This suite drives the REAL `POST /api/checkout` (cart populated via the real `POST /api/cart`,
 * session minted via the real `POST /api/auth/register`) and asserts the provider_earnings the
 * route stamps onto service_bookings equals the SHARED RECIPE expectation, derived in-process
 * through the SAME resolveCommissionRates + calcInsuranceFee the db suite uses — no fee
 * literals (§8), the expectation is resolved from live fee_bands config at stamp time.
 *
 *   R1 — default-band expert service: route-stamped provider_earnings === recipe
 *        (price × expertShareRate − insuranceFee), platform_fee/insurance_fee stamped
 *        consistently (total take = price − earnings).
 *   R2 — per-service revenueShareRate OVERRIDE: the route must honour safeParseRate's
 *        override path; the fixture rate is chosen so the override figure and the
 *        default-band figure are DISTINGUISHABLE (belt-and-braces discriminator).
 *   R3 — booking_concierge item: the facilitation fee (fee_bands.expert_concierge_booking)
 *        must land in platform_fee ONLY — provider_earnings stays the plain recipe figure.
 *   R4 — missing/inactive concierge band: requireConciergeBookingRate must 500 honestly
 *        (actionable message, no booking row stamped) instead of charging a silent $0 fee.
 *   R5 — provider-owned service (users.role = 'service_provider'): the route must take the
 *        isProviderRole → resolveCommissionRates({source:'provider', providerId}) branch;
 *        the stamp must equal the provider-source recipe, not the expert default band
 *        (the historical role-string misrouting bug).
 *   R6 — fee-preview for a booking_concierge item: GET /api/cart/fee-preview must return
 *        a total that equals what POST /api/checkout would charge, so travelers are never
 *        surprised at payment. **REPAIRED for ledger `2026-09-08-cart-fee-line`
 *        (docs/ROADMAP.md §A A3): the total is subtotal + conciergeFeeTotal + travelerFee, and
 *        `platformFeeTotal` is NO LONGER A TERM.** The invariant is unchanged — the preview
 *        must equal the charge — only the arithmetic it expects moved, and R6 now also asserts
 *        the WITHHELD terms are ABSENT rather than merely that the sum happens to match.
 *
 *        THE ASYMMETRY IS THE WHOLE SUBTLETY, and it is why two fees inside `platform_fee`
 *        are treated differently. `netExpertEarningsAmt = price × expertShareRate −
 *        insuranceFeeAmt`, so the base commission AND the insurance leg are both WITHHELD FROM
 *        THE PROVIDER'S PAYOUT — billing either to the traveler collects it twice, which is
 *        the defect A3 closes. The concierge facilitation fee is NOT withheld: R3 above pins
 *        that it "lands in platform_fee, NEVER in provider_earnings", so the platform is paid
 *        it by the BUYER and it stays a traveler term. Same column, opposite answer.
 *
 * STRIPE CONTRACT (both legs accepted; the stamp happens BEFORE Stripe either way):
 *   • 503 payment_unavailable (CI stub key, ruling 38's declared-unavailable negative
 *     contract): the claim rows stay provisional (payment_pending) with the stamp intact.
 *   • 201 (a real test-mode key): the same rows, promoted; the stamp is identical.
 * Any OTHER status is a hard failure — a 400/500 means the route never stamped anything and
 * the parity claim would be vacuously green.
 *
 * Transport: real HTTP against the already-running server on :5000 (dev: 'Start application';
 * CI: the server booted by payout-parity-gate.yml). Run solo:
 *   JOURNEY_DB_WRITES_OK=1 npx tsx --test server/__tests__/payout-parity-route.http.test.ts
 *
 * DISPOSABLE DB ONLY — same guard posture as payout-parity.db.test.ts. Every row this file
 * writes (directly or via the routes) is created here and deleted in after().
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { resolveCommissionRates, calcInsuranceFee } from "../services/commission";
import { registerAndSignIn } from "./fixtures/register-and-sign-in";

const BASE_URL = process.env.JOURNEY_BASE_URL || "http://127.0.0.1:5000";
const PASSWORD = "TestPass123!";
const RUN = crypto.randomUUID().slice(0, 8);
const ids = {
  expert: `ppr-${RUN}-expert`,
  provider: `ppr-${RUN}-provider`,
  travelerEmail: `ppr-${RUN}-trav@t.test`,
};
const createdServiceIds: string[] = [];
const createdBookingIds: string[] = [];
const createdTripIds: string[] = [];
let travelerId: string | null = null;
let travelerCookie = "";

// ── Disposable-DB guard (mirrors payout-parity.db.test.ts; never defaults open) ──────────────
const DISPOSABLE_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0", ""]);
async function assertDisposableDb(): Promise<void> {
  if (process.env.JOURNEY_DB_WRITES_OK === "1") return;
  let host: string | null = null;
  try {
    host = new URL(process.env.DATABASE_URL ?? "").hostname.toLowerCase();
  } catch {
    host = null;
  }
  let serverAddr: string | null = null;
  try {
    const r = await db.execute(sql`SELECT host(inet_server_addr()) AS addr`);
    serverAddr = ((r.rows[0] as any)?.addr as string) ?? null;
  } catch {
    /* local socket ⇒ NULL ⇒ disposable signal */
  }
  const ok =
    (host !== null && DISPOSABLE_HOSTS.has(host)) ||
    (host === null && (serverAddr === null || DISPOSABLE_HOSTS.has(serverAddr)));
  if (!ok) {
    throw new Error(
      `[payout-parity-route] REFUSING to write fixtures: DATABASE_URL host '${host ?? "<none>"}' is not ` +
        `a recognized disposable dev/CI database. Opt in DELIBERATELY with JOURNEY_DB_WRITES_OK=1.`,
    );
  }
}

function api(path: string, method: string, body?: unknown) {
  return fetch(`${BASE_URL}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(travelerCookie ? { cookie: travelerCookie } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

/**
 * Fixture service; no category ⇒ the route's "default" fee-category fallback. Owner defaults to
 * the expert.
 *
 * THE OFFERING IS NAMED BY KEY. `provider_services.expert_offering_type_id` (the migration-057
 * uuid this fixture used to insert) was DROPPED by migration 296, ledger
 * `2026-09-15-offering-key-id-drop`; `expert_offering_type_key` (migration 292) is the column the
 * route's concierge predicate reads and the only one there is. The fixture states exactly what it
 * always stated — "this listing sells booking_concierge" — through the column that now carries it.
 */
async function makeService(
  price: string,
  revenueShareRate?: string,
  expertOfferingTypeKey?: string,
  ownerId: string = ids.expert,
): Promise<string> {
  const id = `ppr-${RUN}-svc-${crypto.randomUUID().slice(0, 6)}`;
  await db.execute(sql`
    INSERT INTO provider_services (id, user_id, service_name, description, price, status, approval_status, revenue_share_rate, expert_offering_type_key, booking_mode)
    VALUES (${id}, ${ownerId}, ${`Payout parity route service ${RUN}`}, 'fixture', ${price}, 'active', 'approved', ${revenueShareRate ?? null}, ${expertOfferingTypeKey ?? null}, 'instant')
  `);
  // ^ `instant` declared: ledger `2026-09-25-checkout-request-mode` refuses a request-mode line at
  //   checkout, and an unset mode on a form-less owner resolves `request`.
  createdServiceIds.push(id);
  return id;
}

/**
 * The live `expert_offering_types` key for booking_concierge, READ FROM THE CATALOG rather than
 * typed here: the FK on `provider_services.expert_offering_type_key` means an absent catalog row
 * fails the fixture INSERT, and this assertion says so in one sentence instead.
 */
async function bookingConciergeOfferingTypeKey(): Promise<string> {
  const r = await db.execute(sql`
    SELECT offering_type_key FROM expert_offering_types WHERE offering_type_key = 'booking_concierge' LIMIT 1
  `);
  const key = (r.rows[0] as any)?.offering_type_key as string | undefined;
  assert.ok(key, "expert_offering_types must contain the seeded booking_concierge row");
  return key!;
}

/**
 * A plan for the traveler, because `booking_concierge` IS PLAN WORK and plan work needs a plan.
 *
 * Ruling 11 (ledger `2026-09-08-rulings-11-12`, lane `2026-09-15-plan-work-one-rail`) refuses a
 * plan-work line at the checkout CLAIM when the cart resolves to no trip — `booking_concierge` sits
 * in the `coordination` tier, which `impactClassFor` maps to `plan_work`. These fixtures used to
 * escape that gate by accident, not by design: they named the offering through the legacy
 * `expert_offering_type_id`, which `impactClassFor` cannot read, so the fee rail saw a concierge
 * listing (through its id→key fallback) while the plan-work rail saw an unclassified one. That is
 * exactly the two-columns-disagree pathology ledger `2026-09-12-offering-key-is-canonical` names,
 * and migration 296 (`2026-09-15-offering-key-id-drop`) ends it: both rails now read the KEY and
 * agree. Production converged at migration 293, which copied every id onto its key.
 *
 * So the concierge tests give the cart a plan. THE FEE MATH IS UNCHANGED BY IT: a fresh trip holds
 * no `trip_entitlements`, so the route's `coversAction(tripId, 'traveler_service_fee')` branch is
 * false exactly as it is with no trip at all, and the recipe expectation below is untouched.
 */
async function makeTrip(): Promise<string> {
  const id = `ppr-${RUN}-trip-${crypto.randomUUID().slice(0, 6)}`;
  await db.execute(sql`
    INSERT INTO trips (id, user_id, destination, start_date, end_date, status)
    VALUES (${id}, ${travelerId}, 'Kyoto', '2027-05-01', '2027-05-05', 'planning')
  `);
  createdTripIds.push(id);
  return id;
}

/** safeParseRate — verbatim behaviour of the checkout route's local helper (and the db suite's). */
function safeParseRate(value: any, fallback: number): number {
  const n = parseFloat(value);
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : fallback;
}

/**
 * THE SHARED RECIPE — identical derivation to payout-parity.db.test.ts bookLikeCheckout():
 * default fee category, expert-band resolution, per-service override via safeParseRate,
 * insurance deducted from the expert's gross share. No fee literals.
 */
async function recipeExpectation(
  price: number,
  revenueShareRate?: string,
  owner:
    | { source: "expert"; expertId?: string }
    | { source: "provider"; providerId: string } = { source: "expert" },
) {
  const feeCategory = "default";
  const rates =
    owner.source === "provider"
      ? await resolveCommissionRates({ source: "provider", providerId: owner.providerId })
      : await resolveCommissionRates({ category: feeCategory, expertId: owner.expertId ?? ids.expert });
  const expertShareRate = safeParseRate(revenueShareRate, rates.expertShareRate);
  const insuranceFeeAmt = calcInsuranceFee(price, rates, feeCategory);
  const netExpertEarningsAmt = price * expertShareRate - insuranceFeeAmt;
  return {
    defaultBandShare: rates.expertShareRate,
    stamped: netExpertEarningsAmt.toFixed(2),
    insurance: insuranceFeeAmt.toFixed(2),
    platformFee: (price - price * expertShareRate + insuranceFeeAmt).toFixed(2),
  };
}

/**
 * Drive the REAL route: cart the service, POST /api/checkout, accept the declared Stripe
 * contract (503 payment_unavailable with a stub key, 201 with a real one — anything else
 * fails loudly), then read back the row the route stamped.
 */
async function checkoutThroughRoute(serviceId: string, tripId?: string): Promise<{
  status: number;
  row: { provider_earnings: string; platform_fee: string; insurance_fee: string; total_amount: string; status: string };
}> {
  // Start from an EMPTY cart. On the 503 payment_unavailable leg the route deliberately leaves
  // the cart intact ("Your cart is exactly as you left it"), so without this reset a prior
  // test's item would ride along and the bare idempotency key would land on the WRONG service.
  await db.execute(sql`DELETE FROM cart_items WHERE user_id = ${travelerId}`);

  // R149 (ledger `2026-09-27-checkout-stamp-from-line-trip`): the plan rides on the CART LINE — the
  // checkout stamps each booking from its own line's plan and no longer reads a body `tripId`.
  const addRes = await api("/api/cart", "POST", tripId ? { serviceId, tripId } : { serviceId });
  assert.equal(addRes.status, 201, `POST /api/cart must accept the fixture service: ${await addRes.clone().text()}`);

  const checkoutKey = `ppr-${RUN}-${crypto.randomUUID()}`;
  const res = await api(
    "/api/checkout",
    "POST",
    tripId ? { idempotencyKey: checkoutKey, tripId } : { idempotencyKey: checkoutKey },
  );
  const bodyText = await res.text();
  if (res.status === 503) {
    // Ruling 38 negative contract: payment provider unreachable ⇒ machine-readable code,
    // provisional rows intact. This is the CI-stub-key leg.
    const body = JSON.parse(bodyText);
    assert.equal(body.error, "payment_unavailable", `503 must be the declared contract, got: ${bodyText}`);
  } else {
    assert.equal(res.status, 201, `POST /api/checkout must be 201 or the declared 503, got ${res.status}: ${bodyText}`);
  }

  // LIKE prefix (bare key + any `#<n>` suffixed rows): a single-item cart must stamp exactly
  // ONE row — more than one means the cart was not isolated and the parity read is meaningless.
  const r = await db.execute(sql`
    SELECT id, service_id, provider_earnings, platform_fee, insurance_fee, total_amount, status
    FROM service_bookings WHERE idempotency_key LIKE ${checkoutKey + "%"}
  `);
  assert.equal(r.rows.length, 1, "checkout must have stamped exactly one booking row for this key");
  const row = r.rows[0] as any;
  createdBookingIds.push(row.id);
  assert.equal(row.service_id, serviceId, "the stamped row must be for the service under test");
  if (res.status === 503) {
    assert.equal(row.status, "payment_pending", "on payment_unavailable the claim row must stay provisional");
  }
  return { status: res.status, row };
}

before(async () => {
  await assertDisposableDb();
  const health = await fetch(`${BASE_URL}/api/health`).catch(() => null);
  assert.ok(health && health.ok, `server must be running on ${BASE_URL} ('npm run dev' / CI boot step)`);

  // Traveler through the real registration route (email-auth session, user.claims.sub shape).
  const traveler = await registerAndSignIn({
    baseUrl: BASE_URL, email: ids.travelerEmail, password: PASSWORD, firstName: "PPR", lastName: "Traveler",
  });
  travelerCookie = traveler.cookie;
  travelerId = traveler.id;

  // Service owners — direct fixture inserts, same posture as the db suite. The provider row
  // carries the canonical stored role string 'service_provider' (shared/roles.ts) so the route's
  // isProviderRole branch fires for R5, PLUS a per-expert EXP-OVR override: the correct
  // provider-source resolution ({source:'provider', providerId}) never passes expertId so the
  // override is IGNORED, while the historical misroute ({category, expertId}) would apply it —
  // that asymmetry is R5's discriminator. 80% is neither the beta provider share (90%) nor a tier share.
  await db.execute(sql`
    INSERT INTO users (id, email, first_name, last_name, role, commission_override_expert_share_percent)
    VALUES (${ids.expert}, ${`ppr-${RUN}-expert@t.test`}, 'PPR', 'Expert', 'expert', NULL),
           (${ids.provider}, ${`ppr-${RUN}-provider@t.test`}, 'PPR', 'Provider', 'service_provider', 80)
  `);
});

after(async () => {
  for (const id of createdBookingIds) {
    await db.execute(sql`DELETE FROM provider_earnings WHERE source_id = ${id}`).catch(() => {});
    await db.execute(sql`DELETE FROM expert_earnings WHERE reference_id = ${id}`).catch(() => {});
    await db.execute(sql`DELETE FROM platform_revenue WHERE source_id = ${id}`).catch(() => {});
    await db.execute(sql`DELETE FROM payment_intents WHERE booking_id = ${id}`).catch(() => {});
    await db.execute(sql`DELETE FROM content_registry WHERE content_id = ${id}`).catch(() => {});
    await db.execute(sql`DELETE FROM service_bookings WHERE id = ${id}`).catch(() => {});
  }
  if (travelerId) {
    await db.execute(sql`DELETE FROM cart_items WHERE user_id = ${travelerId}`).catch(() => {});
    await db.execute(sql`DELETE FROM contracts WHERE traveler_id = ${travelerId}`).catch(() => {});
  }
  for (const id of createdServiceIds) {
    await db.execute(sql`DELETE FROM content_registry WHERE content_id = ${id}`).catch(() => {});
    await db.execute(sql`DELETE FROM provider_services WHERE id = ${id}`).catch(() => {});
  }
  for (const id of createdTripIds) {
    // Ruling 11 grants the seller a `trip_expert_advisors` row at the authorization stamp, so the
    // trip is only deletable once that is gone. On the CI stub-key (503) leg no authorization ever
    // happens and there is nothing to clear; the delete is unconditional so the fixture cleans up
    // on a real-key run too.
    await db.execute(sql`DELETE FROM trip_expert_advisors WHERE trip_id = ${id}`).catch(() => {});
    await db.execute(sql`DELETE FROM trips WHERE id = ${id}`).catch(() => {});
  }
  await db.execute(sql`DELETE FROM users WHERE id IN (${ids.expert}, ${ids.provider})`).catch(() => {});
  await db.execute(sql`DELETE FROM users WHERE email = ${ids.travelerEmail}`).catch(() => {});
});

test("R1: route-stamped provider_earnings equals the shared recipe (default band)", async () => {
  const price = 180;
  const serviceId = await makeService(price.toFixed(2));
  const expected = await recipeExpectation(price);
  assert.ok(Number(expected.stamped) > 0, "recipe expectation must be a positive payout");

  const { row } = await checkoutThroughRoute(serviceId);
  assert.equal(
    Number(row.provider_earnings).toFixed(2),
    expected.stamped,
    "the route's stamped 'You earn $X' figure has DRIFTED from the shared resolver/insurance recipe",
  );
  assert.equal(Number(row.insurance_fee).toFixed(2), expected.insurance, "insurance_fee stamp must match the recipe");
  assert.equal(Number(row.platform_fee).toFixed(2), expected.platformFee, "platform_fee stamp must match the recipe");
  // Conservation: what the expert is promised plus the platform take is exactly the price.
  assert.equal(
    (Number(row.provider_earnings) + Number(row.platform_fee)).toFixed(2),
    Number(row.total_amount).toFixed(2),
    "earnings + platform take must reconstruct the charged amount",
  );
});

test("R2: a stored per-service revenueShareRate does NOT override the resolver (ledger 2026-11-30-zero-platform-commission)", async () => {
  const price = 200;
  const overrideRate = "0.55"; // a stored snapshot that disagrees with every band; discriminator asserted below
  const serviceId = await makeService(price.toFixed(2), overrideRate);
  const bandFigure = await recipeExpectation(price);
  const staleSnapshotFigure = await recipeExpectation(price, overrideRate);
  // Belt-and-braces: the snapshot figure must DIFFER from the band figure, otherwise this test
  // could not distinguish "the route ignored the snapshot" from "the two happened to agree".
  assert.notEqual(
    staleSnapshotFigure.stamped,
    bandFigure.stamped,
    "fixture snapshot must be distinguishable from the default band",
  );

  const { row } = await checkoutThroughRoute(serviceId);
  assert.equal(
    Number(row.provider_earnings).toFixed(2),
    bandFigure.stamped,
    "the route must stamp the RESOLVED band figure: a per-service revenueShareRate snapshot is not a rate authority (it would freeze a 75% stamp on an expert line after the band went to 0%)",
  );
  assert.notEqual(
    Number(row.provider_earnings).toFixed(2),
    staleSnapshotFigure.stamped,
    "the stale per-service snapshot must not price the booking",
  );
});

test("R3: booking_concierge facilitation fee lands in platform_fee, NEVER in provider_earnings", async () => {
  const price = 160;
  const offeringTypeKey = await bookingConciergeOfferingTypeKey();
  const serviceId = await makeService(price.toFixed(2), undefined, offeringTypeKey);
  // `booking_concierge` is plan work (ruling 11) — see makeTrip's header for why this is a plan
  // and why the fee math below is unmoved by it.
  const tripId = await makeTrip();

  // The recipe expectation is IDENTICAL to a plain default-band item: the concierge fee is
  // charged ON TOP (rider on the platform take), so the expert's promised figure must not move.
  const expected = await recipeExpectation(price);

  // Live concierge rate from fee_bands (no fee literal); must be positive on a configured DB,
  // otherwise this test could not distinguish "fee excluded from earnings" from "fee was $0".
  const bandRow = await db.execute(sql`
    SELECT CAST(default_rate AS FLOAT) AS rate FROM fee_bands
    WHERE band_key = 'expert_concierge_booking' AND rate_type = 'percent' AND is_active = true
    LIMIT 1
  `);
  const conciergeRate = Number((bandRow.rows[0] as any)?.rate ?? 0);
  assert.ok(conciergeRate > 0, "expert_concierge_booking band must be active with a positive rate (migrations 064–066)");
  const conciergeFeeAmt = price * conciergeRate;

  const { row } = await checkoutThroughRoute(serviceId, tripId);

  // THE CLAIM: provider_earnings EXCLUDES the concierge fee — same figure as a non-concierge item.
  assert.equal(
    Number(row.provider_earnings).toFixed(2),
    expected.stamped,
    "provider_earnings must equal the plain recipe figure — the concierge facilitation fee LEAKED into the expert's promised earnings",
  );
  // platform_fee INCLUDES it: base platform take + insurance + concierge fee.
  assert.equal(
    Number(row.platform_fee).toFixed(2),
    (Number(expected.platformFee) + conciergeFeeAmt).toFixed(2),
    "platform_fee must include the concierge facilitation fee on top of the base take",
  );
  assert.equal(Number(row.insurance_fee).toFixed(2), expected.insurance, "insurance_fee stamp must match the recipe");
  // Conservation with the rider: earnings + platform take = price + concierge fee (fee is ON TOP
  // of the list price, not carved out of it) — and total_amount stays the bare price.
  assert.equal(Number(row.total_amount).toFixed(2), price.toFixed(2), "total_amount must remain the bare item price");
  assert.equal(
    (Number(row.provider_earnings) + Number(row.platform_fee)).toFixed(2),
    (price + conciergeFeeAmt).toFixed(2),
    "earnings + platform take must equal price + concierge fee (fee charged on top)",
  );
});

test("R4: missing concierge band ⇒ requireConciergeBookingRate 500s honestly, no row stamped", async () => {
  const price = 90;
  const offeringTypeKey = await bookingConciergeOfferingTypeKey();
  const serviceId = await makeService(price.toFixed(2), undefined, offeringTypeKey);
  // `booking_concierge` is plan work (ruling 11): the claim's plan precondition is checked BEFORE
  // the concierge-band gate, so without a plan this test would assert the 500 against a 409 and
  // never reach the loader it exists to prove. See makeTrip's header.
  const tripId = await makeTrip();

  // Simulate the misconfigured-DB posture the strict loader guards against by deactivating the
  // band for the duration of this single checkout. Restored in finally — verify below.
  await db.execute(sql`UPDATE fee_bands SET is_active = false WHERE band_key = 'expert_concierge_booking'`);
  try {
    await db.execute(sql`DELETE FROM cart_items WHERE user_id = ${travelerId}`);
    // R149: the plan rides on the cart line (see `checkoutThroughRoute`).
    const addRes = await api("/api/cart", "POST", { serviceId, tripId });
    assert.equal(addRes.status, 201, `POST /api/cart must accept the fixture service: ${await addRes.clone().text()}`);

    const checkoutKey = `ppr-${RUN}-${crypto.randomUUID()}`;
    const res = await api("/api/checkout", "POST", { idempotencyKey: checkoutKey, tripId });
    const bodyText = await res.text();
    assert.equal(res.status, 500, `checkout with a concierge item and a missing band must 500 honestly, got ${res.status}: ${bodyText}`);
    const body = JSON.parse(bodyText);
    assert.match(
      String(body.message ?? ""),
      /Booking Concierge fee band not configured/,
      "the 500 must surface the strict loader's actionable message, not the generic 'Checkout failed'",
    );

    // The strict gate fires BEFORE any booking insert — no row may exist for this key.
    const r = await db.execute(sql`
      SELECT id FROM service_bookings WHERE idempotency_key LIKE ${checkoutKey + "%"}
    `);
    assert.equal(r.rows.length, 0, "a failed concierge-band gate must not stamp any booking row");
  } finally {
    await db.execute(sql`UPDATE fee_bands SET is_active = true WHERE band_key = 'expert_concierge_booking'`);
  }
  const restored = await db.execute(sql`
    SELECT is_active FROM fee_bands WHERE band_key = 'expert_concierge_booking'
  `);
  assert.equal((restored.rows[0] as any)?.is_active, true, "band must be reactivated after the gate test");
});

test("R5: provider-owned service routes through the provider-source branch (isProviderRole)", async () => {
  const price = 240;
  const serviceId = await makeService(price.toFixed(2), undefined, undefined, ids.provider);
  const expected = await recipeExpectation(price, undefined, { source: "provider", providerId: ids.provider });
  assert.ok(Number(expected.stamped) > 0, "provider-source recipe expectation must be a positive payout");

  // Belt-and-braces discriminator: the provider user carries a per-expert EXP-OVR override
  // (80%). The correct provider-source branch omits expertId so the override is IGNORED; the
  // historical misroute ({category, expertId: ownerId}) would APPLY it. If the two figures were
  // equal, this test could not distinguish the branches and the parity claim would be vacuous.
  const misrouted = await recipeExpectation(price, undefined, { source: "expert", expertId: ids.provider });
  assert.notEqual(
    expected.stamped,
    misrouted.stamped,
    "discriminator collapsed: provider-source figure equals the misrouted expert-branch figure — fix the fixture override",
  );

  const { row } = await checkoutThroughRoute(serviceId);
  assert.equal(
    Number(row.provider_earnings).toFixed(2),
    expected.stamped,
    "the route's stamped figure for a service_provider-owned item has DRIFTED from the provider-source recipe (isProviderRole branch misrouting?)",
  );
  assert.equal(Number(row.insurance_fee).toFixed(2), expected.insurance, "insurance_fee stamp must match the provider-source recipe");
  assert.equal(Number(row.platform_fee).toFixed(2), expected.platformFee, "platform_fee stamp must match the provider-source recipe");
  assert.equal(
    (Number(row.provider_earnings) + Number(row.platform_fee)).toFixed(2),
    Number(row.total_amount).toFixed(2),
    "earnings + platform take must reconstruct the charged amount",
  );
});

test("R6: fee-preview total equals what checkout charges — price + concierge + traveler fee, and NOT the withheld commission (ledger 2026-09-08-cart-fee-line)", async () => {
  const price = 140;
  const offeringTypeKey = await bookingConciergeOfferingTypeKey();
  // Service owned by the expert (no concierge offering type on provider path — tests the expert
  // booking_concierge path, which is the route's primary concierge scenario).
  const serviceId = await makeService(price.toFixed(2), undefined, offeringTypeKey);

  // Live concierge rate from fee_bands (no fee literal); must be positive so the preview figure
  // is distinguishable from a $0 concierge fee (misconfigured-band silent failure).
  const bandRow = await db.execute(sql`
    SELECT CAST(default_rate AS FLOAT) AS rate FROM fee_bands
    WHERE band_key = 'expert_concierge_booking' AND rate_type = 'percent' AND is_active = true
    LIMIT 1
  `);
  const conciergeRate = Number((bandRow.rows[0] as any)?.rate ?? 0);
  assert.ok(conciergeRate > 0, "expert_concierge_booking band must be active with a positive rate so the preview fee is discriminable");
  const expectedConciergeFee = price * conciergeRate;

  // The shared recipe gives the base platform-fee component (excludes concierge, same as R3).
  const expected = await recipeExpectation(price);

  // Traveler service fee (ruling 2026-09-02-traveler-fee-applies-everywhere): now a DISCLOSED line
  // AND a term of the quoted total. Server-derived from the traveler_service_fee band (no fee
  // literal), cap-aware — mirrors resolveTravelerServiceFee's own recipe (rate, capped by max_amount).
  const tfBandRow = await db.execute(sql`
    SELECT CAST(default_rate AS FLOAT) AS rate, CAST(max_amount AS FLOAT) AS max_amount
    FROM fee_bands
    WHERE band_key = 'traveler_service_fee' AND rate_type = 'percent' AND is_active = true
    LIMIT 1
  `);
  const tfRate = Number((tfBandRow.rows[0] as any)?.rate ?? 0);
  const tfCap = (tfBandRow.rows[0] as any)?.max_amount != null ? Number((tfBandRow.rows[0] as any).max_amount) : null;
  assert.ok(tfRate > 0, "traveler_service_fee band must be active with a positive rate so the preview fee is discriminable");
  const uncappedTravelerFee = price * tfRate;
  const expectedTravelerFee = tfCap !== null && uncappedTravelerFee > tfCap ? tfCap : uncappedTravelerFee;

  // Ledger 2026-09-08-cart-fee-line: the TRAVELER's total. `expected.platformFee` — the base
  // platform take plus insurance, both WITHHELD from `provider_earnings` — is deliberately NOT a
  // term. Written out as literal arithmetic rather than through `composeTravelerCharge`: an
  // expectation that calls the implementation cannot detect the implementation changing.
  const expectedTotal = price + expectedConciergeFee + expectedTravelerFee;
  // The PRE-A3 figure, kept as the discriminator below — this is what the route used to charge.
  const preRulingTotal = price + Number(expected.platformFee) + expectedConciergeFee + expectedTravelerFee;

  // Cart the service, then call the preview endpoint.
  await db.execute(sql`DELETE FROM cart_items WHERE user_id = ${travelerId}`);
  const addRes = await api("/api/cart", "POST", { serviceId });
  assert.equal(addRes.status, 201, `POST /api/cart must accept the fixture service: ${await addRes.clone().text()}`);

  const previewRes = await api("/api/cart/fee-preview", "GET");
  assert.equal(previewRes.status, 200, `GET /api/cart/fee-preview must return 200, got ${previewRes.status}: ${await previewRes.clone().text()}`);
  const preview = await previewRes.json() as {
    subtotal: number;
    platformFeeTotal: number;
    conciergeFeeTotal: number;
    travelerFee: number;
    total: number;
    itemCount: number;
  };

  assert.equal(preview.subtotal.toFixed(2), price.toFixed(2), "fee-preview subtotal must equal the item price");
  assert.equal(
    preview.platformFeeTotal.toFixed(2),
    Number(expected.platformFee).toFixed(2),
    "fee-preview platformFeeTotal must match the shared recipe (base platform take + insurance, concierge excluded)",
  );
  assert.equal(
    preview.conciergeFeeTotal.toFixed(2),
    expectedConciergeFee.toFixed(2),
    "fee-preview must expose the concierge facilitation fee separately so travelers are never surprised",
  );
  assert.equal(
    preview.travelerFee.toFixed(2),
    expectedTravelerFee.toFixed(2),
    "fee-preview must disclose the traveler service fee as its own line (ruling 2026-09-02) so travelers are never surprised",
  );
  assert.equal(
    preview.total.toFixed(2),
    expectedTotal.toFixed(2),
    "fee-preview total must equal subtotal + conciergeFeeTotal + travelerFee — matching what checkout would charge (ledger 2026-09-08-cart-fee-line)",
  );
  // THE WITHHELD TERMS ARE ABSENT. When the recipe's take is positive, the "old" total (price +
  // withheld commission + concierge + traveler fee) and the new total differ, so the comparison
  // discriminates. At the 0% beta take (ledger 2026-11-30-zero-platform-commission) there is no
  // withheld amount, both totals are the same number by construction, and the honest assertion is
  // that the total is exactly the three traveler-facing terms — said out loud, not weakened.
  const withheldTake = Number(expected.platformFee);
  if (withheldTake > 0) {
    assert.notEqual(
      preview.total.toFixed(2),
      preRulingTotal.toFixed(2),
      "fee-preview total still contains the provider's WITHHELD share (commission + insurance) — that is the double collection ledger 2026-09-08-cart-fee-line removes",
    );
  } else {
    assert.equal(
      preview.total.toFixed(2),
      expectedTotal.toFixed(2),
      "at a 0% take there is no withheld commission to double-collect: the total is exactly subtotal + concierge + traveler fee",
    );
  }
  const residue = preview.total - preview.subtotal - preview.conciergeFeeTotal - preview.travelerFee;
  assert.ok(
    Math.abs(residue) < 0.005,
    `fee-preview total must decompose EXACTLY into the three traveler-facing terms and nothing else; unexplained residue ${residue.toFixed(4)}`,
  );

  // Clean up the cart so subsequent tests start clean.
  await db.execute(sql`DELETE FROM cart_items WHERE user_id = ${travelerId}`);
});

test("R7: fee-preview with a concierge item and a missing band ⇒ machine-readable 503, never a $0 fee", async () => {
  const price = 110;
  const offeringTypeKey = await bookingConciergeOfferingTypeKey();
  const serviceId = await makeService(price.toFixed(2), undefined, offeringTypeKey);

  // Same misconfigured-DB posture as R4, but on the PREVIEW surface: the broken config must
  // surface BEFORE the traveler hits "Pay", not as a silent $0 concierge fee.
  await db.execute(sql`UPDATE fee_bands SET is_active = false WHERE band_key = 'expert_concierge_booking'`);
  try {
    await db.execute(sql`DELETE FROM cart_items WHERE user_id = ${travelerId}`);
    const addRes = await api("/api/cart", "POST", { serviceId });
    assert.equal(addRes.status, 201, `POST /api/cart must accept the fixture service: ${await addRes.clone().text()}`);

    const previewRes = await api("/api/cart/fee-preview", "GET");
    const bodyText = await previewRes.text();
    assert.equal(
      previewRes.status,
      503,
      `fee-preview with a concierge item and a missing band must 503 (parallel to R4's checkout posture), got ${previewRes.status}: ${bodyText}`,
    );
    const body = JSON.parse(bodyText);
    assert.equal(
      body.error,
      "concierge_fee_unconfigured",
      "the 503 must carry the machine-readable code the cart UI keys off",
    );
    assert.ok(String(body.message ?? "").length > 0, "the 503 must carry an actionable human-readable message");
  } finally {
    await db.execute(sql`UPDATE fee_bands SET is_active = true WHERE band_key = 'expert_concierge_booking'`);
    await db.execute(sql`DELETE FROM cart_items WHERE user_id = ${travelerId}`).catch(() => {});
  }

  // Sanity: with the band restored, the SAME cart previews cleanly with a positive concierge fee
  // — proving the 503 above was the band posture, not some unrelated breakage.
  const addRes2 = await api("/api/cart", "POST", { serviceId });
  assert.equal(addRes2.status, 201, `POST /api/cart must accept the fixture service after restore: ${await addRes2.clone().text()}`);
  const okRes = await api("/api/cart/fee-preview", "GET");
  assert.equal(okRes.status, 200, `fee-preview must recover once the band is restored, got ${okRes.status}: ${await okRes.clone().text()}`);
  const ok = await okRes.json() as { conciergeFeeTotal: number };
  assert.ok(ok.conciergeFeeTotal > 0, "restored band must yield a positive concierge fee in the preview");
  await db.execute(sql`DELETE FROM cart_items WHERE user_id = ${travelerId}`);
});
