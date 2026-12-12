/**
 * The area section is a fact of the card's own data, not the stream position or an anchor slot.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FALLBACK_AREA, feedItemAreaKey, groupFeedItemsByArea, normalizeAreaKey } from "../feed-area";
import { oneExpertPerSection, prepareBentoGroup, stableExpertOrder } from "../bento-group-prep";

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

test("a non-empty fallback run is kept; a non-fallback unstocked run is dropped", () => {
  const tagged = [{ item: gem("t1", null), order: 0 }];
  for (const [city, fallback, other] of [
    ["Testville", { name: "Testville", slug: "more-in-testville" }, { name: "Gion", slug: "gion" }],
    ["Kyoto", { name: "Kyoto", slug: "more-in-kyoto" }, { name: "Gion", slug: "gion" }],
  ] as const) {
    assert.ok(prepareBentoGroup(tagged as any, fallback, city), `${city} fallback run kept`);
    assert.equal(prepareBentoGroup(tagged as any, other, city), null, `${city} non-fallback unstocked run dropped`);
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

test("seed/admin notes never become an area headline", () => {
  const tagged = [{ item: gem("t1", "arashiyama"), order: 0 }];
  for (const note of [
    "placeholder city-center coord. Per SEED_DATA section 6.",
    "placeholder area",
  ]) {
    const prep = prepareBentoGroup(tagged as any, { name: "Arashiyama", slug: "arashiyama", gemCount: 1, description: note }, "Kyoto");
    assert.ok(prep);
    assert.equal(/SEED_DATA|placeholder/i.test(prep!.areaTitle), false);
    assert.equal(prep!.areaTitle, "Arashiyama");
  }
});

test("groupFeedItemsByArea accepts a non-Kyoto fallback slug", () => {
  const groups = groupFeedItemsByArea([gem("x", null)], undefined, "more-in-testville");
  assert.equal(groups.get("more-in-testville")?.length, 1);
  assert.equal(groups.get(FALLBACK_AREA.slug), undefined);
});

const expertItem = (id: string) => ({ kind: "expert", id: `expert-${id}`, data: { id, firstName: id, role: "local_expert", expertForm: { city: "Kyoto" } } });
const kindsOf = (prep: ReturnType<typeof prepareBentoGroup>) => (prep?.layoutItems ?? []).map((t) => t.item.kind);
const gion = { name: "Gion", slug: "gion", gemCount: 4 };
const run = (items: any[]) => items.map((item, order) => ({ item, order }));

test("a second expert always shows, last, after every non-expert item", () => {
  assert.deepEqual(kindsOf(prepareBentoGroup(run([expertItem("a"), expertItem("b")]) as any, gion, "Kyoto")), ["expert", "expert"]);
  const two = prepareBentoGroup(run([expertItem("a"), expertItem("b"), gem("g1", "gion"), gem("g2", "gion")]) as any, gion, "Kyoto");
  assert.deepEqual(kindsOf(two), ["expert", "loose-gem", "loose-gem", "expert"]);
  const four = prepareBentoGroup(
    run([expertItem("a"), gem("g1", "gion"), expertItem("b"), gem("g2", "gion"), gem("g3", "gion"), gem("g4", "gion")]) as any,
    gion,
    "Kyoto",
  );
  assert.deepEqual(kindsOf(four), ["expert", "loose-gem", "loose-gem", "loose-gem", "loose-gem", "expert"]);
  const three = prepareBentoGroup(run([expertItem("a"), expertItem("b"), expertItem("c"), gem("g1", "gion")]) as any, gion, "Kyoto");
  assert.deepEqual(kindsOf(three), ["expert", "loose-gem", "expert", "expert"]);
});

test("the expert list has one order however it arrives", () => {
  const a = { id: "exp-a" };
  const b = { id: "exp-b" };
  const none = { name: "no id" };
  assert.deepEqual(stableExpertOrder([b, none, a]), [a, b, none]);
  assert.deepEqual(stableExpertOrder([a, b, none]), stableExpertOrder([none, b, a]));
});

test("one expert per section: the extra moves to the next section with none, else leaves the feed", () => {
  const more = { name: "More in Kyoto", slug: "more-in-kyoto" };
  const ids = (prep: any) => (prep?.layoutItems ?? []).map((t: any) => (t.item ? t.item.id : "recruit"));
  const gionRun = () => prepareBentoGroup(run([gem("g1", "gion"), gem("g2", "gion")]) as any, gion, "Kyoto");
  const moreRun = () => prepareBentoGroup(run([expertItem("a"), expertItem("b"), gem("m1", null)]) as any, more, "Kyoto");
  assert.deepEqual(ids(gionRun()), ["recruit", "g1", "g2"]);
  // Round from the top: the only section with no expert comes before the one holding two.
  const [first, last] = oneExpertPerSection([gionRun(), moreRun()]);
  assert.deepEqual(ids(first), ["expert-b", "g1", "g2"], "the expert takes the recruit placement");
  assert.deepEqual(ids(last), ["expert-a", "m1"]);
  // A later section with no expert is preferred to an earlier one.
  const three = oneExpertPerSection([gionRun(), moreRun(), gionRun()]);
  assert.deepEqual(ids(three[0]), ["recruit", "g1", "g2"]);
  assert.deepEqual(ids(three[2]), ["expert-b", "g1", "g2"]);
  // Nowhere to go: the extra is left out, and no section ever holds two.
  const alone = oneExpertPerSection([moreRun()]);
  assert.deepEqual(ids(alone[0]), ["expert-a", "m1"]);
  const full = oneExpertPerSection([moreRun(), prepareBentoGroup(run([expertItem("c"), gem("g1", "gion")]) as any, gion, "Kyoto"), null]);
  assert.deepEqual(ids(full[0]), ["expert-a", "m1"]);
  assert.deepEqual(ids(full[1]), ["expert-c", "g1"]);
  assert.equal(full[2], null);
});
