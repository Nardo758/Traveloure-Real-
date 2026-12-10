/**
 * The public plan page (ledger `2026-12-08-plan-share-rsvp`, Batch 1 item A3).
 *
 * Renders the exported pure views with react-dom/server (the repo's client test style): the loading
 * skeleton, the one 404 sentence, and a loaded plan with a private-stop count. The no-price pin is a
 * render assertion: no price, cost or currency ever appears in the markup.
 *
 * Run: npx tsx --test client/src/pages/plan-share.test.tsx
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import type { PublicPlanSharePayload } from "@shared/plan-share";
import { PlanShareLoading, PlanShareUnavailable, PlanShareView } from "./plan-share";

// tsconfig keeps JSX in "preserve"; the tsx transform's classic runtime reads the global React.
(globalThis as any).React = React;

const PAYLOAD: PublicPlanSharePayload = {
  plan: {
    title: "Autumn in Kyoto",
    destinationCity: "Kyoto",
    startDate: "2027-11-02",
    endDate: "2027-11-04",
    datesConfirmed: true,
    group: "trips",
  },
  ownerFirstName: "Maya",
  events: [
    { id: "event-1", title: "Tea ceremony", date: "2027-11-03", startTime: "14:00", venueName: "Camellia House" },
  ],
  days: [
    {
      dayNumber: 1,
      label: "Day 1",
      date: "2027-11-02",
      items: [
        { id: "item-1", title: "Fushimi Inari walk", startTime: "09:00", endTime: "11:00", locationName: "Fushimi Inari", kind: "activity" },
      ],
      localCount: 2,
    },
  ],
  rsvpSummary: { going: 0, maybe: 0, declined: 0 },
  rsvpOpen: true,
  heartsEnabled: false,
};

describe("the public plan page", () => {
  it("shows a silent loading skeleton with no invented sentence", () => {
    const html = renderToString(React.createElement(PlanShareLoading));
    assert.match(html, /data-testid="plan-share-loading"/);
    assert.match(html, /aria-busy="true"/);
    // No sentence is rendered while loading: the proposed copy list has no loading line.
    assert.equal(html.replace(/<[^>]+>/g, "").trim(), "");
  });

  it("shows the one unavailable sentence for a 404", () => {
    const html = renderToString(React.createElement(PlanShareUnavailable));
    assert.match(html, /data-testid="plan-share-unavailable"/);
    assert.match(html, /This link isn&#x27;t available\./);
  });

  it("renders the plan, the owner's first name, the days and the counted private stops", () => {
    // React inserts `<!-- -->` between adjacent text nodes; strip it before reading the copy.
    const html = renderToString(React.createElement(PlanShareView, { data: PAYLOAD })).replace(/<!--.*?-->/g, "");
    assert.match(html, /Autumn in Kyoto/);
    assert.match(html, /Shared by Maya/);
    assert.match(html, /Day 1/);
    assert.match(html, /Fushimi Inari walk/);
    assert.match(html, /2 stops are private and not shown\./);
    // The venue name shows; the street address is not in the payload, so it cannot render.
    assert.match(html, /Camellia House/);
  });

  it("never renders a price, a cost or a currency", () => {
    const html = renderToString(React.createElement(PlanShareView, { data: PAYLOAD }));
    assert.doesNotMatch(html, /\$/);
    assert.doesNotMatch(html, /\b(price|prices|cost|costs|estimatedCost|totalCost|fee|budget)\b/i);
    assert.doesNotMatch(html, /\b(USD|EUR|GBP|JPY)\b/);
  });

  it("never renders the owner's last name, email, trip id or the share token", () => {
    const html = renderToString(React.createElement(PlanShareView, { data: PAYLOAD }));
    assert.doesNotMatch(html, /@/);
    assert.doesNotMatch(html, /token/i);
    assert.doesNotMatch(html, /tripId/);
  });
});
