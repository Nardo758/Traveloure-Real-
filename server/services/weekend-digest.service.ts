/**
 * Weekend digest (#7): preferences, unsubscribe and the weekly job. The rules are `@shared/weekend-digest`; the email
 * is `weekend-digest-email.ts`; this module does the reads and writes.
 *
 * Never twice in a week: the job inserts the account's ledger row (unique on account and week) BEFORE it composes
 * anything, so a retry, a second server or a late trigger finds the row and sends nothing more. The outbox dedupe key
 * is the second layer. A crash after the claim costs that account one week; it is never repaired by sending again.
 *
 * Never an empty email: a city with no weekend event sends nothing to anyone that week.
 * Never on by default: only an account whose saved preference is an explicit yes is read by the job.
 */
import { and, asc, eq, isNull, lte, sql } from "drizzle-orm";
import { db } from "../db";
import { cityEvents, cityNeighborhoods, users, weekendDigestSends } from "@shared/schema";
import { isRenderableCityEvent, localDate, type CityEventCard } from "@shared/city-events";
import { OPERATING_MARKETS } from "@shared/operating-markets";
import {
  WEEKEND_DIGEST_EMAIL_TYPE,
  WEEKEND_DIGEST_PREFERENCE_KEY,
  digestDedupeKey,
  digestHasEnoughEvents,
  digestMarket,
  digestPlanBlock,
  digestVariantFor,
  digestWindowAt,
  maskEmail,
  nextDigestSendDate,
  nextWeekendDigestPreference,
  readWeekendDigestPreference,
  selectDigestEvents,
  type DigestPlanInput,
  type DigestPreferenceRefusal,
  type DigestSkipReason,
  type DigestWindow,
  type WeekendDigestBody,
  type WeekendDigestPreference,
} from "@shared/weekend-digest";
import { sharedByCreditsFor, toCityEventCard } from "./city-events.service";
import { getAppBaseUrl } from "./email.service";
import { readMarketingEmailFooter, renderMarketingEmailFooter, logMarketingEmailSkip } from "./marketing-email-footer";
import { updateUserPreferences } from "./user-preferences-writer";
import { composeWeekendDigestEmail } from "./weekend-digest-email";
import { verifyWeekendDigestToken, weekendDigestUnsubscribePath } from "./weekend-digest-token";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const DIGEST_UNSUBSCRIBED_REASON = "weekend_digest_unsubscribed";
export const DIGEST_CITY_CHANGED_REASON = "weekend_digest_city_changed";

/** Cancel this account's digests that are queued and not sent. Runs inside the preferences write. */
async function cancelQueuedDigests(tx: Tx, userId: string, reason: string): Promise<void> {
  await tx.execute(sql`
    UPDATE email_outbox SET status = 'cancelled', retry_after = NULL, last_error = ${reason}, updated_at = NOW()
    WHERE email_type = ${WEEKEND_DIGEST_EMAIL_TYPE}
      AND metadata->>'userId' = ${userId}
      AND status IN ('pending', 'failed', 'held')
  `);
}

interface AccountRow {
  id: string;
  email: string | null;
  notificationEmail: string | null;
  emailVerified: Date | null;
  preferences: unknown;
}

async function loadAccount(userId: string): Promise<AccountRow | null> {
  const [row] = await db
    .select({ id: users.id, email: users.email, notificationEmail: users.notificationEmail, emailVerified: users.emailVerified, preferences: users.preferences })
    .from(users)
    .where(eq(users.id, userId));
  return row ?? null;
}

const sendAddress = (a: Pick<AccountRow, "email" | "notificationEmail">) => (a.notificationEmail ?? "").trim() || (a.email ?? "").trim();

export interface WeekendDigestState {
  enabled: boolean;
  marketKey: string | null;
  cityName: string | null;
  emailVerified: boolean;
  /** Masked. The page never needs the whole address. */
  sentTo: string;
  /** The next Thursday a digest can go out for the chosen city, as a local date; null with no city. */
  nextSendDate: string | null;
  cities: { marketKey: string; cityName: string }[];
}

