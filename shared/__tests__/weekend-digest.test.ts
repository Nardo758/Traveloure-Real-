/**
 * Weekend digest (#7): the pure rules, the unsubscribe token and the composer. No database, no network.
 *
 *   W1  send window and week key, per time zone
 *   W2  nobody is on by default; turning it on needs a verified address and a city we run
 *   W3  event selection: only this weekend or tonight, in the city, capped at five
 *   W4  order (ruling Q4): verified local expert events first, then tonight, then start time
 *   W5  badges; Free is never read from a missing price
 *   W6  the plan block: shown, hidden, and its counts
 *   W7  the variant is free, and the ledger key
 *   W8  unsubscribe token: sign, verify, tamper, wrong secret
 *   W9  the composer: links, footer, no email with no events
 *   W10 photos: licensed and credited only, never a Google photo
 *   W11 copy: sentence case, no em dash, the protected wording
 *
 * Run: npx tsx --test shared/__tests__/weekend-digest.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DIGEST_MAX_EVENTS,
  WEEKEND_DIGEST_COPY,
  digestClock,
  digestDedupeKey,
  digestEventBadges,
  digestEventLine,
  digestHasEnoughEvents,
  digestMarket,
  digestPlanBlock,
  digestVariantFor,
  digestWeekFor,
  digestWindowAt,
  maskEmail,
  nextDigestSendDate,
  nextWeekendDigestPreference,
  readWeekendDigestPreference,
  selectDigestEvents,
  weekendDigestBodySchema,
  weekendDigestIsOn,
  type DigestEventInput,
  type DigestPlanInput,
} from "../weekend-digest";
import { signWeekendDigestToken, verifyWeekendDigestToken, weekendDigestUnsubscribePath } from "../../server/services/weekend-digest-token";
import { composeWeekendDigestEmail, digestEventPhoto } from "../../server/services/weekend-digest-email";

const TOKYO = "Asia/Tokyo";
// Thursday, Dec 10 2026, 6:30 PM in Kyoto.
const THU_EVENING = new Date("2026-12-10T09:30:00.000Z");
const W = digestWeekFor("2026-12-10", TOKYO);

const ev = (over: Partial<DigestEventInput> & { sourceId: string }): DigestEventInput => ({
  title: over.sourceId,
  venue: "Hall",
  firstDate: "2026-12-12",
  lastDate: "2026-12-12",
  startTime: "14:00",
  ...over,
});

describe("weekend digest", () => {
  it("W1 the send window and the week key", () => {
    assert.deepEqual(
      { sendDate: W.sendDate, weekKey: W.weekKey, start: W.weekendStart, end: W.weekendEnd },
      { sendDate: "2026-12-10", weekKey: "2026-12-11", start: "2026-12-11", end: "2026-12-13" },
    );
    // Saturday noon in Kyoto is 03:00 UTC.
    assert.equal(W.expiresAt.toISOString(), "2026-12-12T03:00:00.000Z");
    assert.equal(digestWindowAt(THU_EVENING, TOKYO)?.weekKey, "2026-12-11");
    // 5:59 PM is early, 9:00 PM is closed, Friday is never a send day.
    assert.equal(digestWindowAt(new Date("2026-12-10T08:59:00.000Z"), TOKYO), null);
    assert.ok(digestWindowAt(new Date("2026-12-10T11:59:00.000Z"), TOKYO));
    assert.equal(digestWindowAt(new Date("2026-12-10T12:00:00.000Z"), TOKYO), null);
    assert.equal(digestWindowAt(new Date("2026-12-11T09:30:00.000Z"), TOKYO), null);
    // The same instant is Thursday 9:30 AM in Lisbon: not Porto's window. Porto's is 6 PM Lisbon.
    assert.equal(digestWindowAt(THU_EVENING, "Europe/Lisbon"), null);
    assert.equal(digestWindowAt(new Date("2026-12-10T18:10:00.000Z"), "Europe/Lisbon")?.weekKey, "2026-12-11");
    assert.equal(digestWindowAt(THU_EVENING, "Not/AZone"), null);
    // The next send date: Thursday itself until the window closes, then the Thursday after.
    assert.equal(nextDigestSendDate(new Date("2026-12-08T03:00:00.000Z"), TOKYO), "2026-12-10");
    assert.equal(nextDigestSendDate(THU_EVENING, TOKYO), "2026-12-10");
    assert.equal(nextDigestSendDate(new Date("2026-12-10T12:30:00.000Z"), TOKYO), "2026-12-17");
  });

  it("W2 off by default; on needs a verified address and a city we run", () => {
    for (const none of [null, undefined, {}, { settings: {} }, { weekendDigest: null }, { weekendDigest: { enabled: true } }, { weekendDigest: { enabled: true, marketKey: "atlantis" } }]) {
      assert.equal(weekendDigestIsOn(none), false);
    }
    assert.equal(weekendDigestIsOn({ weekendDigest: { enabled: "true", marketKey: "kyoto" } }), false, "only a real true is on");
    assert.equal(weekendDigestIsOn({ weekendDigest: { enabled: true, marketKey: "kyoto" } }), true);
    assert.equal(digestMarket("KYOTO")?.cityName, "Kyoto");
    assert.equal(digestMarket("atlantis"), null);

    const now = new Date("2026-12-08T00:00:00.000Z");
    const on = nextWeekendDigestPreference({ current: {}, body: { enabled: true, marketKey: "kyoto", source: "feed_prompt" }, emailVerified: true, now });
    assert.deepEqual(on, { ok: true, preference: { enabled: true, marketKey: "kyoto", optedInAt: now.toISOString(), source: "feed_prompt" } });
    assert.deepEqual(nextWeekendDigestPreference({ current: {}, body: { enabled: true, marketKey: "kyoto" }, emailVerified: false, now }), { ok: false, reason: "unverified_email" });
    assert.deepEqual(nextWeekendDigestPreference({ current: {}, body: { enabled: true }, emailVerified: true, now }), { ok: false, reason: "city_required" });
    assert.deepEqual(nextWeekendDigestPreference({ current: {}, body: { enabled: true, marketKey: "atlantis" }, emailVerified: true, now }), { ok: false, reason: "unknown_city" });
    // Turning it off keeps the city and the opt-in record, and needs no verified address.
    const saved = { weekendDigest: on.ok ? on.preference : null };
    const off = nextWeekendDigestPreference({ current: saved, body: { enabled: false }, emailVerified: false, now: new Date("2026-12-20T00:00:00.000Z") });
    assert.deepEqual(off, { ok: true, preference: { enabled: false, marketKey: "kyoto", optedInAt: now.toISOString(), source: "feed_prompt" } });
    // Changing city while on keeps the original opt-in.
    const moved = nextWeekendDigestPreference({ current: saved, body: { enabled: true, marketKey: "porto" }, emailVerified: true, now: new Date("2026-12-20T00:00:00.000Z") });
    assert.equal(moved.ok && moved.preference.marketKey, "porto");
    assert.equal(moved.ok && moved.preference.optedInAt, now.toISOString());
    assert.equal(readWeekendDigestPreference(saved)?.source, "feed_prompt");
    // The body is strict.
    assert.equal(weekendDigestBodySchema.safeParse({ enabled: true, marketKey: "kyoto", userId: "x" }).success, false);
    assert.equal(weekendDigestBodySchema.safeParse({ marketKey: "kyoto" }).success, false);
  });

  it("W3 only this weekend or tonight, in the city, at most five", () => {
    const picked = selectDigestEvents(
      [
        ev({ sourceId: "sat" }),
        ev({ sourceId: "next-week", firstDate: "2026-12-19", lastDate: "2026-12-19" }),
        ev({ sourceId: "wed-past", firstDate: "2026-12-09", lastDate: "2026-12-09" }),
        ev({ sourceId: "outside", outsideCity: true }),
        ev({ sourceId: "" }),
        ev({ sourceId: "sat" }),
        ev({ sourceId: "thu-morning", firstDate: "2026-12-10", lastDate: "2026-12-10", startTime: "09:00" }),
        ev({ sourceId: "thu-night", firstDate: "2026-12-10", lastDate: "2026-12-10", startTime: "19:00" }),
        ev({ sourceId: "long-run", firstDate: "2026-12-01", lastDate: "2026-12-20", startTime: null }),
      ],
      W,
    ).map((e) => e.sourceId);
    assert.deepEqual(picked, ["thu-night", "long-run", "sat"]);
    const many = Array.from({ length: 9 }, (_, i) => ev({ sourceId: `e${i}`, startTime: `1${i}:00` }));
    assert.equal(selectDigestEvents(many, W).length, DIGEST_MAX_EVENTS);
    assert.equal(digestHasEnoughEvents(0), false);
    assert.equal(digestHasEnoughEvents(1), true);
  });

  it("W4 verified local expert events first, then tonight, then start time", () => {
    const order = selectDigestEvents(
      [
        ev({ sourceId: "sun", firstDate: "2026-12-13", lastDate: "2026-12-13", startTime: null }),
        ev({ sourceId: "sat-2pm" }),
        ev({ sourceId: "tonight", firstDate: "2026-12-10", lastDate: "2026-12-10", startTime: "19:30" }),
        ev({ sourceId: "expert-sun", firstDate: "2026-12-13", lastDate: "2026-12-13", sharedBy: { name: "Mika S.", handle: "mika" } }),
        ev({ sourceId: "expert-sat", startTime: "10:00", sharedBy: { name: "Mika S." } }),
        ev({ sourceId: "fri", firstDate: "2026-12-11", lastDate: "2026-12-11", startTime: "20:00" }),
      ],
      W,
    ).map((e) => e.sourceId);
    assert.deepEqual(order, ["expert-sat", "expert-sun", "tonight", "fri", "sat-2pm"]);
  });

  it("W5 badges", () => {
    assert.deepEqual(digestEventBadges(ev({ sourceId: "a", isFree: true }), W), { tonight: false, thisWeekend: true, free: true, expert: false });
    assert.equal(digestEventBadges(ev({ sourceId: "a", isFree: null, priceLine: null }), W).free, false, "a missing price is not free");
    assert.equal(digestEventBadges(ev({ sourceId: "a", isFree: false }), W).free, false);
    const tonight = digestEventBadges(ev({ sourceId: "t", firstDate: "2026-12-10", lastDate: "2026-12-10", startTime: "18:00" }), W);
    assert.deepEqual([tonight.tonight, tonight.thisWeekend], [true, false]);
    assert.equal(digestEventBadges(ev({ sourceId: "x", sharedBy: { name: "  " } }), W).expert, false);
    assert.equal(digestEventLine(ev({ sourceId: "a", venue: "Kyoto Concert Hall", priceLine: "From JPY 3,500" }), W), "Sat, Dec 12 \u00B7 2:00 PM \u00B7 Kyoto Concert Hall \u00B7 From JPY 3,500");
    assert.equal(digestEventLine(ev({ sourceId: "a", venue: null, neighbourhood: "Kamigyo", startTime: null, isFree: true, priceLine: "Free" }), W), "Sat, Dec 12 \u00B7 Kamigyo");
    assert.equal(digestClock("00:05"), "12:05 AM");
    assert.equal(digestClock(null), null);
    assert.equal(digestClock("25:00"), null);
  });

  it("W6 the plan block", () => {
    const plan = (over: Partial<DigestPlanInput>): DigestPlanInput => ({
      id: "p1", title: "Kyoto in December", destination: "Kyoto", marketSlug: "kyoto", startDate: "2026-12-19", endDate: "2026-12-23",
      datesConfirmedAt: "2026-11-01T00:00:00.000Z", timezone: TOKYO, toBook: 3, ...over,
    });
    assert.deepEqual(digestPlanBlock([plan({})], "kyoto", THU_EVENING, TOKYO), { tripId: "p1", title: "Kyoto in December", daysToGo: 9, onNow: false, toBook: 3 });
    // Nothing left to book: the stat is left out, never 0.
    assert.equal("toBook" in digestPlanBlock([plan({ toBook: 0 })], "kyoto", THU_EVENING, TOKYO)!, false);
    // Hidden: another city, placeholder dates, a finished trip, no plans.
    assert.equal(digestPlanBlock([plan({ marketSlug: "porto" })], "kyoto", THU_EVENING, TOKYO), null);
    assert.equal(digestPlanBlock([plan({ datesConfirmedAt: null })], "kyoto", THU_EVENING, TOKYO), null);
    assert.equal(digestPlanBlock([plan({ startDate: "2026-12-01", endDate: "2026-12-09" })], "kyoto", THU_EVENING, TOKYO), null);
    assert.equal(digestPlanBlock([], "kyoto", THU_EVENING, TOKYO), null);
    // Under way: no day count.
    assert.deepEqual(digestPlanBlock([plan({ startDate: "2026-12-09", endDate: "2026-12-12", toBook: 0 })], "kyoto", THU_EVENING, TOKYO), { tripId: "p1", title: "Kyoto in December", daysToGo: null, onNow: true });
    // Several: the one that starts first. A plan with no title reads its destination.
    const first = digestPlanBlock([plan({ id: "late", startDate: "2027-01-05", endDate: "2027-01-08" }), plan({ id: "soon", title: " ", startDate: "2026-12-11", endDate: "2026-12-12" })], "kyoto", THU_EVENING, TOKYO);
    assert.deepEqual([first?.tripId, first?.title, first?.daysToGo], ["soon", "Kyoto", 1]);
    assert.equal(WEEKEND_DIGEST_COPY.daysToGo(1), "day to go");
  });

  it("W7 the variant is free in this build, and the dedupe key names the account and the week", () => {
    assert.equal(digestVariantFor({ userId: "u1" }), "free");
    assert.equal(digestDedupeKey("u1", "2026-12-11"), "weekend-digest:u1:2026-12-11");
  });

  it("W8 the unsubscribe token", () => {
    const token = signWeekendDigestToken("user-123", "secret-a");
    assert.equal(verifyWeekendDigestToken(token, "secret-a"), "user-123");
    assert.equal(verifyWeekendDigestToken(token, "secret-b"), null, "another secret");
    assert.equal(verifyWeekendDigestToken(`${token.slice(0, -1)}${token.endsWith("0") ? "1" : "0"}`, "secret-a"), null, "tampered signature");
    const other = signWeekendDigestToken("user-999", "secret-a");
    assert.equal(verifyWeekendDigestToken(`${other.split(".")[0]}.${token.split(".")[1]}`, "secret-a"), null, "another account's id under this signature");
    for (const bad of ["", ".", "abc", "abc.", ".abc", null, undefined, 42, "x".repeat(700)]) assert.equal(verifyWeekendDigestToken(bad, "secret-a"), null);
    assert.equal(token.includes("@"), false);
    assert.match(weekendDigestUnsubscribePath("user-123", "secret-a"), /^\/email\/weekend-digest\/unsubscribe\?token=[A-Za-z0-9_.%-]+$/);
    assert.equal(maskEmail("leon@example.com"), "l***@example.com");
    assert.equal(maskEmail("nope"), "");
  });

  const compose = (over: Partial<Parameters<typeof composeWeekendDigestEmail>[0]> = {}) =>
    composeWeekendDigestEmail({
      cityName: "Kyoto",
      marketKey: "kyoto",
      window: W,
      events: [
        ev({ sourceId: "lantern-walk", title: "Arashiyama <winter> lantern walk", firstDate: "2026-12-10", lastDate: "2026-12-10", startTime: "18:30", isFree: true }),
        ev({ sourceId: "weavers", title: "Nishijin weavers open studio", sharedBy: { name: "Mika S." } }),
      ],
      plan: null,
      variant: "free",
      baseUrl: "https://app.example",
      unsubscribeUrl: "https://app.example/email/weekend-digest/unsubscribe?token=t",
      footer: { html: "<p>Sender: Traveloure</p>", text: "Sender: Traveloure" },
      ...over,
    });

  it("W9 the composer", () => {
    const mail = compose()!;
    assert.equal(mail.subject, "This weekend in Kyoto: 2 events");
    assert.equal(mail.eventCount, 2);
    assert.match(mail.html, /Arashiyama &lt;winter&gt; lantern walk/, "titles are escaped");
    assert.match(mail.html, /href="https:\/\/app\.example\/events\/lantern-walk\?utm_source=weekend_digest"/);
    assert.match(mail.html, /href="https:\/\/app\.example\/discover\/location\/kyoto\?utm_source=weekend_digest"/);
    assert.match(mail.html, /Verified event from local expert Mika S\./);
    assert.match(mail.html, /unsubscribe\?token=t"[^>]*>Unsubscribe</);
    assert.match(mail.html, /Sender: Traveloure/);
    assert.match(mail.html, /You get this email because you turned on the weekend digest for Kyoto\./);
    assert.doesNotMatch(mail.html, /Your upcoming plan/, "no plan, no plan block");
    assert.doesNotMatch(mail.html, /<script|google|gstatic/i);
    assert.match(mail.text, /See event: https:\/\/app\.example\/events\/weavers\?utm_source=weekend_digest/);
    assert.match(mail.text, /Sender: Traveloure/);
    assert.equal(compose({ events: [ev({ sourceId: "one", title: "Only one" })] })!.subject, "This weekend in Kyoto: 1 event");

    const withPlan = compose({ plan: { tripId: "trip-1", title: "Kyoto in December", daysToGo: 9, onNow: false, toBook: 3 } })!;
    assert.match(withPlan.html, /Your upcoming plan/);
    assert.match(withPlan.html, />9<\/b> days to go/);
    assert.match(withPlan.html, />3<\/b> still to book/);
    assert.match(withPlan.html, /href="https:\/\/app\.example\/plans\/trip-1\?utm_source=weekend_digest"/);
    const underway = compose({ plan: { tripId: "trip-1", title: "Kyoto", daysToGo: null, onNow: true } })!;
    assert.match(underway.html, /Your trip is on now/);
    assert.doesNotMatch(underway.html, /still to book/);

    // Never an empty email, and never one without an unsubscribe link or a city.
    assert.equal(compose({ events: [] }), null);
    assert.equal(compose({ unsubscribeUrl: "  " }), null);
    assert.equal(compose({ cityName: "" }), null);
    // The reserved slots: empty in the free digest, placed above the events and below the plan when given.
    const slotted = compose({ topSlot: { html: "<p>TOP</p>", text: "TOP" }, bottomSlot: { html: "<p>BOTTOM</p>", text: "BOTTOM" } })!;
    assert.ok(slotted.html.indexOf("TOP") < slotted.html.indexOf("See event"));
    assert.ok(slotted.html.indexOf("BOTTOM") > slotted.html.indexOf("See everything on in Kyoto"));
  });

  it("W10 photos: licensed and credited, never a Google photo", () => {
    const base = "https://app.example";
    const commons = "https://upload.wikimedia.org/wikipedia/commons/a/a1/Lanterns.jpg";
    assert.deepEqual(digestEventPhoto(ev({ sourceId: "a", imagePath: commons, imageAuthor: "A. Tanaka", imageLicense: "CC BY-SA 4.0" }), base), { src: commons, credit: "Photo: A. Tanaka, CC BY-SA 4.0" });
    assert.equal(digestEventPhoto(ev({ sourceId: "a", imagePath: commons, imageAuthor: "A. Tanaka" }), base), null, "no license on file");
    assert.equal(digestEventPhoto(ev({ sourceId: "a", imagePath: commons, imageLicense: "CC BY-SA 4.0" }), base), null, "no author on file");
    assert.equal(digestEventPhoto(ev({ sourceId: "a" }), base), null);
    for (const google of ["https://lh3.googleusercontent.com/p/abc", "https://maps.googleapis.com/maps/api/place/photo?photo_reference=x", "https://places.googleapis.com/v1/places/x/photos/y/media"]) {
      assert.equal(digestEventPhoto(ev({ sourceId: "g", imagePath: google, imageAuthor: "Someone", imageLicense: "CC BY 4.0" }), base), null);
    }
    const mail = compose({ events: [ev({ sourceId: "g", title: "With a Google photo", imagePath: "https://lh3.googleusercontent.com/p/abc", imageAuthor: "Someone", imageLicense: "CC BY 4.0" })] })!;
    assert.doesNotMatch(mail.html, /<img/);
    const credited = compose({ events: [ev({ sourceId: "c", title: "Credited", imagePath: commons, imageAuthor: "A. Tanaka", imageLicense: "CC BY-SA 4.0" })] })!;
    assert.match(credited.html, /<img src="https:\/\/upload\.wikimedia\.org/);
    assert.match(credited.html, /Photo: A\. Tanaka, CC BY-SA 4\.0/);
  });

  it("W11 copy", () => {
    const strings: string[] = [];
    for (const value of Object.values(WEEKEND_DIGEST_COPY)) {
      if (typeof value === "string") strings.push(value);
      else strings.push((value as (...a: any[]) => string)("Kyoto", "l***@example.com", 3));
    }
    for (const s of strings) {
      assert.doesNotMatch(s, /\u2014|\u2013/, `no dash in: ${s}`);
      assert.match(s, /^[A-Z0-9a-z{]/);
      assert.doesNotMatch(s, /\b[A-Z][a-z]+ [A-Z][a-z]+ [A-Z][a-z]+\b/, `sentence case: ${s}`);
    }
    assert.equal(WEEKEND_DIGEST_COPY.fromExpert, "From a local expert");
    assert.equal(WEEKEND_DIGEST_COPY.expertCredit("Mika S."), "Verified event from local expert Mika S.");
    assert.equal(WEEKEND_DIGEST_COPY.preview(["A", "B", "C"]), "A, B and more.");
    assert.equal(WEEKEND_DIGEST_COPY.preview(["A"]), "A.");
    assert.equal(WEEKEND_DIGEST_COPY.range("2026-12-11", "2026-12-13", 4), "Fri, Dec 11 to Sun, Dec 13 \u00B7 4 events");
  });
});
