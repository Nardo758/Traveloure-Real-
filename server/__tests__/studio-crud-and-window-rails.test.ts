/**
 * Migration 491 + Content Studio CRUD (P0-11), and B1-2's 48-hour auto-decline.
 *
 * Run with: npx tsx --test server/__tests__/studio-crud-and-window-rails.test.ts
 *
 * STATED LIMIT: no database and no route is called here. That the rails return the right rows, and
 * that the decline actually refunds, are live proofs and are not made here. What IS proven is the
 * structure every one of those depends on: the migration's shape, the table's declaration, the
 * owner scoping on every statement, and that the decline arm asks the shared predicate.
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
      return !t.startsWith("//") && !t.startsWith("*") && !t.startsWith("/*") && !t.startsWith("--");
    })
    .join("\n");

const MIGRATION = "server/migrations/491_expert_content_studio.sql";
const REGISTRY = "server/migrations/migration-files.ts";
const SCHEMA = "shared/schema.ts";
const SERVICE = "server/services/expert-content.service.ts";
const ROUTES = "server/routes/expert-console.routes.ts";
const STUDIO = "client/src/pages/expert/content-studio.tsx";
const TIMEOUT = "server/services/concierge-accept-timeout.service.ts";

// -- Migration 491 ------------------------------------------------------------------------------

test("491 is promoted, registered, and no draft is left behind", () => {
  assert.ok(existsSync(join(REPO, MIGRATION)), "the approved file");
  assert.ok(!existsSync(join(REPO, "server/migrations/491_expert_content_studio.DRAFT.sql")), "the draft is gone");
  assert.match(read(REGISTRY), /"491_expert_content_studio\.sql"/, "registered, so runMigrations applies it");
});

test("491 is the LAST entry in the registry, after 489", () => {
  // Registry order is authoritative, not filename order (CLAUDE.md, the migration directory rule).
  const entries = [...read(REGISTRY).matchAll(/"(\d+_[^"]+\.sql)"/g)].map((m) => m[1]);
  assert.equal(entries[entries.length - 1], "491_expert_content_studio.sql");
  assert.equal(entries[entries.length - 2], "489_weekend_digest.sql", "490 is the Plus lane's number");
});

test("491 creates one table, changes nothing else, and carries no data", () => {
  const sql = read(MIGRATION);
  assert.equal((sql.match(/CREATE TABLE/g) ?? []).length, 1);
  for (const forbidden of [/\bALTER TABLE\b/, /\bDROP\b/, /\bINSERT\b/, /\bUPDATE\b/, /\bCHECK\s*\(/]) {
    assert.doesNotMatch(sql, forbidden, String(forbidden));
  }
  assert.match(sql, /CREATE TABLE IF NOT EXISTS/, "idempotent, so a publish-time push cannot collide");
  for (const m of sql.matchAll(/CREATE (?:UNIQUE )?INDEX IF NOT EXISTS \S+\s*\n?\s*ON (\w+)/g)) {
    assert.equal(m[1], "expert_content_items", "every index is on the table it creates");
  }
});

test("491's table and BOTH indexes are declared in shared/schema.ts", () => {
  // The deploy push drops any object schema.ts does not declare, and the stamped migration never
  // recreates it (the sb_idempotency_key_idx lesson).
  const schema = read(SCHEMA);
  assert.match(schema, /pgTable\("expert_content_items"/);
  assert.match(schema, /index\("idx_expert_content_items_expert"\)/);
  assert.match(schema, /index\("idx_expert_content_items_expert_status"\)/);
  for (const m of read(MIGRATION).matchAll(/CREATE INDEX IF NOT EXISTS (\S+)/g)) {
    assert.ok(schema.includes(m[1]), `${m[1]} is declared`);
  }
});

test("491 still invents no engagement counter and no money column", () => {
  const columns = codeOf(MIGRATION);
  assert.doesNotMatch(columns, /view_count|like_count/);
  assert.doesNotMatch(columns, /\bfee\b|\brate\b|commission|payout|price_cents/);
});

// -- The store is owner-scoped on every statement -----------------------------------------------

test("P0-11: every read and write carries the owner in its WHERE clause", () => {
  const code = codeOf(SERVICE);
  // Five functions, five owner predicates: nothing is reachable by id alone.
  const owned = code.match(/eq\(expertContentItems\.expertUserId, expertUserId\)/g) ?? [];
  assert.ok(owned.length >= 5, `saw ${owned.length} owner predicates`);
  for (const fn of ["listExpertContent", "getExpertContentItem", "updateExpertContentItem", "setExpertContentStatus", "deleteExpertContentItem"]) {
    assert.match(code, new RegExp(`export async function ${fn}`), fn);
  }
});

test("P0-11: published_at is stamped by the server and only once", () => {
  const code = codeOf(SERVICE);
  assert.match(code, /function publishedStamp/);
  assert.match(code, /return existing \?\? now;/, "an already-published item keeps its first instant");
  assert.doesNotMatch(code, /publishedAt: values\.publishedAt/, "never from a caller");
});

test("P0-11: an edit writes only the keys the caller supplied", () => {
  const code = codeOf(SERVICE);
  assert.match(code, /if \(Object\.prototype\.hasOwnProperty\.call\(values, key\)\) patch\[key\] = values\[key\] \?\? null;/);
});

// -- The rails ----------------------------------------------------------------------------------

test("P0-11: five rails, all behind the expert role gate", () => {
  const code = codeOf(ROUTES);
  const list = code.match(/router\.get\("\/api\/expert\/content-items"/);
  assert.ok(list, "the list read");
  for (const rail of [
    /router\.post\("\/api\/expert\/content-items", isAuthenticated, requireLocalExpertOrAdmin/,
    /router\.patch\("\/api\/expert\/content-items\/:id", isAuthenticated, requireLocalExpertOrAdmin/,
    /router\.patch\("\/api\/expert\/content-items\/:id\/status", isAuthenticated, requireLocalExpertOrAdmin/,
    /router\.delete\("\/api\/expert\/content-items\/:id", isAuthenticated, requireLocalExpertOrAdmin/,
  ]) {
    assert.match(code, rail, String(rail));
  }
});

test("P0-11: every rail reads the owner from the SESSION, never a body or a query", () => {
  const code = codeOf(ROUTES);
  const at = code.indexOf('router.get("/api/expert/content-items"');
  const block = code.slice(at);
  assert.match(block, /sessionUserId\(req\)/);
  assert.doesNotMatch(block.slice(0, block.indexOf("export default")), /req\.body\.expertUserId|req\.query\.expertUserId/);
});

test("P0-11: absent and not-yours are ONE 404", () => {
  const code = codeOf(ROUTES);
  const at = code.indexOf('router.patch("/api/expert/content-items/:id"');
  const block = code.slice(at, code.indexOf("export default"));
  const notFound = block.match(/Content not found/g) ?? [];
  assert.ok(notFound.length >= 4, `one sentence for both cases (saw ${notFound.length})`);
  assert.doesNotMatch(block, /403/, "never a 403, which would say the row exists");
});

test("P0-11: the schedule rule is applied on the MERGED row for a patch", () => {
  const code = codeOf(ROUTES);
  assert.match(code, /status: parsed\.data\.status \?\? existing\.status/);
  assert.match(code, /\? parsed\.data\.scheduledFor\s*\n?\s*: existing\.scheduledFor/);
});

// -- The client half ----------------------------------------------------------------------------

test("P0-11: the page reads its library from the store", () => {
  const code = codeOf(STUDIO);
  assert.match(code, /useQuery<ContentItem\[\]>\(\{\s*\n?\s*queryKey: \["\/api\/expert\/content-items"\]/);
  assert.doesNotMatch(code, /const savedContent: ContentItem\[\] = \[\];/, "the empty constant is gone");
});

test("P0-11: create, edit, status and delete are all wired", () => {
  const code = codeOf(STUDIO);
  for (const m of ["createContentMutation", "updateContentMutation", "setContentStatusMutation", "deleteContentMutation"]) {
    assert.match(code, new RegExp(m), m);
  }
  // The menu items used to have no onClick at all.
  assert.match(code, /onClick=\{\(\) => startEditContent\(item\)\}/);
  assert.match(code, /onClick=\{\(\) => deleteContentMutation\.mutate\(item\.id\)\}/);
});

test("P0-11: the form saves FIRST and the Instagram publish is a separate effect", () => {
  const code = codeOf(STUDIO);
  const at = code.indexOf("const onSubmit = async (data: ContentFormData)");
  const body = code.slice(at, at + 2600);
  const save = Math.min(
    body.indexOf("createContentMutation.mutate"),
    body.indexOf("updateContentMutation.mutate") === -1 ? Number.MAX_SAFE_INTEGER : body.indexOf("updateContentMutation.mutate"),
  );
  const publish = body.indexOf("publishToInstagramMutation.mutate");
  assert.ok(save > 0 && publish > save, "the expert's work is persisted before the ancillary effect");
  assert.doesNotMatch(body, /Nothing was saved/, "the refusal is gone from the save path");
});

test("P0-11: no surface renders a zero for views or likes", () => {
  const code = codeOf(STUDIO);
  assert.doesNotMatch(code, /item\.views|item\.likes|c\.views|c\.likes/);
  assert.match(code, /EXPERT_CONTENT_NOT_MEASURED/);
});

// -- B1-2: the 48-hour arm ----------------------------------------------------------------------

test("B1-2: the paid non-concierge arm DECLINES, and no longer only counts", () => {
  const code = codeOf(TIMEOUT);
  assert.match(code, /async function runUnansweredPaidDeclines/);
  assert.match(code, /unansweredDeclined \+= 1;/);
});

test("B1-2: it declines through the EXISTING owner-decline path, with no refund code of its own", () => {
  const code = codeOf(TIMEOUT);
  const at = code.indexOf("async function runUnansweredPaidDeclines");
  const body = code.slice(at);
  assert.match(body, /applyOwnerDecline\(\{/, "the existing path, its keys and its notification");
  for (const forbidden of [/stripe\./, /refunds\./, /createRefund/]) {
    assert.doesNotMatch(body, forbidden, String(forbidden));
  }
});

test("B1-2: the SQL narrows and the shared predicate decides", () => {
  const code = codeOf(TIMEOUT);
  const at = code.indexOf("async function runUnansweredPaidDeclines");
  const body = code.slice(at);
  assert.match(body, /LIMIT 200/, "bounded, like the concierge scan");
  assert.match(body, /isUnansweredPaidBooking\(/, "re-checked per row against the freshly read booking");
  assert.match(body, /hasPaidCharge: hasPaymentOnRecord\(/, "the one definition of a payment on record");
});

test("B1-2: its window does NOT depend on the concierge env var", () => {
  const code = codeOf(TIMEOUT);
  // A ruled window does not wait on an unrelated env var: the arm runs even when the concierge arm
  // is disabled.
  const at = code.indexOf("if (hours === null)");
  const block = code.slice(at, at + 700);
  assert.match(block, /runUnansweredPaidDeclines\(now, env\)/, "it still runs on the disabled path");
  assert.match(code, /unansweredPaidAcceptHours\(/, "and reads its own window");
});

test("B1-2: the scan excludes the concierge lane and requires a payment on record", () => {
  const code = codeOf(TIMEOUT);
  const at = code.indexOf("async function runUnansweredPaidDeclines");
  const body = code.slice(at);
  assert.match(body, /COALESCE\(ps\.service_type, ''\) <> 'concierge'/);
  assert.match(body, /sb\.booking_details -> 'paidCharge' IS NOT NULL/);
  assert.match(body, /sb\.status = 'pending'/);
});

test("B1-2: a failure in this arm never fails the pass", () => {
  const code = codeOf(TIMEOUT);
  const at = code.indexOf("async function runUnansweredPaidDeclines");
  const body = code.slice(at);
  assert.match(body, /catch \(err\) \{/);
  assert.match(body, /non-fatal|logger\.error/);
});
