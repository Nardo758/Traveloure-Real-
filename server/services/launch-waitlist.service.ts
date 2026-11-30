// LW-1c (ledger `2026-10-16-lw1c-kyoto-waitlist`): the ONE writer of `launch_waitlist` and the admin reads.
// Raw SQL against migration 381's tables (`launch_waitlist`, `consent_texts`).
//
//   - One row per (email, market, role) after migration 445: a repeat of the SAME role UPDATES that row.
//     A different role for the same address and market is its own row.
//   - The FIRST sign-up's source is kept: a later visit through a different door does not rewrite where the person
//     came from. The latest submission's role and answers replace the earlier ones ("a repeat sign-up updates the
//     answers"), and the other role's fields are set NULL, so a row only ever carries its own role's answers.
//   - Consent is an opt-in, not a gate (Launch ruling 1): ticking stamps consent_at and names the consent version;
//     a repeat sign-up without the tick never clears an earlier consent. Unsubscribe is the withdrawal:
//     it sets revoked_at on every consent_records row for that waitlist id and launch_waitlist.unsubscribed_at.
//     A later join of the same role clears unsubscribed_at (Leon, Nov 11, 2026: leave, then rejoin).
//   - The caller learns nothing about whether the address was already on the list.
import crypto from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import { db } from "../db";
import { accessAuditLogs } from "@shared/schema";
import { waitlistUnsubscribeUrl } from "./waitlist-unsubscribe-token";
import { composeWaitlistOpenEmail } from "./waitlist-open-email";
import { getAppBaseUrl } from "./email.service";
import {
  WAITLIST_QA_EMAIL_DOMAIN,
  WAITLIST_SEARCH_LIMIT,
  WAITLIST_CONSENT_KEY,
  WAITLIST_MARKETING_CONSENT_KEY,
  WAITLIST_MARKETING_CONSENT_LINE,
  WAITLIST_MARKETING_CONSENT_VERSION,
  WAITLIST_EXPERT_LINK_SOURCE,
  WAITLIST_MARKET_OPTIONS,
  waitlistCityName,
  waitlistConsentTextForRole,
  waitlistConsentVersionForRole,
  normalizeWaitlistEmail,
  normalizeWaitlistSource,
  waitlistLanguagesList,
  WAITLIST_PROVIDER_SIGNUP_SOURCE,
  type WaitlistJoinBody,
  type WaitlistMarketOpenedRole,
} from "@shared/launch-waitlist";
import type { ProviderSignupFields } from "@shared/launch-signup";

type SqlClient = Pick<typeof db, "execute">;

/** WL-B: a text[] value. drizzle's `sql` would spread a JS array into separate parameters, so it is built here. */
function textArray(list: string[] | null): SQL {
  return list && list.length ? sql`ARRAY[${sql.join(list.map((l) => sql`${l}`), sql`, `)}]::text[]` : sql`NULL::text[]`;
}

/**
 * Records the market's consent wording once (ON CONFLICT DO NOTHING on (consent_key, version)); returns its version.
 * LW-2: one row per market, version `f1-2026-10-15:<market>`, body the exact text shown beside that city's tick.
 */
export async function ensureConsentText(marketSlug: string, role: WaitlistJoinBody["role"] = "traveler", exec: SqlClient = db): Promise<string> {
  const version = waitlistConsentVersionForRole(role ?? "traveler", marketSlug);
  await exec.execute(sql`
    INSERT INTO consent_texts (id, consent_key, version, body, created_at)
    VALUES (gen_random_uuid(), ${WAITLIST_CONSENT_KEY}, ${version}, ${waitlistConsentTextForRole(role ?? "traveler", marketSlug)}, NOW())
    ON CONFLICT (consent_key, version) DO NOTHING
  `);
  return version;
}

/**
 * Row 294: record the approved news sentence once. ON CONFLICT DO NOTHING on (consent_key, version),
 * so a second boot is a no-op and a stored body is never edited. A new sentence is a new version
 * (`WAITLIST_MARKETING_CONSENT_VERSION`); the previous version's row is left as stored.
 * The join path does not call this: a tick writes a consent row only when a version is already
 * present (a missing seed stores nothing), and it keeps that row's own consented_at.
 */
