/**
 * Row 20 — the R3 entry routing rule, both states.
 *
 * On (`R3_SURFACE=1`): a plan entry URL gains `?surface=r3`, existing query strings keep their order,
 * and an already-R3 URL is left alone.
 * Off (unset/0 — production today): every URL is byte-identical to the pre-R3 value.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { r3EntryUrl, r3EntryHref } from "../r3-surface";

test("flag ON routes plan entry URLs into the R3 surface", () => {
  assert.equal(r3EntryUrl("/plans/trip-1", true), "/plans/trip-1?surface=r3");
  assert.equal(r3EntryUrl("/plans/trip-1?optimize=1", true), "/plans/trip-1?optimize=1&surface=r3");
  assert.equal(r3EntryUrl("/plans/trip-1?draft=ai", true), "/plans/trip-1?draft=ai&surface=r3");
  // A plan URL already on the R3 surface is unchanged (no duplicate parameter).
  assert.equal(r3EntryUrl("/plans/trip-1?surface=r3", true), "/plans/trip-1?surface=r3");
});

test("flag ON leaves non-plan surfaces exactly as they were", () => {
  assert.equal(r3EntryUrl("/trip/trip-1", true), "/trip/trip-1");
  assert.equal(r3EntryUrl("/settings", true), "/settings");
  assert.equal(r3EntryUrl("/plans", true), "/plans");
  assert.equal(r3EntryUrl("/", true), "/");
});

test("flag OFF leaves every URL plain, plan or not", () => {
  for (const href of ["/plans/trip-1", "/plans/trip-1?optimize=1", "/trip/x", "/", "/settings"]) {
    assert.equal(r3EntryUrl(href, false), href, `${href} is untouched with the flag off`);
  }
});

test("the cached read decides the entry, and a failed read fails closed", async () => {
  assert.equal(await r3EntryHref("/plans/trip-1", async () => true), "/plans/trip-1?surface=r3");
  assert.equal(await r3EntryHref("/plans/trip-1", async () => false), "/plans/trip-1");
  assert.equal(
    await r3EntryHref("/plans/trip-1", async () => { throw new Error("flag read failed"); }),
    "/plans/trip-1",
    "a broken flag read must never rewrite the entry URL",
  );
});
