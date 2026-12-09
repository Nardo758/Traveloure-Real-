/**
 * "Coming up in our cities" render rules (ledger `2026-09-28-city-events`).
 *
 * S1 absent at zero events — nothing rendered, no heading, no placeholder (round 2: one event is enough).
 * S2 present at one or more, every value from the payload: tag, countdown, city · neighbourhood, venue; the heading
 *    names the marquee city ("What's on in Kyoto", round 2 rulings).
 * S3 a NULL neighbourhood is omitted, never "undefined" or a guess.
 * S4 "Plan around it" passes occasion `show`, the market, the event as the anchor, and its funnel
 *    door (`event_strip` on landing, `events_page` on /events — slip-funnel-events.md §3.1).
 * S5 a card for a city with no fallback photo renders no photo, never another city's.
 *
 * Run: npx tsx --test client/src/components/__tests__/landing-events-strip.test.tsx
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import React from "react";
import { renderToString } from "react-dom/server";
import { Router } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SignInModalProvider } from "../../contexts/SignInModalContext";
import { EventsStripContent, planAroundSource } from "../landing/events-strip";
import type { CityEventCard, CityEventsPayload } from "@shared/city-events";

(globalThis as any).React = React;

function card(i: number, over: Partial<CityEventCard> = {}): CityEventCard {
  return {
    id: `e${i}`,
    series: i === 1 ? "Kyoto Jazz Weekend" : null,
    title: `Show ${i}`,
    city: "Kyoto",
    marketKey: "kyoto",
    neighbourhood: i === 1 ? "Gion" : null,
    venue: `Hall ${i}`,
    startsAt: "2026-11-20T10:00:00.000Z",
    endsAt: i === 1 ? "2026-11-22T14:00:00.000Z" : null,
    nights: i === 1 ? 3 : 1,
    daysUntil: 10 + i,
    firstDate: "2026-11-20",
    lastDate: i === 1 ? "2026-11-22" : "2026-11-20",
    startTime: "19:00",
    ticketUrl: null,
    blurb: i === 1 ? "Three nights of jazz in the old town." : null,
    imagePath: null,
    vertical: null,
    venueLocality: null,
    ...over,
  };
}

function payload(n: number, over: (i: number) => Partial<CityEventCard> = () => ({})): CityEventsPayload {
  const events = Array.from({ length: n }, (_, k) => card(k + 1, over(k + 1)));
  return { windowDays: 180, total: n, events };
}

function render(p: CityEventsPayload | null, expertAvailable = true): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  qc.setQueryData(["/api/public/signup-mode"], { mode: "open" });
  qc.setQueryData(["/api/auth/user"], null);
  qc.setQueryData(["/api/expert-availability?city=Kyoto"], { available: expertAvailable });
  return renderToString(
    <QueryClientProvider client={qc}>
      <Router ssrPath="/">
        <SignInModalProvider>
          <EventsStripContent payload={p} market="kyoto" cityName="Kyoto" onPlanAround={() => {}} />
        </SignInModalProvider>
      </Router>
    </QueryClientProvider>,
  ).replace(/<!--.*?-->/g, "");
}

describe("city events strip", () => {
  // Round 2 rulings (sanctioned edit): the strip shows at one marquee event, hidden at zero.
  it("S1 absent at zero events", () => {
    assert.equal(render(null), "");
    assert.equal(render(payload(0)), "");
    assert.ok(render(payload(1)).includes('data-testid="section-city-events"'), "one event is enough");
  });

  it("S2 present at three, every value from the payload", () => {
    const html = render(payload(3));
    assert.ok(html.includes('data-testid="section-city-events"'));
    assert.ok(html.includes("What&#x27;s on in Kyoto") || html.includes("What's on in Kyoto"));
    assert.ok(html.includes("Next 180 days"));
    assert.ok(html.includes('href="/events"'));
    assert.ok(html.includes("Nov 20–22 · Hall 1"));
    assert.equal(html.includes("Three nights of jazz in the old town."), false, "blurb stays in Details");
    assert.equal(html.includes("Festival · 3 nights"), false);
    assert.equal(html.includes("Kyoto · Gion"), false);
    assert.equal(html.includes("city-event-date-"), false, "no DateBlock in the card");
    assert.equal(html.includes("city-event-tag-"), false, "no tag in the card");
    assert.equal(html.includes("city-event-credit-"), false, "compact header has no credit strip");
    assert.equal((html.match(/data-testid="city-event-details-/g) ?? []).length, 3);
  });

  it("S2b at most four cards", () => {
    const html = render(payload(6));
    assert.equal((html.match(/data-testid="city-event-details-/g) ?? []).length, 4);
  });

  it("S3 a NULL neighbourhood is omitted", () => {
    const html = render(payload(3));
    assert.ok(!html.includes("undefined"));
    assert.ok(!html.includes("null"));
  });

  it("S4 Plan around it passes show, the market, the event as the anchor, and its door", () => {
    const src = planAroundSource(card(1), "event_strip");
    assert.equal(src.door, "event_strip");
    assert.equal(planAroundSource(card(1), "events_page").door, "events_page");
    assert.equal(src.experienceSlug, "show");
    assert.equal(src.city, "Kyoto");
    assert.equal(src.country, "Japan");
    assert.deepEqual(src.anchor, {
      title: "Kyoto Jazz Weekend",
      firstDate: "2026-11-20",
      lastDate: "2026-11-22",
      startTime: "19:00",
      venue: "Hall 1",
    });
  });

  it("R-10 two shows of one tour are named with their own date and city", () => {
    const yoasobi = (day: string) =>
      card(1, {
        series: "YOASOBI Chowakusei dome tour",
        title: `YOASOBI — Chowakusei dome tour (${day.slice(5)})`,
        firstDate: day,
        lastDate: day,
        nights: 1,
        venueLocality: "Osaka",
        venueCity: "Osaka",
        outsideCity: true,
      });
    const oct24 = planAroundSource(yoasobi("2026-10-24"), "events_page");
    const oct25 = planAroundSource(yoasobi("2026-10-25"), "events_page");
    assert.equal(oct24.anchor?.title, "YOASOBI Chowakusei dome tour · Oct 24 · Osaka");
    assert.equal(oct25.anchor?.title, "YOASOBI Chowakusei dome tour · Oct 25 · Osaka");
    assert.notEqual(oct24.anchor?.title, oct25.anchor?.title);
    assert.equal(oct24.anchor?.firstDate, "2026-10-24");
    assert.equal(oct25.anchor?.firstDate, "2026-10-25");
  });

  it("S6 each surface sends its own door", () => {
    const src = fs.readFileSync("client/src/components/landing/events-strip.tsx", "utf8");
    assert.match(src, /<CityEventCards events=\{cards\} door="event_strip"/, "the landing strip is event_strip");
    // Edited by ledger `2026-10-06-events-calendar`: the /events "Coming up" block is retired, and
    // /events "What's on" carries the events_page door instead.
    const whatsOn = fs.readFileSync("client/src/components/events/WhatsOn.tsx", "utf8");
    assert.match(whatsOn, /planAroundSource\(event, "events_page"\)/, "/events What's on is events_page");
    assert.ok(!/EventsComingUpBlock/.test(src), "the /events Coming up block is gone");
  });

  it("F5 an event with only a city Pexels photo renders no img and no credit", () => {
    const html = render(payload(3, () => ({ city: "Kyoto", marketKey: "kyoto", imagePath: "https://images.pexels.com/photos/1/a.jpg" })));
    assert.doesNotMatch(html, /<img/, "no img for a stock city photo");
    assert.doesNotMatch(html, /city-event-credit-/, "compact header has no credit strip");
    assert.doesNotMatch(html, /City photo/, "the city-photo label is gone");
    assert.doesNotMatch(html, /Pexels/, "no Pexels credit");
  });

  it("a photo shared by two events shows on neither; one credited own photo shows", () => {
    const same = "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Shared.jpg/960px-Shared.jpg";
    const html = render(payload(2, () => ({ imagePath: same, imageAuthor: "A", imageLicense: "CC0", imageSource: "Wikimedia Commons" })));
    assert.doesNotMatch(html, /<img/, "shared src is not any one event's photo");
    const own = render(payload(2, (i) => ({ imagePath: i === 1 ? same : null, imageAuthor: "A", imageLicense: "CC0", imageSource: "Wikimedia Commons" })));
    assert.match(own, /<img/, "an unshared credited photo shows");
    assert.match(own, /A, CC0/);
    assert.doesNotMatch(own, new RegExp("LOCAL " + "TEST ONLY"));
    assert.doesNotMatch(own, /Wikimedia Commons/);
  });

  it("compact 88px headers when no card has a photo; 16:9 and credit when one does", () => {
    const none = render(payload(3));
    assert.match(none, /h-\[88px\]/);
    assert.doesNotMatch(none, /city-event-credit-/);
    const one = render(payload(2, (i) => (i === 1 ? { imagePath: "https://upload.wikimedia.org/a.jpg", imageAuthor: "A", imageLicense: "CC0", imageSource: "Wikimedia Commons" } : {})));
    assert.match(one, /aspect-\[16\/9\]/);
    assert.match(one, /city-event-credit-/);
    assert.match(one, /<img/);
  });

  it("a manual event with no ticketUrl shows outlined Book and targets the expert queue", () => {
    const html = render(payload(1, () => ({ ticketUrl: null })));
    assert.doesNotMatch(html, /bg-\[var\(--earn-teal\)\]/);
    assert.match(html, /border-\[color:var\(--earn-navy\)\]/);
    assert.match(html, /data-ticket-rail="expert_queue"/);
  });

  it("a real ticketUrl stays teal and external; no ticket still shows Book without an expert", () => {
    const ticket = render(payload(1, () => ({ ticketUrl: "https://tickets.example/e/1" })));
    assert.match(ticket, /bg-\[var\(--earn-teal\)\]/);
    assert.match(ticket, /href="https:\/\/tickets\.example\/e\/1"/);
    assert.doesNotMatch(ticket, /data-ticket-rail="expert_queue"/);
    const noExpert = render(payload(1, () => ({ ticketUrl: null })), false);
    assert.match(noExpert, /data-ticket-rail="expert_queue"/);
  });
});