export async function ensureMarketingConsentText(exec: SqlClient = db): Promise<string> {
  await exec.execute(sql`
    INSERT INTO consent_texts (id, consent_key, version, body, created_at)
    VALUES (
      gen_random_uuid(),
      ${WAITLIST_MARKETING_CONSENT_KEY},
      ${WAITLIST_MARKETING_CONSENT_VERSION},
      ${WAITLIST_MARKETING_CONSENT_LINE},
      NOW()
    )
    ON CONFLICT (consent_key, version) DO NOTHING
  `);
  return WAITLIST_MARKETING_CONSENT_VERSION;
}

/**
 * The news sentence's version, if it has been seeded. Absent means a ticked box writes nothing.
 */
async function marketingTextVersion(exec: SqlClient): Promise<string | null> {
  const found = await exec.execute(sql`
    SELECT version FROM consent_texts
    WHERE consent_key = ${WAITLIST_MARKETING_CONSENT_KEY}
      AND version IS NOT NULL
      AND btrim(version) <> ''
    ORDER BY created_at DESC NULLS LAST
    LIMIT 1
  `);
  const version = (found.rows?.[0] as { version?: unknown } | undefined)?.version;
  return typeof version === "string" && version.trim() !== "" ? version.trim() : null;
}

/**
 * One consent_records row. A repeat tick keeps the first consented_at and the first text version,
 * and never clears revoked_at (re-consent after revoke is not this rail).
 */
async function writeConsentRow(
  exec: SqlClient,
  row: { waitlistId: string; marketSlug: string; consentKey: string; version: string },
): Promise<void> {
  await exec.execute(sql`
    INSERT INTO consent_records
      (id, waitlist_id, market_slug, consent_key, consent_text_version, consented_at, revoked_at, created_at)
    VALUES
      (gen_random_uuid()::text, ${row.waitlistId}, ${row.marketSlug}, ${row.consentKey}, ${row.version}, NOW(), NULL, NOW())
    ON CONFLICT (waitlist_id, consent_key) DO UPDATE SET
      consented_at = COALESCE(consent_records.consented_at, EXCLUDED.consented_at),
      consent_text_version = CASE
        WHEN consent_records.consented_at IS NULL THEN EXCLUDED.consent_text_version
        ELSE consent_records.consent_text_version
      END
  `);
}

/** A credit the server resolved from a short link (`resolveWaitlistReferral`), never from a request body. */
export interface WaitlistCredit {
  referrerUserId: string;
  shortLinkCode: string;
}

/**
 * `credit` (LW-1d) stamps `referrer_user_id`, `short_link_code` and `source = expert_link` on a NEW row. Like the
 * first source, the first credit is kept: a repeat sign-up never writes the credit columns.
 */
export async function joinWaitlist(
  body: Omit<WaitlistJoinBody, "homepage" | "ref">,
  marketSlug: string,
  credit: WaitlistCredit | null = null,
): Promise<{ inserted: boolean }> {
  return db.transaction((tx) => upsertWaitlistRow(tx, body, marketSlug, credit));
}

/**
 * WAIT-1 (ledger `2026-11-04-wait1-all-markets`): one sign-up for one or more markets — ONE row per (email, market),
 * each upserted and given its own consent rows exactly as a single-market join, all inside ONE transaction (a failure
 * writes none of them). Returns which markets were newly inserted.
 */
export async function joinWaitlistMarkets(
  body: Omit<WaitlistJoinBody, "homepage" | "ref" | "market" | "markets">,
  marketSlugs: readonly string[],
  credit: WaitlistCredit | null = null,
): Promise<Array<{ marketSlug: string; inserted: boolean }>> {
  return db.transaction(async (tx) => {
    const out: Array<{ marketSlug: string; inserted: boolean }> = [];
    for (const marketSlug of marketSlugs) {
      const { inserted } = await upsertWaitlistRow(tx, body, marketSlug, credit);
      out.push({ marketSlug, inserted });
    }
    return out;
  });
}

