/**
 * Migration 475's own pins (ledger `2026-12-08-plan-share-rsvp`, Batch 1 item A1).
 *
 * The SQL is the section-4 text Leon approved, copied byte-for-byte. This suite refuses the two ways a
 * later edit could quietly stop being that text: a DDL statement without `IF NOT EXISTS`, or a
 * destructive/looping statement (CHECK, ALTER, DROP, UPDATE, DELETE, INSERT). Every table and index the
 * SQL creates must also be declared in `shared/schema.ts`, because the deploy push drops objects the
 * schema file does not declare (the deploy-push durability rule).
 *
 * Run: npx tsx --test server/migrations/475_plan_share_rsvp.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SQL_PATH = "server/migrations/475_plan_share_rsvp.sql";
const SCHEMA_PATH = "shared/schema.ts";

const sql = readFileSync(SQL_PATH, "utf8");
const schema = readFileSync(SCHEMA_PATH, "utf8");

/** SQL with `--` line comments removed, so prose cannot satisfy or trip a keyword check. */
const executableSql = sql
  .split(/\r?\n/)
  .map((line) => line.replace(/--.*$/, ""))
  .join("\n");

describe("migration 475 is idempotent", () => {
  it("every CREATE carries IF NOT EXISTS", () => {
    const creates = executableSql
      .split(";")
      .map((statement) => statement.trim())
      .filter((statement) => /^CREATE\s/i.test(statement));
    assert.ok(creates.length >= 8, `expected the four tables and their indexes, saw ${creates.length}`);
    for (const statement of creates) {
      assert.match(statement, /IF NOT EXISTS/i, `CREATE without IF NOT EXISTS: ${statement.slice(0, 60)}`);
    }
  });
});

describe("migration 475 is additive only", () => {
  it("has no CHECK, ALTER, DROP, UPDATE, DELETE or INSERT statement", () => {
    // `ON DELETE CASCADE` is a foreign-key action the approved SQL requires; it is not a DELETE statement.
    const forbidden: Array<[string, RegExp]> = [
      ["CHECK", /\bCHECK\b/i],
      ["ALTER", /\bALTER\s+TABLE\b/i],
      ["DROP", /\bDROP\s+(?:TABLE|INDEX|COLUMN|CONSTRAINT)\b/i],
      ["UPDATE", /\bUPDATE\s+[A-Za-z_][\w.]*\s+SET\b/i],
      ["DELETE", /\bDELETE\s+FROM\b/i],
      ["INSERT", /\bINSERT\s+INTO\b/i],
    ];
    for (const [keyword, re] of forbidden) {
      assert.doesNotMatch(executableSql, re, `found ${keyword}`);
    }
  });

  it("creates exactly the four expected tables", () => {
    const tables = [...executableSql.matchAll(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([A-Za-z0-9_]+)/gi)].map((m) => m[1]);
    assert.deepEqual(tables.sort(), [
      "plan_share_hearts",
      "plan_share_links",
      "plan_share_rsvp_events",
      "plan_share_rsvps",
    ]);
  });
});

describe("migration 475 matches shared/schema.ts", () => {
  it("declares every table the SQL creates", () => {
    const tables = [...executableSql.matchAll(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([A-Za-z0-9_]+)/gi)].map((m) => m[1]);
    for (const table of tables) {
      assert.ok(schema.includes(`"${table}"`), `shared/schema.ts does not declare table ${table}`);
    }
  });

  it("declares every index the SQL creates", () => {
    const indexes = [...executableSql.matchAll(/CREATE\s+(?:UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS\s+([A-Za-z0-9_]+)/gi)].map(
      (m) => m[1],
    );
    assert.ok(indexes.length >= 7, `expected every index, saw ${indexes.length}`);
    for (const index of indexes) {
      assert.ok(schema.includes(`"${index}"`), `shared/schema.ts does not declare index ${index}`);
    }
  });

  it("declares the live-link uniqueness as a partial unique index", () => {
    assert.match(executableSql, /CREATE UNIQUE INDEX IF NOT EXISTS uq_plan_share_links_live_trip[\s\S]*WHERE revoked_at IS NULL/i);
    assert.match(schema, /uniqueIndex\("uq_plan_share_links_live_trip"\)[\s\S]*?\.where\(sql`revoked_at IS NULL`\)/);
  });
});

describe("migration 475 is registered at the end of MIGRATION_FILES", () => {
  it("appears exactly once and after 457", () => {
    const registry = readFileSync("server/migrations/migration-files.ts", "utf8");
    assert.equal(registry.split('"475_plan_share_rsvp.sql"').length - 1, 1);
    assert.ok(registry.indexOf('"475_plan_share_rsvp.sql"') > registry.indexOf('"457_plan_checklist_items.sql"'));
  });
});
