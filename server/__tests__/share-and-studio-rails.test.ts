/**
 * Batches 13 and 14: the Content Studio's missing store, the share link that promised attribution
 * it was not giving, and the stock photo on a shared itinerary.
 *
 * Run with: npx tsx --test server/__tests__/share-and-studio-rails.test.ts
 *
 * STATED LIMIT: nothing here renders a component, calls a route or applies a migration. That the
 * draft migration would APPLY cleanly is not proven, and must not be read as proven - it is a
 * proposal, deliberately unregistered.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p: string) => readFileSync(join(REPO, p), "utf8");
const codeOf = (p: string) =>
  read(p)
    .split("\n")
    .filter((line) => {
      const t = line.trim();
      return !t.startsWith("//") && !t.startsWith("*") && !t.startsWith("/*");
    })
    .join("\n");

const STUDIO = "client/src/pages/expert/content-studio.tsx";
const DRAFT_MIGRATION = "server/migrations/491_expert_content_studio.DRAFT.sql";
const REGISTRY = "server/migrations/migration-files.ts";
const SHARE_TOOLS = "client/src/components/backoffice/share-tools.tsx";
const DISTRIBUTE = "client/src/pages/provider/distribute.tsx";
const ITINERARY_VIEW = "client/src/pages/itinerary-view.tsx";

// -- P0-11: the Content Studio's store ----------------------------------------------------------

test("P0-11: the draft migration exists and is NOT registered", () => {
  assert.ok(existsSync(join(REPO, DRAFT_MIGRATION)), "the proposal is written down");
  const registry = read(REGISTRY);
  assert.doesNotMatch(registry, /491_expert_content_studio/, "an unapproved migration never runs");
  assert.doesNotMatch(registry, /\.DRAFT\.sql/, "no draft is in the registry at all");
});

test("P0-11: the draft creates ONE new table and changes no existing one", () => {
  const sql = read(DRAFT_MIGRATION);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS expert_content_items/);
  assert.doesNotMatch(sql, /\bALTER TABLE\b/, "no existing table is touched");
  assert.doesNotMatch(sql, /\bDROP\b/);
  assert.doesNotMatch(sql, /\bCHECK\s*\(/, "value sets are app-enforced (the publish-trap posture)");
  assert.doesNotMatch(sql, /\bINSERT\b/, "born empty, no backfill");
  // Every index it creates is on the table it creates, so none can be violated on apply.
  for (const m of sql.matchAll(/CREATE (?:UNIQUE )?INDEX IF NOT EXISTS \S+\s*\n?\s*ON (\w+)/g)) {
    assert.equal(m[1], "expert_content_items", `index on ${m[1]}`);
  }
});

test("P0-11: the draft states why no existing table was reused", () => {
  const sql = read(DRAFT_MIGRATION);
  for (const table of ["local_knowledge_nuggets", "content_registry", "influencer_curated_content", "blog_posts"]) {
    assert.ok(sql.includes(table), `${table} was considered and ruled out in writing`);
  }
});

test("P0-11: the draft invents no engagement counter and no money column", () => {
  const sql = read(DRAFT_MIGRATION);
  // A counter with no writer reads as zero engagement rather than as "not measured".
  assert.doesNotMatch(sql, /view_count|like_count|likes\s+integer|views\s+integer/);
  // Comments stripped: the header NAMES these as the things it leaves out, on purpose.
  const columns = sql.replace(/^\s*--.*$/gm, "");
  assert.doesNotMatch(columns, /\bfee\b|\brate\b|commission|payout|price_cents/, "no money column");
});

test("P0-11: the page no longer calls its empty list a mock", () => {
  const code = codeOf(STUDIO);
  assert.doesNotMatch(code, /mockContent/, "the name read as if real content were stubbed out");
  assert.match(code, /const savedContent: ContentItem\[\] = \[\];/);
});

test("P0-11: the engagement cards say not measured rather than zero", () => {
  const code = codeOf(STUDIO);
  assert.match(code, /text-content-views/);
  assert.match(code, /text-content-likes/);
  assert.doesNotMatch(code, /savedContent\.reduce\(\(acc, c\) => acc \+ c\.views/, "summing an empty list claims a measured zero");
  assert.match(read(STUDIO), /Not measured/);
});

test("P0-11: the honest refusal on save is still there", () => {
  // Nothing persists yet, so the form must keep saying so rather than claiming a draft exists.
  assert.match(read(STUDIO), /Nothing was saved/);
});

// -- P0-12: a share link says whether it is tracked ---------------------------------------------

test("P0-12: ensureShortLink returns the outcome, not a bare string", () => {
  const code = codeOf(SHARE_TOOLS);
  assert.match(code, /\): Promise<ShortLinkOutcome> \{/);
  assert.match(code, /tracked: true, reason: null/);
  assert.match(code, /tracked: false/);
  assert.doesNotMatch(code, /fallbackHref\}`;\s*\n\s*\}\s*\n\}/, "the silent string fallback is gone");
});

test("P0-12: a 200 with no url is not reported as tracked", () => {
  const code = codeOf(SHARE_TOOLS);
  assert.match(code, /typeof data\?\.url !== "string" \|\| data\.url\.length === 0/);
  assert.match(code, /short_link_no_url/);
});

test("P0-12: every caller reads the outcome", () => {
  // A caller that used the value as a string would be a compile error now, which is the point;
  // these pin that none of them quietly discards the tracked flag either.
  for (const [file, needle] of [
    [SHARE_TOOLS, /const outcome = await onGetLink\(\)/],
    [DISTRIBUTE, /if \(!outcome\.tracked\) \{/],
    ["client/src/pages/expert/catalog.tsx", /outcome\.tracked/],
    ["client/src/pages/provider/services.tsx", /outcome\.tracked/],
  ] as const) {
    assert.match(codeOf(file), needle, file);
  }
});

test("P0-12: the distribute page no longer records an untracked link as minted", () => {
  const code = codeOf(DISTRIBUTE);
  const at = code.indexOf("async function ensureUrl()");
  const body = code.slice(at, at + 1400);
  const guard = body.indexOf("if (!outcome.tracked)");
  const minted = body.indexOf("setMintedUrl(");
  assert.ok(guard > 0 && guard < minted, "the untracked case returns before the minted stamp");
  assert.match(body, /SHORT_LINK_COPY\.untracked/, "and the owner is told");
});

test("P0-12: the untracked sentence names the consequence", () => {
  const code = read(SHARE_TOOLS);
  assert.match(code, /will not appear in your link stats/);
  const copy = code.match(/export const SHORT_LINK_COPY = \{[\s\S]*?\} as const;/);
  assert.ok(copy, "the copy lives in one place");
  assert.doesNotMatch(copy[0], /—/, "no em dash in new copy");
});

// -- P0-14 / P1-8: no stock photo on a share surface --------------------------------------------

test("P0-14: the itinerary og:image is the brand cover", () => {
  const code = codeOf(ITINERARY_VIEW);
  assert.match(code, /setMetaTag\("og:image", `\$\{window\.location\.origin\}\$\{BRAND_OG_IMAGE_PATH\}`\)/);
  assert.doesNotMatch(code, /picsum/, "the stock generator is gone from the code");
});

test("P1-8: the rule and its guard exist, and the guard reads the rule", () => {
  assert.ok(existsSync(join(REPO, "shared/share-brand.ts")));
  const guard = read("scripts/check-share-brand.cjs");
  assert.match(guard, /FORBIDDEN_SHARE_IMAGE_SOURCES\[\^=\]\*=/, "the list is PARSED from the rule module");
  assert.match(guard, /NEGATIVE SPACE/, "and it states what it cannot see");
  assert.match(guard, /--self-test/, "with committed fixtures");
});

test("P1-8: the guard fails closed when the rule cannot be read", () => {
  // A guard that silently scans for nothing is worse than no guard.
  const guard = read("scripts/check-share-brand.cjs");
  assert.match(guard, /could not read FORBIDDEN_SHARE_IMAGE_SOURCES/);
  assert.match(guard, /the rule it guards is gone/);
});

test("P1-8: the ruling is written down as a pending ledger row", () => {
  const row = read("docs/decisions/pending/2026-12-12-share-card-brand-rule.md");
  assert.match(row, /^\| 2026-12-12-share-card-brand-rule \|/, "one file, one row, still R?");
  assert.match(row, /guarded: scripts\/check-share-brand\.cjs/);
  assert.match(row, /Unsplash stays allowed/, "it does not contradict 2026-12-03-unsplash-photos");
});