async function upsertWaitlistRow(
  tx: any,
  body: Omit<WaitlistJoinBody, "homepage" | "ref">,
  marketSlug: string,
  credit: WaitlistCredit | null,
): Promise<{ inserted: boolean }> {
  const email = normalizeWaitlistEmail(body.email);
  const role = body.role ?? "traveler";
  const traveler = role === "traveler";
  const source = credit ? WAITLIST_EXPERT_LINK_SOURCE : normalizeWaitlistSource(body.source, marketSlug);
  const referrerUserId = credit?.referrerUserId ?? null;
  const shortLinkCode = credit?.shortLinkCode ?? null;
  const consent = body.consent === true;
  // Omitted marketingConsent is false (no consent row). A tick writes a row only when the seeded text exists.
  const marketingConsent = body.marketingConsent === true;
  const tripType = traveler ? body.tripType ?? null : null;
  const roughMonth = traveler ? body.roughMonth ?? null : null;
  const worry = traveler && body.worry?.trim() ? body.worry.trim() : null;
  const expert = role === "expert";
  const contactName = traveler ? null : body.contactName?.trim() || null;
  const businessName = traveler || expert ? null : body.businessName?.trim() || null;
  const serviceType = traveler || expert ? null : body.serviceType ?? null;
  // LC-1b: the optional "somewhere else" note. `area` is the existing varchar(120); NULL = not answered.
  // WL-B: an expert's "City you know best" is the row's market (the picker), so nothing is written on `area`.
  const area = expert ? null : body.otherCity?.trim() ? body.otherCity.trim() : null;
  // WL-B: an expert's languages and link use the existing `languages` / `website` columns; NULL = not answered.
  const languages = expert ? waitlistLanguagesList(body.languages) : null;
  const website = expert ? body.link?.trim() || null : null;
  // `created_at` is written only on insert. A repeat sets `updated_at` and leaves `created_at`, so the two
  // are equal only when this statement born the row. That is the invite's once-per-sign-up gate (S-22).
  // Consent rows are written in the SAME transaction as the upsert. An unticked box writes nothing.
  {
    const consentVersion = consent ? await ensureConsentText(marketSlug, role, tx) : null;
    const marketingVersion = marketingConsent ? await marketingTextVersion(tx) : null;
    const written = await tx.execute(sql`
      INSERT INTO launch_waitlist
        (id, email, market_slug, role, source, trip_type, rough_month, worry,
         contact_name, business_name, service_type, area, referrer_user_id, short_link_code,
         consent_at, consent_text_version, created_at, updated_at${expert ? sql`, website, languages` : sql``})
      VALUES
        (gen_random_uuid(), ${email}, ${marketSlug}, ${role}, ${source}, ${tripType}, ${roughMonth}, ${worry},
         ${contactName}, ${businessName}, ${serviceType}, ${area}, ${referrerUserId}, ${shortLinkCode},
         CASE WHEN ${consent} THEN NOW() ELSE NULL END, ${consentVersion}, NOW(), NOW()${expert ? sql`, ${website}, ${textArray(languages)}` : sql``})
      ON CONFLICT (email, market_slug, role) DO UPDATE SET
        updated_at           = NOW(),
        unsubscribed_at      = NULL,
        trip_type            = EXCLUDED.trip_type,
        rough_month          = EXCLUDED.rough_month,
        worry                = EXCLUDED.worry,
        contact_name         = EXCLUDED.contact_name,
        business_name        = EXCLUDED.business_name,
        service_type         = EXCLUDED.service_type,
        area                 = EXCLUDED.area,${expert ? sql`
        website              = EXCLUDED.website,
        languages            = EXCLUDED.languages,` : sql``}
        consent_text_version = CASE WHEN launch_waitlist.consent_at IS NULL THEN EXCLUDED.consent_text_version ELSE launch_waitlist.consent_text_version END,
        consent_at           = COALESCE(launch_waitlist.consent_at, EXCLUDED.consent_at)
      RETURNING id, created_at, updated_at
    `);
    const row = written.rows[0] as { id?: string; created_at?: Date | string; updated_at?: Date | string } | undefined;
    const waitlistId = row?.id ? String(row.id) : null;
    if (waitlistId && consent && consentVersion) {
      await writeConsentRow(tx, {
        waitlistId,
        marketSlug,
        consentKey: WAITLIST_CONSENT_KEY,
        version: consentVersion,
      });
    }
    if (waitlistId && marketingConsent && marketingVersion) {
      await writeConsentRow(tx, {
        waitlistId,
        marketSlug,
        consentKey: WAITLIST_MARKETING_CONSENT_KEY,
        version: marketingVersion,
      });
    }
    const created = row?.created_at ? new Date(row.created_at).getTime() : NaN;
    const updated = row?.updated_at ? new Date(row.updated_at).getTime() : NaN;
    return { inserted: Number.isFinite(created) && created === updated };
  }
}

