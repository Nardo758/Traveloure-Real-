/**
 * The plan landing and the no-plan page (board-landing and board-landing-v2, approved Dec 10 2026):
 * the no-plan view pills, waitlist marks, day order on the trip's dates, the first-stop line, the logo's
 * last-opened plan, the share page's eyebrow and the stop row beside a thumbnail.
 * No network, no database, no map library.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import * as React from "react";
import { Router } from "wouter";
(globalThis as any).React = React;
import {
  activeDayOrder,
  cityChipStyle,
  cityPinStyle,
  dayOfTotalLine,
  firstStopLineShown,
  firstStopSeenKey,
  noPlanCities,
  noPlanParts,
  noPlanPhoneParts,
  noPlanPins,
  orderDayColumns,
  planningPromptsShown,
  type NoPlanViewId,
} from "../r3-landing";
import { r3HomeDecision, r3HomePlanId } from "../r3-home";
import { R3_LANDING_COPY } from "../r3-facts";
import { occasionLayoutForGroup } from "../r3-occasion-layout";
import { R3NoPlanView } from "../../components/r3/NoPlanView";
import { PlanShareView } from "../../pages/plan-share";

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

const CITIES = noPlanCities(["kyoto"], ["porto", "goa", "kyoto", "atlantis"]);
const MAP = createElement("div", { "data-testid": "fake-map" });
const page = (props: Record<string, unknown> = {}) =>
  renderToString(
    createElement(
      Router,
      { ssrPath: "/" } as any,
      createElement(R3NoPlanView, {
        cities: CITIES,
        desktop: true,
        view: "days-map",
        onView() {},
        tab: "days",
        onTab() {},
        selectedSlug: null,
        opening: null,
        minting: false,
        mintError: false,
        onPick() {},
        map: MAP,
        ...props,
      } as any),
    ),
  );
const count = (html: string, needle: string) => html.split(needle).length - 1;

test("no plan: all three view pills are live and each draws something", () => {
  const views = occasionLayoutForGroup(null).views;
  assert.deepEqual(views.map((v) => v.label), ["Days and map", "Days only", "Map only"], "no Calendar pill");

  const drawn: Record<NoPlanViewId, { card: boolean; map: boolean }> = { "days-map": { card: true, map: true }, days: { card: true, map: false }, map: { card: false, map: true } };
  for (const view of Object.keys(drawn) as NoPlanViewId[]) {
    const parts = noPlanParts(view);
    assert.equal(parts.card, drawn[view].card, view);
    assert.equal(parts.map, drawn[view].map, view);
    assert.ok(parts.card || parts.map, `${view} draws something`);
    assert.ok(parts.card || parts.chipsUnderMap, `${view} always offers the cities`);

    const html = page({ view });
    assert.equal(html.includes('data-testid="r3-no-plan-day"'), drawn[view].card, `${view} card`);
    assert.equal(html.includes('data-testid="fake-map"'), drawn[view].map, `${view} map`);
    assert.equal(count(html, 'data-testid="r3-no-plan-cities"'), 1, `${view} lists the cities once`);
    assert.equal(count(html, 'aria-pressed="true"'), 1, `${view} is the one pressed pill`);
    assert.match(html, new RegExp(`data-testid="r3-view-${view}"[^>]*data-active="true"`));
    for (const v of views) assert.match(html, new RegExp(`data-testid="${v.testId}"`));
    assert.doesNotMatch(html, /disabled=""|aria-disabled|cursor-not-allowed/, "no dead control on the page");
  }

  const html = page();
  assert.match(html, /data-testid="r3-title"[^>]*>Plan a trip</);
  assert.match(html, /data-testid="r3-day-label"[^>]*>Day 1</);
  assert.match(html, /data-question="where"[^>]*>Where to\?</);
  assert.ok(html.includes(R3_LANDING_COPY.noPlanLine));
  assert.ok(html.includes(R3_LANDING_COPY.tapCity));
  assert.doesNotMatch(html, /Next:|Look around first|Calendar|What you&#x27;ve told us|Finalize plan|r3-share|r3-menu/);

  // 390: the two tabs, both live.
  assert.deepEqual(noPlanPhoneParts("days"), { card: true, map: false, chipsUnderMap: false });
  assert.deepEqual(noPlanPhoneParts("map"), { card: false, map: true, chipsUnderMap: true });
  const phoneDays = page({ desktop: false, tab: "days" });
  const phoneMap = page({ desktop: false, tab: "map" });
  assert.match(phoneDays, /r3-phone-tab-days/);
  assert.match(phoneDays, /r3-no-plan-day/);
  assert.doesNotMatch(phoneDays, /fake-map|r3-view-days-map/);
  assert.match(phoneMap, /fake-map/);
  assert.match(phoneMap, /r3-no-plan-under-map/);
  assert.doesNotMatch(phoneMap, /r3-no-plan-day"/);
  for (const h of [phoneDays, phoneMap]) assert.doesNotMatch(h, /disabled=""/);

  // The pills and tabs change state; a pick goes to the one handler.
  const src = read("client/src/pages/r3-no-plan.tsx");
  const viewSrc = read("client/src/components/r3/NoPlanView.tsx");
  assert.match(viewSrc, /onClick=\{\(\) => onView\(v\.id as NoPlanViewId\)\}/);
  assert.match(viewSrc, /<PhoneTabs tab=\{tab\} onChange=\{onTab\} \/>/);
  assert.match(src, /onView=\{setView\}[\s\S]*onTab=\{setTab\}/);
  assert.match(src, /<CityPinsMap cities=\{cities\} selectedSlug=\{chosenSlug\} onPick=\{pick\} \/>/, "a pin does what its chip does");
  assert.doesNotMatch(src, /lookAround|r3LayoutFooter|emptyIdeaStep/);
  assert.equal("lookAround" in R3_LANDING_COPY, false, "Look around first is retired");
});

test("no plan: a waitlist city is a dashed chip and a hollow pin; an open city is solid and filled", () => {
  assert.deepEqual(CITIES.map((c) => [c.slug, c.open]), [["kyoto", true], ["porto", false], ["goa", false]], "open first, each once, unknown slugs left out");
  for (const c of CITIES) {
    assert.deepEqual(cityChipStyle(c), { dashed: !c.open, tag: !c.open });
    assert.deepEqual(cityPinStyle(c), { hollow: !c.open });
    assert.ok(c.point && Math.abs(c.point.lat) <= 90 && Math.abs(c.point.lng) <= 180, "our own city coordinates");
  }
  assert.equal(noPlanPins([...CITIES, { slug: "x", name: "X", open: false, point: null }]).length, 3, "no coordinates: a chip and no pin");

  const html = page();
  assert.match(html, /<button[^>]*class="[^"]*border-dashed[^"]*"[^>]*data-city="porto"[^>]*data-open="false"[^>]*data-dashed="true"/);
  assert.match(html, /data-city="porto"[^>]*>.*?<span>Porto<\/span><span[^>]*data-testid="r3-no-plan-city-tag"[^>]*>Waitlist<\/span>/);
  const kyoto = html.match(/<button[^>]*data-city="kyoto"[^>]*>.*?<\/button>/)![0];
  assert.doesNotMatch(kyoto, /border-dashed|Waitlist/);
  assert.match(kyoto, /data-open="true"[^>]*data-dashed="false"/);
  assert.match(html, /r3-no-plan-legend-open[\s\S]*r3-no-plan-legend-waitlist/);
  assert.doesNotMatch(page({ cities: noPlanCities(["kyoto"], []) }), /r3-no-plan-legend-waitlist|Waitlist/, "no waitlist city: no waitlist legend");

  // Tapping a waitlist city opens the existing waitlist step and creates nothing.
  const step = page({ selectedSlug: "porto", opening: "March 2027" });
  assert.match(step, /data-testid="r3-no-plan-waitlist"[^>]*data-city="porto"/);
  assert.match(step, /Opening March 2027/);
  assert.match(step, /Join the Porto waitlist/);
  const src = read("client/src/pages/r3-no-plan.tsx");
  assert.match(src, /if \(r3EmptyCityChoice\(city\.open\) !== "mint"\) \{\n\s+setChosen/);

  const pin = read("client/src/components/r3/CityPinsMap.tsx");
  assert.match(pin, /const hollow = cityPinStyle\(city\)\.hollow;/);
  assert.match(pin, /data-hollow="\$\{hollow \? "true" : "false"\}"/);
  assert.match(pin, /background:#fff;border:2px solid \$\{INK\}/, "hollow: white inside an ink ring");
  assert.doesNotMatch(pin, /google|Polyline|polyline/i, "our tiles and pins only, no lines");
  assert.match(pin, /OpenStreetMap contributors/);
});

test("on the trip's dates: today first, past days last, and the planning prompts are not drawn", () => {
  assert.deepEqual(activeDayOrder([1, 2, 3, 4, 5], 3), [3, 4, 5, 1, 2]);
  assert.deepEqual(activeDayOrder([1, 2, 3], 1), [1, 2, 3]);
  assert.deepEqual(activeDayOrder([1, 2, 3], 3), [3, 1, 2]);
  assert.deepEqual(activeDayOrder([1, 2, 3], null), [1, 2, 3], "off the dates: the plan's own order");
  assert.deepEqual(activeDayOrder([1, 2, 3], 9), [1, 2, 3], "a day the plan does not have changes nothing");
  const cols = [{ day: 1, label: "a" }, { day: 2, label: "b" }, { day: 3, label: "c" }];
  assert.deepEqual(orderDayColumns(cols, 2).map((c) => c.label), ["b", "c", "a"]);
  assert.deepEqual(orderDayColumns(cols, null), cols);

  assert.equal(dayOfTotalLine(2, 3), "Day 2 of 3");
  assert.equal(dayOfTotalLine(null, 3), null);
  assert.equal(dayOfTotalLine(4, 3), null);
  assert.equal(planningPromptsShown(2), false);
  assert.equal(planningPromptsShown(null), true);

  const surface = read("client/src/pages/r3/PlanningSurface.tsx");
  assert.match(surface, /const promptsShown = planningPromptsShown\(todayDay\);/);
  assert.match(surface, /\{!occasionMode && promptsShown && \(desktop \|\| phoneTab === "days"\) \? \(\n\s+<div [^>]*data-testid="r3-strip"/, "facts and Next: go");
  assert.match(surface, /\{readinessShown && \(occasionMode \|\| promptsShown\) \? <ReadinessLine/, "readiness goes");
  assert.match(surface, /data-testid="r3-day-of-total">\{dayOfTotal\}/);
  assert.match(surface, /todayDay=\{occasionMode \? null : todayDay\}/);
  const board = read("client/src/components/r3/DaysBoard.tsx");
  assert.match(board, /orderDayColumns\(columns, todayDay\)\.filter/);
  assert.match(board, /data-today=\{isToday \? "true" : undefined\}/);
  assert.match(read("client/src/components/r3/PhoneDays.tsx"), /orderDayColumns\(columns, todayDay\)\.map/);
  // The order on a plan that is not on its dates: title, facts with Next:, readiness, then the days.
  const at = (s: string) => { const i = surface.indexOf(s); assert.ok(i > 0, s); return i; };
  const order = [at('data-testid="r3-title"'), at('data-testid="r3-strip"'), at("<ReadinessLine"), at('<section className="mt-4" data-testid="r3-days"')];
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.doesNotMatch(surface, /<PaymentBand\b/, "the payment band is not on the plan page");
  assert.match(read("client/src/components/plancard/FinalizeBookingModal.tsx"), /<PaymentBand tripId=\{trip\.id\} \/>/, "it is in the paying step");
});

test("the first-stop line goes with the first stop, for good", () => {
  const base = { todayDay: null, occasionMode: false };
  assert.equal(firstStopLineShown({ ...base, stopCount: 0, everHadStop: false }), true);
  assert.equal(firstStopLineShown({ ...base, stopCount: 1, everHadStop: true }), false, "gone with the first stop");
  assert.equal(firstStopLineShown({ ...base, stopCount: 0, everHadStop: true }), false, "and it does not come back when that stop is removed");
  assert.equal(firstStopLineShown({ ...base, stopCount: 3, everHadStop: false }), false);
  assert.equal(firstStopLineShown({ stopCount: 0, everHadStop: false, todayDay: 1, occasionMode: false }), false, "not on the trip's dates");
  assert.equal(firstStopLineShown({ stopCount: 0, everHadStop: false, todayDay: null, occasionMode: true }), false);
  assert.equal(firstStopSeenKey("t1"), "traveloure.firstStopSeen.t1");
  assert.notEqual(firstStopSeenKey("t1"), firstStopSeenKey("t2"), "kept per plan");

  const surface = read("client/src/pages/r3/PlanningSurface.tsx");
  assert.match(surface, /\{firstStopLineShown\(\{ stopCount: stops\.length, everHadStop, todayDay, occasionMode \}\) \? \(\n\s+<div [^>]*data-testid="r3-empty-plan"/);
  assert.match(surface, /if \(stops\.length > 0\) window\.localStorage\.setItem\(firstStopSeenKey\(tripId\), "1"\);/);
});

test("the logo opens the last-opened plan while it is live, and /dashboard goes straight to the plan", () => {
  const now = new Date("2027-03-01T12:00:00Z");
  const plans = [
    { id: "soon", startDate: "2027-03-10", endDate: "2027-03-12", destination: "Kyoto, Japan", timezone: "Asia/Tokyo", datesConfirmedAt: "2027-01-01T00:00:00Z" },
    { id: "later", startDate: "2027-06-10", endDate: "2027-06-12", destination: "Kyoto, Japan", timezone: "Asia/Tokyo", datesConfirmedAt: "2027-01-01T00:00:00Z" },
    { id: "over", startDate: "2026-06-10", endDate: "2026-06-12", destination: "Kyoto, Japan", timezone: "Asia/Tokyo", datesConfirmedAt: "2026-01-01T00:00:00Z" },
  ] as any[];
  assert.equal(r3HomePlanId(plans, now), "soon");
  assert.equal(r3HomePlanId(plans, now, "later"), "later", "the plan last open wins");
  assert.equal(r3HomePlanId(plans, now, "over"), "soon", "a past plan is never home");
  assert.equal(r3HomePlanId(plans, now, "someone-elses"), "soon", "an id not in the account's list is ignored");
  const input = { onHome: true, legacyOptOut: false, authLoading: false, signedIn: true, role: "user", plans, plansLoading: false, plansError: false, now };
  assert.deepEqual(r3HomeDecision({ ...input, lastOpenedId: "later" }), { kind: "plan", tripId: "later" });
  assert.deepEqual(r3HomeDecision({ ...input, plans: [] }), { kind: "no-plan" });

  const gate = read("client/src/pages/r3-no-plan.tsx");
  assert.match(gate, /window\.localStorage\.getItem\(LAST_OPENED_PLAN_KEY\)/);
  assert.match(read("client/src/components/r3/TopBar.tsx"), /href="\/"/, "the logo goes to the home gate");
  const app = read("client/src/App.tsx");
  assert.match(app, /if \(!isLoading && user && \(user\.role === "user" \|\| user\.role === "traveler"\)\) return <TravelerHomeRedirect \/>;/);
  assert.match(read("client/src/components/SignInModal.tsx"), /destination = await fetchTravelerHomePath\(\);/);
});

test("the share page puts the answer first", () => {
  const data: any = {
    plan: { title: "Autumn in Kyoto", destinationCity: "Kyoto", startDate: "2027-11-02", endDate: "2027-11-04", datesConfirmed: true, group: "trips" },
    ownerFirstName: "Maya",
    events: [],
    days: [{ dayNumber: 1, label: "Day 1", date: "2027-11-02", items: [{ id: "i1", title: "Fushimi Inari walk", startTime: "09:00", endTime: null, locationName: null, kind: "activity" }] }],
    rsvpOpen: true,
  };
  const share = (d: any, token?: string) => renderToString(createElement(PlanShareView, { data: d, token } as any));
  assert.match(share(data, "tok"), /data-testid="plan-share-eyebrow"[^>]*>YOU ARE INVITED</);
  assert.match(share({ ...data, rsvpOpen: false }, "tok"), /data-testid="plan-share-eyebrow"[^>]*>Traveloure</, "replies closed: nobody is being asked");
  assert.match(share(data), /data-testid="plan-share-eyebrow"[^>]*>Traveloure</);
  const src = read("client/src/pages/plan-share.tsx");
  const form = src.indexOf("{token ? <PlanShareRsvpForm token={token} data={data} /> : null}");
  assert.ok(form > 0 && form < src.indexOf('data-testid="plan-share-event"') && form < src.indexOf('data-testid="plan-share-day"'), "the question sits above the plan");
  assert.match(src, />Are you coming\?</);
});

test("a stop with a thumbnail gives its name the card's full width", () => {
  const board = read("client/src/components/r3/DaysBoard.tsx");
  const stacked = board.slice(board.indexOf('data-layout="stacked"'), board.indexOf('data-layout="inline"'));
  assert.ok(stacked.length > 0);
  const top = stacked.slice(0, stacked.indexOf('<div className="mt-1.5 min-w-0">{details}</div>'));
  assert.ok(top.length > 0, "the details sit under the top row");
  assert.match(top, /data-testid="r3-stop-thumb"/);
  assert.match(top, /onDetails\?\.\(stop, weekdayOf\(col\), e\.currentTarget\)/, "the thumbnail still opens the stop sheet");
  assert.match(top, /\{timeRow\}[\s\S]*\{menu\}/);
  assert.doesNotMatch(top, /r3-stop-name/, "the name is not beside the thumbnail");
  assert.match(board, /const details = \(\n\s+<>[\s\S]*data-testid="r3-stop-name"/);
  assert.match(board, /h-11 w-11 shrink-0 rounded-lg object-cover/, "still 44px");
});
