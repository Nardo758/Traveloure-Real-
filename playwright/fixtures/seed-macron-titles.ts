/**
 * Idempotent seeding for the macron captures (ledger `2026-11-30-listing-no-photo`).
 *
 * Ruled: seed through the spec's own setup, against the CI test database ONLY, never staging or production, and upsert
 * by (title, owner) so a re-run is a no-op. The host allowlist below is the guard that makes the first two words true:
 * if `DATABASE_URL` points anywhere else this throws before it touches a row.
 */
import { Client } from "pg";
import { MACRON_PLAN, MACRON_READY_MADE } from "./macron-titles";

/** Hosts this helper may write to: the local dev/CI Postgres only. */
const ALLOWED_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "postgres", "db"]);

export function assertTestDatabase(url: string | undefined): string {
  if (!url) throw new Error("seedMachronTitles: DATABASE_URL is not set");
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error("seedMachronTitles: DATABASE_URL is not a parseable URL");
  }
  if (!ALLOWED_HOSTS.has(host)) {
    throw new Error(
      `seedMachronTitles: refusing to write to host "${host}" — this helper seeds the CI/local test database only`,
    );
  }
  return url;
}

export type SeededMacronFixtures = { tripId: string; readyMadeId: string; ownerEmail: string };

/**
 * Upserts one draft trip and one approved ready-made row whose titles carry ō/ū, both owned by `ownerEmail` (the
 * capture session's user) so `/plans/:tripId` resolves instead of rendering "not found". The ready-made row needs an
 * `author_id`, a `source_trip_id` and a `duration_days` (all NOT NULL), and the public preview only serves an
 * `approved` row — so the trip above is its source and owner. Re-running returns the same ids.
 */
export async function seedMacronFixtures(ownerEmail: string): Promise<SeededMacronFixtures> {
  const url = assertTestDatabase(process.env.DATABASE_URL);
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    // Two Playwright workers run this file (1280 and 390), so the read-then-insert below is serialized on the
    // fixture titles. Without it, both workers see no row and both insert — the "idempotent" claim would hold
    // only for sequential runs.
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock(hashtext($1))", [`macron-fixtures:${MACRON_PLAN.title}`]);

    const owner = await client.query("select id from users where email = $1 limit 1", [ownerEmail]);
    if (!owner.rows.length) throw new Error(`seedMachronTitles: no user ${ownerEmail}`);
    const ownerId = owner.rows[0].id as string;

    // (title, owner) is the natural key: the same trip is reused, never duplicated.
    const existingTrip = await client.query("select id from trips where user_id = $1 and title = $2 limit 1", [
      ownerId,
      MACRON_PLAN.title,
    ]);
    let tripId = existingTrip.rows[0]?.id as string | undefined;
    if (!tripId) {
      const ins = await client.query(
        `insert into trips (id, user_id, title, destination, status, start_date, end_date)
         values (gen_random_uuid(), $1, $2, $3, $4, $5, $6) returning id`,
        [ownerId, MACRON_PLAN.title, MACRON_PLAN.destination, MACRON_PLAN.status, MACRON_PLAN.startDate, MACRON_PLAN.endDate],
      );
      tripId = ins.rows[0].id as string;
    }

    // `getTripRole` resolves the owner from `trip_collaborators`, not from `trips.user_id` — the row every mint
    // site writes (`storage.createTrip`) is the data invariant the plancard read gate relies on. Without it a raw
    // `trips` insert 403s its own owner ("Couldn't load this plan"), which is the error page this lane deletes.
    await client.query(
      `insert into trip_collaborators (trip_id, user_id, role) values ($1, $2, 'owner')
       on conflict (trip_id, user_id) do nothing`,
      [tripId, ownerId],
    );
    // `ready_made_trips` has no unique key on `title`, so the lookup above is the upsert half.
    const existingReady = await client.query("select id from ready_made_trips where title = $1 limit 1", [
      MACRON_READY_MADE.title,
    ]);
    let readyMadeId = existingReady.rows[0]?.id as string | undefined;
    if (!readyMadeId) {
      // `ready_made_trips` has NOT NULLs on author_id, source_trip_id and duration_days (no defaults), and the
      // public page only serves an `approved` row — the seeded trip doubles as its source so the preview joins.
      const ins = await client.query(
        `insert into ready_made_trips
           (id, author_id, source_trip_id, title, market, duration_days, pricing_mode, fee_band_key, status, active, plan_type)
         values (gen_random_uuid(), $1, $2, $3, $4, 1, 'fixed', 'ready_made_trip', 'approved', true, 'city_itinerary')
         returning id`,
        [ownerId, tripId, MACRON_READY_MADE.title, MACRON_READY_MADE.market],
      );
      readyMadeId = ins.rows[0].id as string;
    }

    await client.query("commit");
    return { tripId, readyMadeId, ownerEmail };
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}