/**
 * WL-B, option (c) (Leon, Oct 30, 2026): a NEW provider account's light sign-up fields, on its launch-market waitlist
 * row (role `provider`). Business name, category (`service_type`), city (`area`), website and languages. Consent is
 * not touched: an account is not a tick on the waitlist box. A repeat keeps the first `source` and any consent.
 */
export async function recordProviderSignup(input: {
  email: string;
  contactName: string | null;
  fields: ProviderSignupFields;
  marketSlug: string;
}): Promise<void> {
  const email = normalizeWaitlistEmail(input.email);
  const f = input.fields;
  await db.execute(sql`
    INSERT INTO launch_waitlist
      (id, email, market_slug, role, source, contact_name, business_name, service_type, area, website, languages,
       created_at, updated_at)
    VALUES
      (gen_random_uuid(), ${email}, ${input.marketSlug}, 'provider', ${WAITLIST_PROVIDER_SIGNUP_SOURCE},
       ${input.contactName}, ${f.businessName.trim()}, ${f.category}, ${f.city.trim()}, ${f.website?.trim() || null},
       ${textArray(waitlistLanguagesList(f.languages))}, NOW(), NOW())
    ON CONFLICT (email, market_slug, role) DO UPDATE SET
      updated_at    = NOW(),
      unsubscribed_at = NULL,
      contact_name  = EXCLUDED.contact_name,
      business_name = EXCLUDED.business_name,
      service_type  = EXCLUDED.service_type,
      area          = EXCLUDED.area,
      website       = EXCLUDED.website,
      languages     = EXCLUDED.languages
  `);
}

/**
 * LW-1e: the SQL twin of `isWaitlistQaEmail` — a row on the QA domain. Computed from the address (no stored column
 * yet), so a QA row is flagged from its insert. Counts and the default export leave these rows out.
 */
function isQaSql(emailColumn: SQL): SQL {
  return sql`(lower(${emailColumn}) LIKE ${`%@${WAITLIST_QA_EMAIL_DOMAIN}`})`;
}
const QA = isQaSql(sql.raw("email"));
const QA_W = isQaSql(sql.raw("w.email"));

/**
 * LW-1e: export timestamps as ISO-8601 with an explicit offset. The columns are `timestamp` without a zone, written
 * by `NOW()` in the connection's own zone, so each value is read back in that zone and rendered in UTC as
 * `YYYY-MM-DDTHH:MM:SS+00:00`. NULL stays NULL (an empty cell), never a made-up date.
 */
function isoUtc(column: string): SQL {
  return sql.raw(
    `to_char((${column} AT TIME ZONE current_setting('TimeZone')) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"+00:00"')`,
  );
}

export interface WaitlistCount { key: string; count: number }
/** One expert credited through their short link (LW-1d): the referrer's id and handle (null when unclaimed). */
export interface WaitlistReferrerCount { referrerUserId: string; handle: string | null; count: number }
export interface WaitlistCounts {
  marketSlug: string | null;
  referrers: WaitlistReferrerCount[];
  travelers: { total: number; consented: number; byTripType: WaitlistCount[]; bySource: WaitlistCount[] };
  providers: { total: number; consented: number; byServiceType: WaitlistCount[] };
  /** LW-1e: QA rows (QA-domain addresses) in the market, left out of every number above. */
  qaExcluded: number;
  /** LW-2: every market's travelers and providers, QA rows left out — operating markets first, in their order. */
  byMarket: WaitlistMarketCount[];
}
export interface WaitlistMarketCount { marketSlug: string; travelers: number; providers: number }

async function grouped(column: "trip_type" | "service_type" | "source", role: "traveler" | "provider", marketSlug: string | null): Promise<WaitlistCount[]> {
  const market = marketSlug ? sql`AND market_slug = ${marketSlug}` : sql``;
  const r = await db.execute(sql`
    SELECT COALESCE(${sql.raw(column)}, 'not_answered') AS key, COUNT(*)::int AS count
    FROM launch_waitlist WHERE COALESCE(role, 'traveler') = ${role} ${market} AND NOT ${QA}
    GROUP BY 1 ORDER BY 2 DESC, 1
  `);
  return (r.rows as any[]).map((row) => ({ key: String(row.key), count: Number(row.count) }));
}