function stateOf(account: AccountRow, preference: WeekendDigestPreference | null, now: Date): WeekendDigestState {
  const market = digestMarket(preference?.marketKey ?? null);
  return {
    enabled: preference?.enabled === true,
    marketKey: market?.marketKey ?? null,
    cityName: market?.cityName ?? null,
    emailVerified: account.emailVerified != null,
    sentTo: maskEmail(sendAddress(account)),
    nextSendDate: market ? nextDigestSendDate(now, market.timeZone) : null,
    cities: OPERATING_MARKETS.map((m) => digestMarket(m.marketKey)).filter((m): m is NonNullable<typeof m> => !!m).map((m) => ({ marketKey: m.marketKey, cityName: m.cityName })),
  };
}

/** The session account's digest setting. Null when the account does not exist. */
export async function getWeekendDigestState(userId: string, now: Date = new Date()): Promise<WeekendDigestState | null> {
  const account = await loadAccount(userId);
  if (!account) return null;
  return stateOf(account, readWeekendDigestPreference(account.preferences), now);
}

export type SaveDigestResult =
  | { ok: true; state: WeekendDigestState }
  | { ok: false; reason: DigestPreferenceRefusal | "not_found" };

/**
 * Save the session account's setting. Turning it on needs a verified address and a city we run. Turning it off, or
 * changing the city, cancels a queued digest in the same transaction as the preference write.
 */
export async function saveWeekendDigest(userId: string, body: WeekendDigestBody, now: Date = new Date()): Promise<SaveDigestResult> {
  const account = await loadAccount(userId);
  if (!account) return { ok: false, reason: "not_found" };
  type Outcome = { saved: WeekendDigestPreference | null; refusal: DigestPreferenceRefusal | null; cancel: string | null };
  const outcome = await updateUserPreferences<Outcome>(
    userId,
    (current) => {
      const before = readWeekendDigestPreference(current);
      const next = nextWeekendDigestPreference({ current, body, emailVerified: account.emailVerified != null, now });
      if (!next.ok) return { preferences: current, result: { saved: null, refusal: next.reason, cancel: null } };
      const cancel = !next.preference.enabled
        ? DIGEST_UNSUBSCRIBED_REASON
        : before && before.marketKey !== next.preference.marketKey
          ? DIGEST_CITY_CHANGED_REASON
          : null;
      return { preferences: { ...current, [WEEKEND_DIGEST_PREFERENCE_KEY]: next.preference }, result: { saved: next.preference, refusal: null, cancel } };
    },
    async (tx, result) => {
      if (result.cancel) await cancelQueuedDigests(tx, userId, result.cancel);
    },
  );
  if (!outcome) return { ok: false, reason: "not_found" };
  if (outcome.refusal || !outcome.saved) return { ok: false, reason: outcome.refusal ?? "city_required" };
  return { ok: true, state: stateOf(account, outcome.saved, now) };
}

export type DigestUnsubscribeView =
  | { status: "invalid" }
  | { status: "subscribed" | "already" | "done"; cityName: string | null; marketKey: string | null; maskedEmail: string };

/** What the unsubscribe page shows for a token. Reads only; opening the link changes nothing. */
export async function readDigestUnsubscribe(token: unknown): Promise<DigestUnsubscribeView> {
  const userId = verifyWeekendDigestToken(token);
  const account = userId ? await loadAccount(userId) : null;
  if (!account) return { status: "invalid" };
  const preference = readWeekendDigestPreference(account.preferences);
  const market = digestMarket(preference?.marketKey ?? null);
  return {
    status: preference?.enabled === true ? "subscribed" : "already",
    cityName: market?.cityName ?? null,
    marketKey: market?.marketKey ?? null,
    maskedEmail: maskEmail(sendAddress(account)),
  };
}

/**
 * Stop the digest for the token's account. The token can stop it and never start it. An account that never had the
 * digest on is "already": no preference is written for someone who never asked.
 */
export async function unsubscribeDigestByToken(token: unknown): Promise<DigestUnsubscribeView> {
  const before = await readDigestUnsubscribe(token);
  if (before.status !== "subscribed") return before;
  const userId = verifyWeekendDigestToken(token)!;
  await updateUserPreferences<boolean>(
    userId,
    (current) => {
      const saved = readWeekendDigestPreference(current);
      if (!saved || !saved.enabled) return { preferences: current, result: false };
      return { preferences: { ...current, [WEEKEND_DIGEST_PREFERENCE_KEY]: { ...saved, enabled: false } }, result: true };
    },
    async (tx, changed) => {
      if (changed) await cancelQueuedDigests(tx, userId, DIGEST_UNSUBSCRIBED_REASON);
    },
  );
  return { ...before, status: "done" };
}

