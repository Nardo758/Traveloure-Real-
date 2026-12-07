/**
 * The area section is a fact of the card's own data, not the stream position or an anchor slot.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FALLBACK_AREA, feedItemAreaKey, groupFeedItemsByArea, normalizeAreaKey } from "../feed-area";
import { prepareBentoGroup } from "../bento-group-prep";

const gem = (id: string, neighborhood: string | null) => ({
  kind: "loose-gem",
  id,
  data: { id, placeName: id, neighborhood },
});
const event = (id: string, areaName: string | null) => ({
  kind: "event",
  id,
  data: { id, title: id, areaName },
});

test("feed area comes from the card's own neighborhood / area value", () => {
  assert.equal(feedItemAreaKey(gem("a", "fushimi")), "fushimi");
  assert.equal(feedItemAreaKey(event("b", "Kawaramachi / Sanjo")), "kawaramachi-sanjo");
  assert.equal(feedItemAreaKey(gem("c", null)), null);
  assert.equal(feedItemAreaKey({ kind: "loose-gem", data: { neighborhood: "Ginkaku-ji & Philosopher's Path" } }), "ginkaku-ji-philosophers-path");
  assert.equal(normalizeAreaKey(" Kawaramachi / Sanjo "), "kawaramachi-sanjo");
});

test("grouping is by own area; unmatched/null go to the named fallback", () => {
  const groups = groupFeedItemsByArea(
    [
      gem("f1", "fushimi"),
      event("h1", "higashiyama"),
      gem("n1", null),
      gem("n2", "not-a-rendered-area"),
      gem("n3", "fushimi"),
    ],
    new Set(["fushimi", "higashiyama"]),
  );
  assert.deepEqual(groups.get("fushimi")?.map((item) => item.id), ["f1", "n3"]);
  assert.deepEqual(groups.get("higashiyama")?.map((item) => item.id), ["h1"]);
  assert.deepEqual(groups.get(FALLBACK_AREA.slug)?.map((item) => item.id), ["n1", "n2"]);
});

test("adding or removing a recruit anchor never changes a content item's section", () => {
  const content = [gem("f1", "fushimi"), event("h1", "higashiyama"), gem("n1", null)];
  const withAnchor = [{ kind: "recruit-anchor", id: "anchor", data: {} }, ...content];
  const before = groupFeedItemsByArea(content);
  const after = groupFeedItemsByArea(withAnchor);
  for (const key of ["fushimi", "higashiyama", FALLBACK_AREA.slug]) {
    const afterContent = (after.get(key) ?? []).filter((item) => item.id !== "anchor");
    assert.deepEqual(
      (before.get(key) ?? []).map((item) => item.id),
      afterContent.map((item) => item.id),
      key,
    );
  }
});

test("an empty group renders nothing; an empty non-fallback is dropped too", () => {
  for (const [city, fallback, other] of [
    ["Testville", { name: "Testville", slug: "more-in-testville" }, { name: "Gion", slug: "gion" }],
    ["Kyoto", { name: "Kyoto", slug: "more-in-kyoto" }, { name: "Gion", slug: "gion" }],
  ] as const) {
    // Blueprint §1: "No cell is ever left empty." An empty group has no panel to render.
    assert.equal(prepareBentoGroup([], fallback, city), null, `${city} empty fallback renders nothing`);
    assert.equal(prepareBentoGroup([], other, city), null, `${city} unstocked non-fallback dropped`);
  }
});

test("a stocked Testville fallback and Kyoto are unchanged", () => {
  const tagged = [{ item: gem("t1", null), order: 0 }];
  const testville = prepareBentoGroup(tagged as any, { name: "Testville", slug: "more-in-testville" }, "Testville");
  assert.ok(testville);
  assert.equal(testville!.areaName, "Testville");
  assert.equal(testville!.layoutItems.length, 2);
  const kyoto = prepareBentoGroup(tagged as any, { name: "Kyoto", slug: "more-in-kyoto" }, "Kyoto");
  assert.ok(kyoto);
  assert.equal(kyoto!.layoutItems.length, 2);
});

test("groupFeedItemsByArea accepts a non-Kyoto fallback slug", () => {
  const groups = groupFeedItemsByArea([gem("x", null)], undefined, "more-in-testville");
  assert.equal(groups.get("more-in-testville")?.length, 1);
  assert.equal(groups.get(FALLBACK_AREA.slug), undefined);
});