async function totals(role: "traveler" | "provider", marketSlug: string | null) {
  const market = marketSlug ? sql`AND market_slug = ${marketSlug}` : sql``;
  const r = await db.execute(sql`
    SELECT COUNT(*)::int AS total, COUNT(consent_at)::int AS consented
    FROM launch_waitlist WHERE COALESCE(role, 'traveler') = ${role} ${market} AND NOT ${QA}
  `);
  const t = (r.rows[0] as any) ?? {};
  return { total: Number(t.total ?? 0), consented: Number(t.consented ?? 0) };
}

/** Counts by trip type and role; provider rows are counted apart and never in the traveler numbers. */
async function referrerCounts(marketSlug: string | null): Promise<WaitlistReferrerCount[]> {
  const market = marketSlug ? sql`AND w.market_slug = ${marketSlug}` : sql``;
  const r = await db.execute(sql`
    SELECT w.referrer_user_id, u.handle, COUNT(*)::int AS count
    FROM launch_waitlist w LEFT JOIN users u ON u.id = w.referrer_user_id
    WHERE w.referrer_user_id IS NOT NULL ${market} AND NOT ${QA_W}
    GROUP BY 1, 2 ORDER BY 3 DESC, 1
  `);
  return (r.rows as any[]).map((row) => ({
    referrerUserId: String(row.referrer_user_id),
    handle: row.handle === null || row.handle === undefined ? null : String(row.handle),
    count: Number(row.count),
  }));
}

async function qaCount(marketSlug: string | null): Promise<number> {
  const market = marketSlug ? sql`AND market_slug = ${marketSlug}` : sql``;
  const r = await db.execute(sql`SELECT COUNT(*)::int AS n FROM launch_waitlist WHERE ${QA} ${market}`);
  return Number((r.rows[0] as any)?.n ?? 0);
}

/** LW-2: per-market counts (QA rows left out). An operating market with no row reads 0, which is its real count. */
async function marketCounts(): Promise<WaitlistMarketCount[]> {
  const r = await db.execute(sql`
    SELECT market_slug,
           COUNT(*) FILTER (WHERE COALESCE(role, 'traveler') = 'traveler')::int AS travelers,
           COUNT(*) FILTER (WHERE role = 'provider')::int AS providers
    FROM launch_waitlist WHERE market_slug IS NOT NULL AND NOT ${QA}
    GROUP BY 1
  `);
  const found = new Map((r.rows as any[]).map((row) => [String(row.market_slug), row]));
  const out: WaitlistMarketCount[] = WAITLIST_MARKET_OPTIONS.map((m) => ({
    marketSlug: m.key,
    travelers: Number(found.get(m.key)?.travelers ?? 0),
    providers: Number(found.get(m.key)?.providers ?? 0),
  }));
  found.forEach((row, slug) => {
    if (!WAITLIST_MARKET_OPTIONS.some((m) => m.key === slug)) {
      out.push({ marketSlug: slug, travelers: Number(row.travelers), providers: Number(row.providers) });
    }
  });
  return out;
}

export async function waitlistCounts(marketSlug: string | null): Promise<WaitlistCounts> {
  return {
    byMarket: await marketCounts(),
    qaExcluded: await qaCount(marketSlug),
    marketSlug,
    referrers: await referrerCounts(marketSlug),
    travelers: {
      ...(await totals("traveler", marketSlug)),
      byTripType: await grouped("trip_type", "traveler", marketSlug),
      bySource: await grouped("source", "traveler", marketSlug),
    },
    providers: {
      ...(await totals("provider", marketSlug)),
      byServiceType: await grouped("service_type", "provider", marketSlug),
    },
  };
}

/** CSV columns, in order: the hand-off's field names, so the provider export lines up with Supply Scout's list. */
export const WAITLIST_CSV_COLUMNS = [
  "id",
  "email",
  "role",
  "market_slug",
  "source",
  "trip_type",
  "rough_month",
  "worry",
  "contact_name",
  "business_name",
  "service_type",
  "website",
  "area",
  "languages",
  "referrer_user_id",
  "referrer_handle",
  "short_link_code",
  "consent_at",
  "consent_text_version",
  "created_at",
  "updated_at",
  "unsubscribed_at",
  "is_qa",
] as const;
export type WaitlistExportRow = Record<(typeof WAITLIST_CSV_COLUMNS)[number], string | null>;