// ---- The weekly job ----

/** The city's public events that can be in this week's digest, as cards with the local expert credit attached. */
export async function loadDigestEvents(market: { marketKey: string; cityName: string; timeZone: string }, window: DigestWindow, now: Date): Promise<CityEventCard[]> {
  const until = new Date(window.expiresAt.getTime() + 2 * 86_400_000);
  const since = new Date(now.getTime() - 86_400_000);
  const rows = await db
    .select()
    .from(cityEvents)
    .where(
      and(
        sql`lower(${cityEvents.city}) = lower(${market.cityName})`,
        sql`COALESCE(${cityEvents.endsAt}, ${cityEvents.startsAt}) >= ${since}`,
        lte(cityEvents.startsAt, until),
        isNull(cityEvents.withdrawnAt),
      ),
    )
    .orderBy(asc(cityEvents.startsAt));
  const renderable = rows.filter((r) => isRenderableCityEvent(r));
  const hoodIds = Array.from(new Set(renderable.map((r) => r.neighbourhoodId).filter((x): x is string => !!x)));
  const hoodNames = new Map<string, string>();
  if (hoodIds.length > 0) {
    const hoods = await db.select({ id: cityNeighborhoods.id, name: cityNeighborhoods.name }).from(cityNeighborhoods);
    for (const h of hoods) if (hoodIds.includes(h.id)) hoodNames.set(h.id, h.name);
  }
  const credits = await sharedByCreditsFor(renderable);
  const today = localDate(now, market.timeZone);
  return renderable
    .map((r) => {
      const card = toCityEventCard(r, r.neighbourhoodId ? hoodNames.get(r.neighbourhoodId) ?? null : null, now, null, market.timeZone);
      const credit = r.sourceId ? credits.get(r.sourceId) : undefined;
      return credit ? { ...card, sharedBy: credit } : card;
    })
    .filter((c) => c.lastDate >= today);
}

/** The account's own plans in the city, with the count of items that can be booked and are not booked yet. */
export async function loadDigestPlans(userId: string, marketKey: string): Promise<DigestPlanInput[]> {
  const result = await db.execute(sql`
    SELECT t.id, t.title, t.destination, t.market_slug, t.start_date, t.end_date, t.dates_confirmed_at, t.timezone,
      (SELECT count(*)::int FROM itinerary_items i
        WHERE i.trip_id = t.id
          AND i.routing_status <> 'purchased'
          AND (i.provider_service_id IS NOT NULL OR i.affiliate_product_id IS NOT NULL)) AS to_book
    FROM trips t
    WHERE t.user_id = ${userId} AND t.market_slug = ${marketKey}
  `);
  return (result.rows as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    title: (r.title as string | null) ?? null,
    destination: (r.destination as string | null) ?? null,
    marketSlug: (r.market_slug as string | null) ?? null,
    startDate: (r.start_date as string | Date | null) ?? null,
    endDate: (r.end_date as string | Date | null) ?? null,
    datesConfirmedAt: (r.dates_confirmed_at as string | Date | null) ?? null,
    timezone: (r.timezone as string | null) ?? null,
    toBook: Number(r.to_book ?? 0),
  }));
}

/** Claim the account's week. True only for the caller that inserted the row; the unique index is the guard. */
async function claimDigestWeek(userId: string, marketKey: string, weekKey: string, variant: string): Promise<string | null> {
  const inserted = await db
    .insert(weekendDigestSends)
    .values({ userId, marketKey, weekKey, variant, status: "claimed" })
    .onConflictDoNothing({ target: [weekendDigestSends.userId, weekendDigestSends.weekKey] })
    .returning({ id: weekendDigestSends.id });
  return inserted[0]?.id ?? null;
}

async function settleDigest(id: string, values: { status: "queued" | "skipped"; skipReason?: DigestSkipReason; eventCount?: number; outboxId?: number | null }): Promise<void> {
  await db
    .update(weekendDigestSends)
    .set({
      status: values.status,
      skipReason: values.skipReason ?? null,
      eventCount: values.eventCount ?? null,
      outboxId: values.outboxId ?? null,
      queuedAt: values.status === "queued" ? new Date() : null,
    })
    .where(and(eq(weekendDigestSends.id, id), eq(weekendDigestSends.status, "claimed")));
}

