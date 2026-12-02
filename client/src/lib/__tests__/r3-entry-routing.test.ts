/**
 * Plan entry URLs stay as written. A bare `/plans/:id` is already the R3 surface, so the helper
 * does not append `?surface=r3` and does not read a runtime flag.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { r3EntryUrl, r3EntryHref } from "../r3-surface";

test("entry URLs are unchanged, plan or not", () => {
  for (const href of ["/plans/trip-1", "/plans/trip-1?optimize=1", "/plans/trip-1?draft=ai", "/plans/trip-1?surface=r3", "/trip/trip-1", "/settings", "/plans", "/"]) {
    assert.equal(r3EntryUrl(href, true), href);
    assert.equal(r3EntryUrl(href, false), href);
  }
});

test("the entry helper does not consult a flag read", async () => {
  assert.equal(await r3EntryHref("/plans/trip-1", async () => true), "/plans/trip-1");
  assert.equal(await r3EntryHref("/plans/trip-1", async () => false), "/plans/trip-1");
  assert.equal(
    await r3EntryHref("/plans/trip-1", async () => { throw new Error("flag read failed"); }),
    "/plans/trip-1",
  );
});
