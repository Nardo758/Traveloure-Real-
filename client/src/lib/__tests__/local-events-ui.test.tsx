/**
 * Local events posted by local experts: the client screens (board-expert-local-events, part 2).
 *
 *   F  the form: three price answers and never a fourth, the pin is required, License spelling, no draft, no upload
 *   L  the list: status pills, our message only while sent back, an ended event cannot change
 *   A  the admin panel: Approve needs the "I checked this event" tick and no Missing check
 *   D  the feed tile and Details: "Shared by {name}, local expert" to the storefront, no review date, no booking button
 *
 * No network: every render is from fixtures, and the map is never mounted (it loads in the browser only).
 *
 * Run: npx tsx --test client/src/lib/__tests__/local-events-ui.test.tsx
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import React from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LocalEventForm } from "@/components/expert/local-event-form";
import { LocalEventCard } from "@/components/expert/local-event-list";
import { LocalEventReviewPanel, eventReviewKey, type LocalEventReviewCard } from "@/components/admin/local-event-review-panel";
import {
  coverCreditNotes,
  EMPTY_EVENT_FORM,
  eventFormBody,
  eventFormFromSubmission,
  eventFormIssues,
  EVENT_PRICE_OPTIONS,
  eventStatusText,
  LOCAL_EVENT_COPY,
  paidAmount,
  type EventFormState,
  type MyEventView,
} from "@/lib/local-event-form";
import { canApproveEvent, canSendBackEvent, changedLabels, EVENT_REVIEW_COPY, postedByLine } from "@/lib/local-event-review";
import { eventDetailsContent } from "@/lib/details-sections";
import { bentoFront, bentoPrice, bentoSharedBy } from "@/lib/bento-front";
import { EVENT_COPY, sharedByLine, type EventCheckLine } from "@shared/expert-local-events";

const NOW = new Date("2026-12-11T03:00:00.000Z");
const CITIES = [{ name: "Kyoto", currency: "JPY", timeZone: "Asia/Tokyo" }];
const CTX = { approvedCities: ["Kyoto"], sentThisWeek: 0, isNew: true, now: NOW };
const FILLED: EventFormState = {
  ...EMPTY_EVENT_FORM,
  title: "Gion lantern night market", city: "Kyoto", venue: "Yasaka Shrine", venueAddress: "625 Gionmachi Kitagawa",
  pin: { lat: 35.0037, lng: 135.7785 }, startsOn: "2026-12-19", startTime: "18:00",
  price: "paid", priceAmount: "1500", verifyKind: "link", verifyUrl: "https://yasaka-shrine.example/lantern-market",
};
const read = (p: string) => fs.readFileSync(p, "utf8");
const render = (node: React.ReactNode, client = new QueryClient()) =>
  renderToString(<QueryClientProvider client={client}>{node}</QueryClientProvider>).replace(/<!-- -->/g, "");
const noop = () => {};

// ── F: the form ────────────────────────────────────────────────────────────────────────────────

test("F1 the price is Free, Paid or no price line, and nothing on the form says By quote", () => {
  assert.deepEqual(EVENT_PRICE_OPTIONS.map((o) => o.value), ["free", "paid", "none"]);
  assert.deepEqual(EVENT_PRICE_OPTIONS.map((o) => o.label), ["Free", "Paid", "Don't show a price"]);
  const html = render(<LocalEventForm cities={CITIES} now={NOW} onDone={noop} onCancel={noop} />);
  assert.equal((html.match(/name="event-price"/g) ?? []).length, 3);
  assert.doesNotMatch(html, /quote/i);
  for (const value of Object.values(LOCAL_EVENT_COPY)) assert.doesNotMatch(value, /quote/i);
  assert.doesNotMatch(read("client/src/components/expert/local-event-form.tsx"), /by quote|custom_quote/i);
});

test("F2 an empty form is refused, and the pin is one of the things it asks for", () => {
  const issues = eventFormIssues({ ...EMPTY_EVENT_FORM, city: "Kyoto" }, CTX);
  const by = Object.fromEntries(issues.map((i) => [i.field, i.message]));
  assert.equal(by.title, "Add the event title.");
  assert.equal(by.venue, "Add the venue.");
  assert.equal(by.pin, "Drop the pin on the venue.");
  assert.equal(by.startsOn, "Add the start date.");
  assert.equal(by.verify, "Add one way for us to verify this.");
});

test("F3 a complete event passes; taking the pin away is the one thing that then refuses it", () => {
  assert.deepEqual(eventFormIssues(FILLED, CTX), []);
  const noPin = eventFormIssues({ ...FILLED, pin: null }, CTX);
  assert.deepEqual(noPin, [{ field: "pin", message: EVENT_COPY.dropPin }]);
});

test("F4 the body carries the hand-placed point and the price answer, and no currency, status or author", () => {
  const body = eventFormBody(FILLED) as Record<string, unknown>;
  assert.equal(body.venueLat, 35.0037);
  assert.equal(body.venueLng, 135.7785);
  assert.equal(body.priceKind, "paid");
  assert.equal(body.priceAmount, 1500);
  for (const key of ["priceCurrency", "status", "authorId", "reviewNotes", "id"]) assert.ok(!(key in body), key);
  const none = eventFormBody({ ...FILLED, price: "none" }) as Record<string, unknown>;
  assert.equal(none.priceKind, null);
  assert.equal(none.priceAmount, null);
  const free = eventFormBody({ ...FILLED, price: "free", priceAmount: "900" }) as Record<string, unknown>;
  assert.equal(free.priceKind, "free");
  assert.equal(free.priceAmount, null);
});

test("F5 a paid event needs a whole amount above zero", () => {
  assert.equal(paidAmount("1,500"), 1500);
  for (const bad of ["", "0", "12.5", "-4", "free", "by quote"]) assert.equal(paidAmount(bad), null, bad);
  const issues = eventFormIssues({ ...FILLED, priceAmount: "" }, CTX);
  assert.deepEqual(issues, [{ field: "priceAmount", message: "Add the price per person." }]);
});

test("F6 a time that is not announced sends no time at all", () => {
  const body = eventFormBody({ ...FILLED, timeNotAnnounced: true }) as Record<string, unknown>;
  assert.equal(body.startTime, null);
  assert.equal(body.startsOn, "2026-12-19");
});

test("F7 the form says where the event goes, spells License the US way, and has no draft and no upload", () => {
  const html = render(<LocalEventForm cities={CITIES} now={NOW} initial={FILLED} onDone={noop} onCancel={noop} />);
  assert.match(html, /Our team checks every event before it shows on the feed\./);
  assert.match(html, />License</);
  assert.match(html, />Photographer</);
  assert.match(html, />Source</);
  assert.doesNotMatch(html, /Licence/);
  assert.doesNotMatch(html, /Pexels/);
  assert.match(html, /From Wikimedia Commons or Unsplash, or a photo you took\./);
  assert.doesNotMatch(html, /Save draft|type="file"|Upload a flyer/i);
  assert.match(html, /Send for verification/);
  assert.match(html, /OpenStreetMap contributors/);
  assert.match(html, /JPY/);
});

test("F8 the pin is placed on our street map: no Google tile, key, geocode or photo in the picker", () => {
  const map = read("client/src/components/expert/local-event-pin-map.tsx");
  assert.match(map, /\/api\/maps\/tiles/);
  assert.match(map, /react-leaflet/);
  const code = map.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(code, /google|gstatic|geocode|MAPS_BROWSER_KEY/i);
  const form = read("client/src/components/expert/local-event-form.tsx");
  assert.doesNotMatch(form, /google|geocode|MAPS_BROWSER_KEY/i);
});

test("F9 a cover with a link and no full credit says which parts are missing", () => {
  assert.deepEqual(coverCreditNotes({ imagePath: "", imageAuthor: "", imageLicense: "", imageSource: "" }), []);
  const notes = coverCreditNotes({ imagePath: "https://example.org/a.jpg", imageAuthor: "Aiko", imageLicense: "", imageSource: "" });
  assert.deepEqual(notes.map((n) => n.message), ["Add the license.", "Add the source."]);
});

const VIEW: MyEventView = {
  id: "ev-1", status: "in_review", editReviewStatus: null, displayStatus: "in_review", title: "Gion lantern night market", city: "Kyoto",
  neighbourhoodId: null, venue: "Yasaka Shrine", venueAddress: null, venueLat: 35.0037, venueLng: 135.7785,
  startsAt: "2026-12-19T09:00:00.000Z", endsAt: "2026-12-19T13:00:00.000Z", startTimeKnown: true,
  priceKind: "paid", priceCents: 150000, priceCurrency: "JPY", priceLine: "From JPY 1,500", description: null,
  imagePath: null, imageAuthor: null, imageLicense: null, imageSource: null, verifyKind: "link", verifyUrl: "https://yasaka-shrine.example/x", verifyNote: null,
  teamMessage: null, editWaiting: false, canEdit: true, canWithdraw: true, submittedAt: "2026-12-11T02:00:00.000Z", reviewedAt: null,
};

test("F10 editing reads the event back in the city's own time, and a live event says the live version stays", () => {
  const form = eventFormFromSubmission(VIEW);
  assert.equal(form.startsOn, "2026-12-19");
  assert.equal(form.startTime, "18:00");
  assert.equal(form.endTime, "22:00");
  assert.equal(form.price, "paid");
  assert.equal(form.priceAmount, "1500");
  assert.deepEqual(form.pin, { lat: 35.0037, lng: 135.7785 });
  const live = render(<LocalEventForm cities={CITIES} now={NOW} editing={{ ...VIEW, status: "live", displayStatus: "live" }} onDone={noop} onCancel={noop} />);
  assert.match(live, /This event is live\. Your edit goes to our team first\. The checked version stays on the feed\./);
  const fresh = render(<LocalEventForm cities={CITIES} now={NOW} editing={VIEW} onDone={noop} onCancel={noop} />);
  assert.doesNotMatch(fresh, /This event is live\./);
});

// ── L: the list ────────────────────────────────────────────────────────────────────────────────

test("L1 the four states read In review, Live on feed, Sent back and Ended", () => {
  assert.deepEqual(eventStatusText(VIEW), { pill: "In review", line: "Sent Dec 11, 2026. Our team is checking it." });
  assert.deepEqual(eventStatusText({ ...VIEW, displayStatus: "live", reviewedAt: "2026-12-09T03:00:00.000Z" }), { pill: "Live on feed", line: "Checked Dec 9, 2026. Travelers can see it." });
  assert.equal(eventStatusText({ ...VIEW, displayStatus: "sent_back" }).pill, "Sent back");
  assert.deepEqual(eventStatusText({ ...VIEW, displayStatus: "ended" }), { pill: "Ended", line: "This event is over. It is no longer on the feed." });
});

test("L2 our message shows only while the event is sent back, with Fix and send again", () => {
  const back = render(<LocalEventCard event={{ ...VIEW, displayStatus: "sent_back", status: "sent_back", teamMessage: "Send the organizer's own page." }} onEdit={noop} />);
  assert.match(back, /Message from our team/);
  assert.match(back, /Send the organizer&#x27;s own page\./);
  assert.match(back, /Fix and send again/);
  const review = render(<LocalEventCard event={{ ...VIEW, teamMessage: "old message" }} onEdit={noop} />);
  assert.doesNotMatch(review, /Message from our team|old message/);
  assert.match(review, />Edit</);
  assert.match(review, />Withdraw</);
});

test("L3 an ended event has no Edit and no Withdraw; a live one links to the feed and flags a waiting edit", () => {
  const ended = render(<LocalEventCard event={{ ...VIEW, displayStatus: "ended", status: "live", canEdit: false, canWithdraw: false }} onEdit={noop} />);
  assert.match(ended, />Ended</);
  assert.doesNotMatch(ended, /button-edit-event|button-withdraw-event|View on feed/);
  const live = render(<LocalEventCard event={{ ...VIEW, displayStatus: "live", status: "live", editReviewStatus: "pending", editWaiting: true }} onEdit={noop} />);
  assert.match(live, /Live on feed/);
  assert.match(live, /href="\/events\/ev-1"/);
  assert.match(live, /Your edit is with our team\. The checked version stays on the feed until we approve it\./);
});

test("L4 a reviewer note on the object is never drawn on the expert's card", () => {
  const html = render(<LocalEventCard event={{ ...VIEW, reviewNotes: "INTERNAL-ONLY", reviewedBy: "admin-1" } as any} onEdit={noop} />);
  assert.doesNotMatch(html, /INTERNAL-ONLY|admin-1/);
  const list = read("client/src/components/expert/local-event-list.tsx");
  assert.doesNotMatch(list, /reviewNotes/);
  assert.doesNotMatch(read("client/src/lib/local-event-form.ts"), /reviewNotes:/);
});

// ── A: the admin panel ─────────────────────────────────────────────────────────────────────────

const MET: EventCheckLine[] = [
  { key: "date", state: "met", message: "Date. Starts in the future and ends after it starts." },
  { key: "place", state: "met", message: "Place. The pin is on the map and inside Kyoto." },
  { key: "cover", state: "check", message: "Cover. A credit is missing, so the event goes live without its photo." },
  { key: "link", state: "met", message: "Link. Not a partner or ticket reseller site." },
  { key: "duplicate", state: "met", message: "Duplicate. No similar event that day." },
];
const MISSING: EventCheckLine[] = MET.map((l) => (l.key === "link" ? { key: "link", state: "missing", message: "Link. This is a partner or ticket reseller site." } : l));

test("A1 Approve needs the I-checked tick and no Missing check; a Check line does not block", () => {
  assert.equal(canApproveEvent({ ticked: false, checks: MET, awaitsReview: true }), false);
  assert.equal(canApproveEvent({ ticked: true, checks: MET, awaitsReview: true }), true);
  assert.equal(canApproveEvent({ ticked: true, checks: MISSING, awaitsReview: true }), false);
  assert.equal(canApproveEvent({ ticked: true, checks: MET, awaitsReview: false }), false);
  assert.equal(canSendBackEvent({ message: "   ", awaitsReview: true }), false);
  assert.equal(canSendBackEvent({ message: "Send the organizer's page.", awaitsReview: true }), true);
});

const card = (over: Partial<LocalEventReviewCard> = {}, sub: Record<string, unknown> = {}): LocalEventReviewCard => ({
  submission: {
    id: "sub-1", status: "in_review", title: "Gion lantern night market", city: "Kyoto", venue: "Yasaka Shrine", venueAddress: "625 Gionmachi Kitagawa",
    startsAt: "2026-12-19T09:00:00.000Z", endsAt: null, startTimeKnown: true, priceKind: "free", description: "Paper lanterns.",
    verifyKind: "link", verifyUrl: "https://yasaka-shrine.example/x", verifyNote: "I live nearby.", reviewNotes: "Called the shrine office.", submittedAt: "2026-12-11T02:00:00.000Z", ...sub,
  },
  authorName: "Aiko Tanaka", awaitsReview: true, isLiveEdit: false, checks: MET, changed: [], timeZone: "Asia/Tokyo", ...over,
});
const panel = (data: LocalEventReviewCard) => {
  const client = new QueryClient();
  client.setQueryData(eventReviewKey("sub-1"), data);
  return render(<LocalEventReviewPanel id="sub-1" onDone={noop} />, client);
};

test("A2 the panel opens with the tick off and Approve off, and shows the event, the evidence and the checks", () => {
  const html = panel(card());
  assert.match(html, /I checked this event against the link, flyer or note/);
  const approve = /<button[^>]*data-testid="button-approve-event-sub-1"[^>]*>/.exec(html)?.[0] ?? "";
  assert.match(approve, /disabled=""/);
  assert.match(html, /Approve and put on feed/);
  assert.match(html, /Posted by Aiko Tanaka, local expert · sent Dec 11, 2026/);
  assert.match(html, /Open the link in a new tab/);
  assert.match(html, /I live nearby\./);
  assert.match(html, /Automated checks/);
  for (const line of MET) assert.ok(html.includes(line.message.replace(/'/g, "&#x27;")), line.key);
  assert.match(html, /Only our team sees these\. The expert never does\./);
  assert.match(html, /Message to the expert \(sent when you send it back\)/);
  assert.match(html, /Approve needs the tick above and no Missing check\. Send back needs a message\./);
  assert.doesNotMatch(html, /Take off feed/);
});

test("A3 an edit to a live event is flagged, lists what changed, and offers Take off feed", () => {
  const html = panel(card({ isLiveEdit: true, changed: ["startsAt", "nights", "priceCents", "priceKind", "officialUrl"] }, { status: "live", editReviewStatus: "pending" }));
  assert.match(html, /Edit to a live event/);
  assert.match(html, /What changed<\/span>: When, Price, Official link/);
  assert.match(html, /Approve the edit/);
  assert.match(html, /Take off feed/);
  assert.deepEqual(changedLabels(["venueLat", "venueLng", "blurb", "unknown"]), ["Where", "Description"]);
});

test("A4 the approve request always sends confirmed: true, and only from a click the gate allows", () => {
  const src = read("client/src/components/admin/local-event-review-panel.tsx");
  assert.match(src, /\/approve`, \{ confirmed: true, reviewNotes: notes \}/);
  assert.match(src, /disabled=\{busy \|\| !approveOn\}/);
  assert.match(src, /const approveOn = canApproveEvent\(\{ ticked, checks: data\.checks, awaitsReview: data\.awaitsReview \}\)/);
  assert.match(src, /useState\(false\);\n  const \[refusal/);
  assert.equal(postedByLine("Aiko Tanaka", null), "Posted by Aiko Tanaka, local expert");
  assert.equal(EVENT_REVIEW_COPY.sendBack, "Send back");
});

// ── D: the feed tile and Details ───────────────────────────────────────────────────────────────

const FEED = {
  id: "fe-1", sourceId: "sub-1", title: "Gion lantern night market", city: "Kyoto", date: "2026-12-19", venueName: "Yasaka Shrine",
  isFree: false, priceLine: "From JPY 1,500", sharedBy: { name: "Aiko Tanaka", handle: "aiko" },
};

test("D1 the tile carries the credit to the storefront, by name and handle only, and the price as written", () => {
  const item = { kind: "event", id: "fe-1", data: FEED } as any;
  assert.deepEqual(bentoSharedBy(item), { text: "Shared by Aiko Tanaka, local expert", href: "/s/aiko" });
  assert.equal(bentoPrice(item), "From JPY 1,500");
  assert.deepEqual(bentoFront(item, { city: "Kyoto", timeZone: "Asia/Tokyo" }).sharedBy, { text: "Shared by Aiko Tanaka, local expert", href: "/s/aiko" });
  const noHandle = bentoSharedBy({ kind: "event", id: "x", data: { ...FEED, sharedBy: { name: "Kenji Mori", handle: null, id: "user-9", userId: "user-9" } } } as any);
  assert.deepEqual(noHandle, { text: "Shared by Kenji Mori, local expert", href: null });
  assert.equal(bentoSharedBy({ kind: "event", id: "y", data: { title: "Other event" } } as any), null);
  assert.equal(bentoSharedBy({ kind: "loose-gem", id: "g", data: FEED } as any), null);
  assert.equal(bentoPrice({ kind: "event", id: "z", data: { title: "No price", sharedBy: FEED.sharedBy } } as any), null);
});

test("D2 Details names the local expert with a storefront link, the address and the price line, and no booking link", () => {
  const credit = { name: "Aiko Tanaka", handle: "aiko" };
  const content = eventDetailsContent({
    when: "Sat, Dec 19", venue: "Yasaka Shrine", address: "625 Gionmachi Kitagawa", area: "Gion", priceNote: "From JPY 1,500",
    overview: "Paper lanterns.", officialUrl: "https://yasaka-shrine.example/x", ticketUrl: null,
    sharedBy: { line: sharedByLine(credit), href: "/s/aiko" },
  });
  const organizer = content.sections.find((s) => s.testId === "section-organizer")!;
  assert.deepEqual(organizer.links, [
    { label: "Shared by Aiko Tanaka, local expert", href: "/s/aiko", testId: "details-link-shared-by" },
    { label: "Organizer's page", href: "https://yasaka-shrine.example/x", testId: "details-link-official-site" },
  ]);
  const location = content.sections.find((s) => s.testId === "section-location")!;
  assert.ok(location.rows?.some((r: any) => r.label === "Address" && r.value === "625 Gionmachi Kitagawa"));
  assert.ok(content.chips.includes("From JPY 1,500"));
  const tickets = content.sections.find((s) => s.testId === "section-tickets")!;
  assert.deepEqual(tickets.links, []);
  const all = JSON.stringify(content);
  assert.doesNotMatch(all, /Get tickets|Book now|"Book"/);
  assert.doesNotMatch(all, /Checked by a reviewer/);
  assert.doesNotMatch(all, /userId|user_id|authorId/);
});

test("D3 an expert with no storefront is named without a link; no price line draws no price chip", () => {
  const content = eventDetailsContent({ when: "Sat, Dec 19", venue: "Arashiyama bamboo grove", sharedBy: { line: "Shared by Kenji Mori, local expert", href: null } });
  const organizer = content.sections.find((s) => s.testId === "section-organizer")!;
  assert.deepEqual(organizer.paragraphs, ["Shared by Kenji Mori, local expert"]);
  assert.deepEqual(organizer.links, []);
  assert.deepEqual(content.chips, ["Sat, Dec 19", "Arashiyama bamboo grove"]);
  const plain = eventDetailsContent({ when: "Sat, Dec 19", venue: "Chion-in", organizerName: "Chion-in", officialUrl: "https://chion-in.example" });
  assert.deepEqual(plain.sections.find((s) => s.testId === "section-organizer")!.links, [{ label: "Official site", href: "https://chion-in.example", testId: "details-link-official-site" }]);
});

test("D4 the review-date line (E127) is in no client file, and Details passes the credit by handle", () => {
  for (const file of [
    "client/src/components/details/EventDetails.tsx", "client/src/lib/details-sections.ts", "client/src/lib/bento-front.ts",
    "client/src/lib/local-event-form.ts", "client/src/lib/local-event-review.ts", "client/src/components/expert/local-event-list.tsx",
  ]) assert.doesNotMatch(read(file), /Checked by a reviewer/, file);
  const details = read("client/src/components/details/EventDetails.tsx");
  assert.match(details, /sharedByLine\(sharedBy\)/);
  assert.match(details, /`\/s\/\$\{encodeURIComponent\(sharedBy\.handle\)\}`/);
});