export interface DigestCityRun {
  marketKey: string;
  weekKey: string;
  events: number;
  subscribers: number;
  queued: number;
  alreadyHandled: number;
  skipped: number;
  /** Set when the whole city sent nothing: no_events or footer_missing. */
  skipReason?: DigestSkipReason;
}

export interface WeekendDigestRun {
  ranAt: string;
  /** Cities inside their send window on this run. A city outside it is not listed. */
  cities: DigestCityRun[];
  queued: number;
}

/**
 * One pass. For each city inside its Thursday evening window: read the weekend's events once, stop if there are none,
 * then for each account with the digest on for that city claim the week, compose and queue. Safe to run every hour.
 */
export async function runWeekendDigest(options: { now?: Date } = {}): Promise<WeekendDigestRun> {
  const now = options.now ?? new Date();
  const { enqueueEmail } = await import("./email-outbox.service");
  const baseUrl = getAppBaseUrl().replace(/\/$/, "");
  const run: WeekendDigestRun = { ranAt: now.toISOString(), cities: [], queued: 0 };

  for (const entry of OPERATING_MARKETS) {
    const market = digestMarket(entry.marketKey);
    const window = market ? digestWindowAt(now, market.timeZone) : null;
    if (!market || !window) continue;
    const city: DigestCityRun = { marketKey: market.marketKey, weekKey: window.weekKey, events: 0, subscribers: 0, queued: 0, alreadyHandled: 0, skipped: 0 };
    run.cities.push(city);

    const events = selectDigestEvents(await loadDigestEvents(market, window, now), window);
    city.events = events.length;
    if (!digestHasEnoughEvents(events.length)) {
      city.skipReason = "no_events";
      continue;
    }

    const subscribers = await db.execute(sql`
      SELECT id, email, notification_email, email_verified FROM users
      WHERE preferences->${WEEKEND_DIGEST_PREFERENCE_KEY}->>'enabled' = 'true'
        AND preferences->${WEEKEND_DIGEST_PREFERENCE_KEY}->>'marketKey' = ${market.marketKey}
      ORDER BY id
    `);
    const rows = subscribers.rows as { id: string; email: string | null; notification_email: string | null; email_verified: Date | string | null }[];
    city.subscribers = rows.length;
    if (rows.length === 0) continue;

    const identity = await readMarketingEmailFooter();
    if (!identity.ok) {
      logMarketingEmailSkip(WEEKEND_DIGEST_EMAIL_TYPE, identity.reason);
      city.skipReason = "footer_missing";
      continue;
    }

    for (const row of rows) {
      const variant = digestVariantFor({ userId: row.id });
      const claimId = await claimDigestWeek(row.id, market.marketKey, window.weekKey, variant);
      if (!claimId) {
        city.alreadyHandled += 1;
        continue;
      }
      const to = sendAddress({ email: row.email, notificationEmail: row.notification_email });
      const refusal: DigestSkipReason | null = row.email_verified == null ? "unverified_email" : !to ? "no_address" : null;
      if (refusal) {
        await settleDigest(claimId, { status: "skipped", skipReason: refusal });
        city.skipped += 1;
        continue;
      }
      const unsubscribeUrl = `${baseUrl}${weekendDigestUnsubscribePath(row.id)}`;
      const message = composeWeekendDigestEmail({
        cityName: market.cityName,
        marketKey: market.marketKey,
        window,
        events,
        plan: digestPlanBlock(await loadDigestPlans(row.id, market.marketKey), market.marketKey, now, market.timeZone),
        variant,
        baseUrl,
        unsubscribeUrl,
        footer: renderMarketingEmailFooter(identity.footer, unsubscribeUrl),
      });
      if (!message) {
        await settleDigest(claimId, { status: "skipped", skipReason: "no_events" });
        city.skipped += 1;
        continue;
      }
      const outboxId = await enqueueEmail({
        to,
        subject: message.subject,
        html: message.html,
        text: message.text,
        emailType: WEEKEND_DIGEST_EMAIL_TYPE,
        metadata: {
          dedupeKey: digestDedupeKey(row.id, window.weekKey),
          userId: row.id,
          marketKey: market.marketKey,
          weekKey: window.weekKey,
          variant,
          digestExpiresAt: window.expiresAt.toISOString(),
        },
      });
      await settleDigest(claimId, { status: "queued", eventCount: message.eventCount, outboxId });
      city.queued += 1;
      run.queued += 1;
    }
  }
  return run;
}
