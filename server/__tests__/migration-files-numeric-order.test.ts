/**
 * MIGRATION_FILES numeric-order guard (ledger `2026-11-30-migration-files-numeric-order`).
 *
 * WHY THIS EXISTS. `server/migrations/migration-files.ts` is a hand-appended list, and each entry's numeric prefix IS
 * the run order on a fresh database. Two failure modes are silent everywhere else:
 *
 *   1. a NEW migration filed at a number lower than the last entry (or a number already used) — the chain runs out of
 *      order on a fresh DB and nowhere else, because every already-migrated environment records by name;
 *   2. an edit that reorders existing lines — no diff in any SQL file, no failing test anywhere else.
 *
 * THE LIST IS NOT STRICTLY INCREASING TODAY, and this guard does not pretend it is. Two shapes are legal and are NOT
 * exceptions:
 *   - LETTERED SIBLINGS (`009` then `009b`, `024`/`024b`, `025`/`025b`): the same number plus a letter is a strictly
 *     greater key, so the guard compares (number, letter) tuples and a sibling passes on its own merits;
 *   - nothing else — a plain numeric DECREASE is a real disorder, and there are six of those in the chain, each a
 *     migration merged after a higher number had already shipped and appended beside its neighbours for chain
 *     continuity. They are listed BY NAME below. The list is a ratchet in BOTH directions, like `OMIT_BASELINE` and
 *     the tsc baseline: a new inversion FAILS, and an entry that no longer inverts FAILS too (delete it in the same
 *     PR that fixes the order), so the baseline can only ever shrink.
 *
 * This test does NOT edit or demand an edit to `migration-files.ts`; it pins it.
 *
 * Run: npx tsx --test server/__tests__/migration-files-numeric-order.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { MIGRATION_FILES } from "../migrations/migration-files";

/**
 * The six plain numeric decreases already in the chain, as `previous->current` file names. Fixing one means deleting
 * its line here in the same PR; nothing else may be added (a new inversion is the defect this guard catches).
 */
const KNOWN_OUT_OF_ORDER: readonly string[] = [
  "229_message_blocks_reports.sql->228_service_bring_access_notes.sql",
  "348_place_photos_position.sql->347_transport_leg_authoring.sql",
  "371_liteapi_bookings.sql->370_transport_option_events.sql",
  "379_liteapi_cancel_amounts.sql->378_bot_accounts_and_proposals.sql",
  "381_launch_waitlist.sql->380_bot_proposals_fact_fk.sql",
  "388_calendar_feeds.sql->387_itinerary_item_coord_source.sql",
];

type Key = { file: string; n: number; letter: string; key: string };

/** `452_zero_platform_commission.sql` → (452, ""), `009b_curated.sql` → (9, "b"). */
function parse(file: string): Key {
  const m = /^(\d+)([a-z]?)_/.exec(file);
  assert.ok(m, `migration-files entry "${file}" has no numeric prefix (NNN_ or NNNx_)`);
  const n = Number(m![1]);
  const letter = m![2] ?? "";
  assert.ok(Number.isInteger(n) && n >= 0, `migration-files entry "${file}" has a non-integer prefix`);
  // Zero-padded string + letter compares exactly like the tuple, and keeps "9b" > "9" > "8".
  return { file, n, letter, key: `${String(n).padStart(6, "0")}${letter}` };
}

const entries = (MIGRATION_FILES as readonly string[]).map(parse);

test("the chain is non-empty and every entry carries a numeric prefix", () => {
  assert.ok(entries.length > 0, "MIGRATION_FILES is empty");
  for (const e of entries) assert.match(e.file, /^\d+[a-z]?_[A-Za-z0-9_.-]+\.sql$/, `unexpected file name: ${e.file}`);
  console.log(`[migration-order] entries=${entries.length}`);
});

test("no two entries claim the same number-and-letter", () => {
  const seen = new Map<string, string>();
  const dupes: string[] = [];
  for (const e of entries) {
    const prev = seen.get(e.key);
    if (prev) dupes.push(`${e.key}: ${prev} and ${e.file}`);
    else seen.set(e.key, e.file);
  }
  console.log(`[migration-order] keys=${seen.size} duplicate_keys=${dupes.length}`);
  assert.deepEqual(dupes, [], `duplicate migration numbers (they would run in file order, not numeric order):\n${dupes.join("\n")}`);
});

test("every step increases its number (lettered siblings included), except the six named inversions", () => {
  const found: string[] = [];
  for (let i = 1; i < entries.length; i++) {
    const prev = entries[i - 1];
    const cur = entries[i];
    if (cur.key > prev.key) continue;
    found.push(`${prev.file}->${cur.file}`);
  }
  const unexpected = found.filter((pair) => !KNOWN_OUT_OF_ORDER.includes(pair));
  const vanished = KNOWN_OUT_OF_ORDER.filter((pair) => !found.includes(pair));
  console.log(
    `[migration-order] inversions=${found.length} known=${KNOWN_OUT_OF_ORDER.length} unexpected=${unexpected.length} stale=${vanished.length}`,
  );
  assert.deepEqual(
    unexpected,
    [],
    "a migration was appended out of numeric order (or reordered). File it at the next free number, or — if it is a " +
      `deliberate late insert — add it to KNOWN_OUT_OF_ORDER in this test with the reason:\n${unexpected.join("\n")}`,
  );
  assert.deepEqual(
    vanished,
    [],
    `KNOWN_OUT_OF_ORDER still names an inversion that no longer exists — delete these lines (the baseline only shrinks):\n${vanished.join("\n")}`,
  );
});

test("the last entry is the highest number in the chain (a new file goes at the end)", () => {
  const last = entries[entries.length - 1];
  const highest = entries.reduce((a, b) => (b.key > a.key ? b : a));
  console.log(`[migration-order] last=${last.file} highest=${highest.file}`);
  assert.equal(last.file, highest.file, `the highest-numbered migration (${highest.file}) is not the last entry (${last.file})`);
});