/** LW-1e: QA rows are left out unless `includeQa` is set; each row says whether it is one (`is_qa`). */
export async function waitlistExportRows(
  marketSlug: string | null,
  role: "traveler" | "provider" | null,
  options: { includeQa?: boolean } = {},
): Promise<WaitlistExportRow[]> {
  const market = marketSlug ? sql`AND w.market_slug = ${marketSlug}` : sql``;
  const byRole = role ? sql`AND COALESCE(w.role, 'traveler') = ${role}` : sql``;
  const qa = options.includeQa ? sql`` : sql`AND NOT ${QA_W}`;
  const r = await db.execute(sql`
    SELECT w.id, w.email, w.role, w.market_slug, w.source, w.trip_type, w.rough_month, w.worry,
           w.contact_name, w.business_name, w.service_type, w.website, w.area,
           array_to_string(w.languages, '; ') AS languages,
           w.referrer_user_id, u.handle AS referrer_handle, w.short_link_code,
           ${isoUtc("w.consent_at")} AS consent_at,
           w.consent_text_version,
           ${isoUtc("w.created_at")} AS created_at,
           ${isoUtc("w.updated_at")} AS updated_at,
           ${isoUtc("w.unsubscribed_at")} AS unsubscribed_at,
           CASE WHEN ${QA_W} THEN 'true' ELSE 'false' END AS is_qa
    FROM launch_waitlist w
    LEFT JOIN users u ON u.id = w.referrer_user_id
    WHERE TRUE ${market} ${byRole} ${qa}
    ORDER BY w.created_at ASC NULLS LAST, w.email ASC
  `);
  return r.rows as unknown as WaitlistExportRow[];
}

export interface WaitlistSearchRow {
  id: string;
  email: string;
  role: string;
  marketSlug: string | null;
  source: string | null;
  createdAt: string | null;
  isQa: boolean;
}

/**
 * LW-1e: admin search by email — a case-insensitive substring match across every market (an admin looking for a
 * person to remove may not know which list they joined), newest first, at most WAITLIST_SEARCH_LIMIT rows. `%`, `_`
 * and `\` in the query are matched literally.
 */
