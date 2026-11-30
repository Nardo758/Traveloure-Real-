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
 * Upserts one draft trip and one ready-made row whose titles carry ō/ū, both owned by `ownerEmail` (the capture
 * session's user) so `/plans/:tripId` resolves instead of rendering "not found". Re-running returns the same ids.
 */
export async function seedMacronFixtures(ownerEmail: string): Promise<SeededMacronFixtures> {
  const url = assertTestDatabase(process.env.DATABASE_URL);
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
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

    const existingReady = await client.query("select id from ready_made_trips where title = $1 limit 1", [
      MACRON_READY_MADE.title,
    ]);
    let readyMadeId = existingReady.rows[0]?.id as string | undefined;
    if (!readyMadeId) {
      const ins = await client.query(
        `insert into ready_made_trips (id, title, market) values (gen_random_uuid(), $1, $2) returning id`,
        [MACRON_READY_MADE.title, MACRON_READY_MADE.market],
      );
      readyMadeId = ins.rows[0].id as string;
    }

    return { tripId, readyMadeId, ownerEmail };
  } finally {
    await client.end();
  }
}