export async function searchWaitlistByEmail(query: string): Promise<WaitlistSearchRow[]> {
  const needle = query.trim().toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`);
  const r = await db.execute(sql`
    SELECT w.id, w.email, COALESCE(w.role, 'traveler') AS role, w.market_slug, w.source,
           ${isoUtc("w.created_at")} AS created_at,
           ${QA_W} AS is_qa
    FROM launch_waitlist w
    WHERE lower(w.email) LIKE ${`%${needle}%`}
    ORDER BY w.created_at DESC NULLS LAST, w.email ASC
    LIMIT ${WAITLIST_SEARCH_LIMIT}
  `);
  return (r.rows as any[]).map((row) => ({
    id: String(row.id),
    email: String(row.email),
    role: String(row.role),
    marketSlug: row.market_slug ?? null,
    source: row.source ?? null,
    createdAt: row.created_at ?? null,
    isQa: row.is_qa === true,
  }));
}

/** sha256 hex of the normalized address — what the audit row keeps instead of the address. */
export function waitlistEmailSha256(email: string): string {
  return crypto.createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

/**
 * LW-1e: delete ONE waitlist row (a hard delete) and write its audit row in the SAME transaction, so a row is never
 * gone without a trail and a trail never names a row that is still there. The audit row carries the row id and the
 * sha256 of the address — never the address. Returns false when no such row exists (nothing is written).
 */
export async function deleteWaitlistRow(
  id: string,
  actor: { id: string; role: string; ipAddress: string | null; userAgent: string | null },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const r = await tx.execute(sql`
      DELETE FROM launch_waitlist WHERE id = ${id}
      RETURNING id, email, market_slug, COALESCE(role, 'traveler') AS role
    `);
    const row = r.rows[0] as { id: string; email: string | null; market_slug: string | null; role: string } | undefined;
    if (!row) return false;
    await tx.insert(accessAuditLogs).values({
      actorId: actor.id,
      actorRole: actor.role,
      action: "waitlist_row_delete",
      resourceType: "launch_waitlist",
      resourceId: row.id,
      metadata: {
        emailSha256: row.email ? waitlistEmailSha256(row.email) : null,
        marketSlug: row.market_slug,
        role: row.role,
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    return true;
  });
}

export const WAITLIST_UNSUBSCRIBE_LIST = "waitlist";

export interface WaitlistUnsubscribeConfirm {
  ok: true;
  list: typeof WAITLIST_UNSUBSCRIBE_LIST;
  market: string | null;
  city: string | null;
}

/** GET confirm. Verifies the token and names the list and city. Does not revoke. */
export async function confirmWaitlistUnsubscribe(token: string): Promise<WaitlistUnsubscribeConfirm | { ok: false }> {
  const { verifyWaitlistUnsubscribeToken } = await import("./waitlist-unsubscribe-token");
  const id = verifyWaitlistUnsubscribeToken(token);
  if (!id) return { ok: false };
  const found = await db.execute(sql`
    SELECT market_slug FROM launch_waitlist WHERE id = ${id} LIMIT 1
  `);
  const row = found.rows?.[0] as { market_slug?: string | null } | undefined;
  if (!row) return { ok: false };
  const market = row.market_slug ?? null;
  return {
    ok: true,
    list: WAITLIST_UNSUBSCRIBE_LIST,
    market,
    city: market ? waitlistCityName(market) : null,
  };
}

/**
 * POST revoke. Sets revoked_at on every consent_records row for this waitlist id
 * (first timestamp kept) and launch_waitlist.unsubscribed_at (first timestamp kept).
 * A bad token or a missing row writes nothing.
 */
export async function revokeWaitlistUnsubscribe(token: string): Promise<{ ok: true } | { ok: false }> {
  const { verifyWaitlistUnsubscribeToken } = await import("./waitlist-unsubscribe-token");
  const id = verifyWaitlistUnsubscribeToken(token);
  if (!id) return { ok: false };
  return db.transaction(async (tx) => {
    const found = await tx.execute(sql`
      SELECT id FROM launch_waitlist WHERE id = ${id} FOR UPDATE
    `);
    if (!found.rows?.[0]) return { ok: false };
    await tx.execute(sql`
      UPDATE consent_records
      SET revoked_at = COALESCE(revoked_at, NOW())
      WHERE waitlist_id = ${id}
    `);
    await tx.execute(sql`
      UPDATE launch_waitlist
      SET unsubscribed_at = COALESCE(unsubscribed_at, NOW()),
          updated_at = NOW()
      WHERE id = ${id}
    `);
    return { ok: true };
  });
}

export interface MarketOpenedCounts { enqueued: number; skipped: number }

/**
 * Enqueue one waitlist_open email per consented, not-revoked, not-unsubscribed recipient
 * in this market and role. QA addresses are left out. A second call for the same
 * market, role and email enqueues nothing (dedupeKey). This does not decide whether
 * the row is sent: EMAIL_SENDS_ENABLED and EMAIL_TEMPLATE_ALLOWLIST stay as they are.
 */
export async function enqueueMarketOpened(input: { market: string; role: WaitlistMarketOpenedRole }): Promise<MarketOpenedCounts> {
  const { enqueueEmail } = await import("./email-outbox.service");
  const market = input.market;
  const role = input.role;
  const city = waitlistCityName(market);
  const recipients = await db.execute(sql`
    SELECT w.id, w.email,
      CASE COALESCE(w.role, 'traveler')
        WHEN 'expert' THEN (SELECT f.status FROM local_expert_forms f WHERE lower(f.email) = lower(w.email) ORDER BY f.created_at DESC NULLS LAST LIMIT 1)
        WHEN 'provider' THEN (SELECT f.status FROM service_provider_forms f WHERE lower(f.email) = lower(w.email) ORDER BY f.created_at DESC NULLS LAST LIMIT 1)
        ELSE NULL
      END AS application_status
    FROM launch_waitlist w
    WHERE w.market_slug = ${market}
      AND COALESCE(w.role, 'traveler') = ${role}
      AND w.unsubscribed_at IS NULL
      AND w.email IS NOT NULL
      AND btrim(w.email) <> ''
      AND NOT ${isQaSql(sql.raw("w.email"))}
      AND EXISTS (
        SELECT 1 FROM consent_records c
        WHERE c.waitlist_id = w.id
          AND c.consent_key = ${WAITLIST_CONSENT_KEY}
          AND c.consented_at IS NOT NULL
          AND c.revoked_at IS NULL
      )
  `);
  let enqueued = 0;
  let skipped = 0;
  for (const raw of recipients.rows as { id: string; email: string; application_status?: string | null }[]) {
    const email = normalizeWaitlistEmail(raw.email);
    const dedupeKey = `market-opened-${market}-${role}-${email}`;
    const existing = await db.execute(sql`
      SELECT 1 FROM email_outbox WHERE metadata->>'dedupeKey' = ${dedupeKey} LIMIT 1
    `);
    if ((existing.rows?.length ?? 0) > 0) {
      skipped += 1;
      continue;
    }
    if (!city) {
      skipped += 1;
      continue;
    }
    const composed = await composeWaitlistOpenEmail({
      cityName: city,
      unsubscribeUrl: waitlistUnsubscribeUrl(String(raw.id)),
      role,
      status: raw.application_status ?? null,
      appBaseUrl: getAppBaseUrl(),
    });
    if (!composed.ok) {
      skipped += 1;
      continue;
    }
    const id = await enqueueEmail({
      to: email,
      subject: composed.subject,
      html: composed.html,
      text: composed.text,
      emailType: "waitlist_open",
      metadata: { dedupeKey, marketSlug: market, role },
    });
    if (id == null) skipped += 1;
    else enqueued += 1;
  }
  return { enqueued, skipped };
}

export interface WaitlistEntryRow {
  id: string;
  email: string;
  role: string;
  marketSlug: string;
  source: string | null;
  contactName: string | null;
  businessName: string | null;
  serviceType: string | null;
  applicationStatus: string | null;
  createdAt: string | null;
  isQa: boolean;
}

/** Admin list: every role, including expert, ordered so the page can group by market. */
export async function listWaitlistEntries(marketSlug: string | null): Promise<WaitlistEntryRow[]> {
  const market = marketSlug ? sql`AND w.market_slug = ${marketSlug}` : sql``;
  const r = await db.execute(sql`
    SELECT w.id, w.email, COALESCE(w.role, 'traveler') AS role, w.market_slug, w.source,
           w.contact_name, w.business_name, w.service_type,
           CASE COALESCE(w.role, 'traveler')
             WHEN 'expert' THEN (SELECT f.status FROM local_expert_forms f WHERE lower(f.email) = lower(w.email) ORDER BY f.created_at DESC NULLS LAST LIMIT 1)
             WHEN 'provider' THEN (SELECT f.status FROM service_provider_forms f WHERE lower(f.email) = lower(w.email) ORDER BY f.created_at DESC NULLS LAST LIMIT 1)
             ELSE NULL
           END AS application_status,
           ${isoUtc("w.created_at")} AS created_at,
           ${QA_W} AS is_qa
    FROM launch_waitlist w
    WHERE w.market_slug IS NOT NULL ${market}
    ORDER BY w.market_slug ASC, COALESCE(w.role, 'traveler') ASC, w.created_at ASC NULLS LAST, w.email ASC
  `);
  return (r.rows as any[]).map((row) => ({
    id: String(row.id),
    email: String(row.email),
    role: String(row.role),
    marketSlug: String(row.market_slug),
    source: row.source == null ? null : String(row.source),
    contactName: row.contact_name == null ? null : String(row.contact_name),
    businessName: row.business_name == null ? null : String(row.business_name),
    serviceType: row.service_type == null ? null : String(row.service_type),
    applicationStatus: row.application_status == null ? null : String(row.application_status),
    createdAt: row.created_at == null ? null : String(row.created_at),
    isQa: row.is_qa === true || row.is_qa === "true" || row.is_qa === "t",
  }));
}

/** Markets this address still has an active row for, for one waitlist role. */
export async function partnerWaitlistMarkets(email: string, role: string): Promise<string[]> {
  const r = await db.execute(sql`
    SELECT market_slug FROM launch_waitlist
    WHERE email = ${normalizeWaitlistEmail(email)} AND role = ${role} AND unsubscribed_at IS NULL
      AND market_slug IS NOT NULL
    ORDER BY market_slug ASC
  `);
  return (r.rows as any[]).map((row) => String(row.market_slug));
}

/** Leave one market. A row that was never joined is left alone. The first leave timestamp is kept. */
export async function leavePartnerWaitlist(email: string, role: string, marketSlug: string): Promise<void> {
  await db.execute(sql`
    UPDATE launch_waitlist
    SET unsubscribed_at = COALESCE(unsubscribed_at, NOW()), updated_at = NOW()
    WHERE email = ${normalizeWaitlistEmail(email)} AND role = ${role} AND market_slug = ${marketSlug}
  `);
}
