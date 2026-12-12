/**
 * Dec 10 2026: /ready-made/:id is the ready-made card, mounted live, with the store page's buy flow moved over.
 *   L1 the route's id loads the card, and Book is the page's buy control wired to the purchase handler;
 *   L2 the purchase handler: signed out, 202, 409 with a clone, and any other answer;
 *   L3 a bad or unpublished id draws the not-found state;
 *   L4 the page keeps the private-stops line and draws no day outline.
 * Run: npx tsx --test client/src/components/plancard/__tests__/ready-made-live-page.test.tsx
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Route, Router } from "wouter";
// tsconfig keeps `jsx: preserve`; under tsx the classic runtime needs React in scope.
(globalThis as any).React = React;
// The providers the page sits under read browser storage when they mount; a server render has none.
const emptyStore = { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {}, key: () => null, length: 0 };
(globalThis as any).localStorage ??= emptyStore;
(globalThis as any).sessionStorage ??= emptyStore;
import ReadyMadeDetailPage from "../../../pages/ready-made-detail";
import { startReadyMadePurchase } from "../../../lib/ready-made-purchase";
import { GuestTripProvider } from "../../../contexts/GuestTripContext";
import { SignInModalProvider } from "../../../contexts/SignInModalContext";
import { PlanningProvider } from "../../../contexts/PlanningContext";
import { ActiveConsoleProvider } from "../../../contexts/ActiveConsoleContext";
import { TripQueueProvider } from "../../../contexts/TripQueueContext";
import { TooltipProvider } from "../../../components/ui/tooltip";

const listing = {
  id: "rm-1",
  title: "Three days in Kyoto",
  planType: "cultural",
  planTypeCustom: null,
  market: "Kyoto",
  durationDays: 3,
  bestSeason: null,
  pricingMode: "fixed",
  priceCents: 90000,
  heroImageUrl: null,
  heroImageMeta: null,
  transport: { state: "included", pickupType: null, note: null, pickupPlace: null },
  goodToKnow: ["Best from April to November."],
  dayOutline: [{ dayNumber: 1, title: "Kiyomizu-dera & more" }],
  badge: null,
  insideCounts: null,
  authorName: "Aiko",
  authorHandle: null,
  section: "trips_by_locals",
};

function renderPage(id: string, seed: (qc: QueryClient) => void): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, queryFn: async () => null } } });
  seed(qc);
  return renderToString(
    <QueryClientProvider client={qc}>
      <Router ssrPath={`/ready-made/${id}`}>
        <GuestTripProvider>
          <SignInModalProvider>
            <ActiveConsoleProvider>
              <TooltipProvider>
                <TripQueueProvider>
                  <PlanningProvider>
                    <Route path="/ready-made/:id">
                      <ReadyMadeDetailPage />
                    </Route>
                  </PlanningProvider>
                </TripQueueProvider>
              </TooltipProvider>
            </ActiveConsoleProvider>
          </SignInModalProvider>
        </GuestTripProvider>
      </Router>
    </QueryClientProvider>,
  );
}

describe("the live ready-made page", () => {
  it("L1 the route's id loads the card, and Book is the buy control wired to the purchase handler", () => {
    const html = renderPage("rm-1", (qc) => qc.setQueryData(["/api/ready-made/rm-1"], { listing, preview: false }));
    assert.match(html, /Three days in Kyoto/);
    assert.match(html, /READY-MADE/i);
    assert.match(html, /<button[^>]*data-testid="button-buy-rm"[^>]*>Book<\/button>/);
    assert.match(html, /\$900\.00/);
    assert.doesNotMatch(html, /Add to plan/);
    // The press is the one purchase start, and nothing else.
    const src = readFileSync("client/src/pages/ready-made-detail.tsx", "utf8");
    assert.match(src, /onPress: \(\) => void startPurchase\(\)/);
    assert.match(src, /const startPurchase = \(\) =>\s+startReadyMadePurchase\(/);
    assert.match(src, /bookTestId=\{waitlistHref \? "button-rm-waitlist" : "button-buy-rm"\}/);
  });

  it("L2 the purchase handler keeps the store page's four outcomes", async () => {
    const run = async (signedIn: boolean, status: number, body: any) => {
      const seen: any = { calls: [] as string[], toasts: [] as any[], nav: [] as string[], intents: [] as any[] };
      await startReadyMadePurchase({
        id: "rm-1",
        signedIn,
        listingPriceCents: 90000,
        fetch: async (url, init) => {
          seen.calls.push(`${init.method} ${url}`);
          return { status, json: async () => body };
        },
        toast: (t) => seen.toasts.push(t),
        navigate: (to) => seen.nav.push(to),
        openCheckout: (i) => seen.intents.push(i),
      });
      return seen;
    };
    const out = await run(false, 202, {});
    assert.deepEqual(out.calls, [], "a signed-out press makes no request");
    assert.equal(out.toasts[0].title, "Sign in to buy this trip");

    const ok = await run(true, 202, { clientSecret: "cs", paymentIntentId: "pi_1", listing: { priceCents: 90000 } });
    assert.deepEqual(ok.calls, ["POST /api/ready-made/rm-1/purchase"]);
    assert.deepEqual(ok.intents, [{ clientSecret: "cs", paymentIntentId: "pi_1", amount: 90000 }]);

    const bought = await run(true, 409, { purchase: { cloneTripId: "trip-9" } });
    assert.deepEqual(bought.nav, ["/plans/trip-9"]);
    assert.deepEqual(bought.intents, []);

    const gone = await run(true, 404, { message: "This trip is not available." });
    assert.equal(gone.toasts[0].title, "Purchase unavailable");
    assert.equal(gone.toasts[0].description, "This trip is not available.");
    assert.deepEqual(gone.intents, []);
  });

  it("L3 a bad or unpublished id draws the not-found state", () => {
    const html = renderPage("missing", (qc) => qc.setQueryData(["/api/ready-made/missing"], { message: "Trip not found" } as any));
    assert.match(html, /data-testid="rm-not-found"/);
    assert.match(html, /Trip not found/);
    assert.match(html, /It may have been removed or isn(&#x27;|')t available yet\./);
    assert.match(html, /href="\/ready-made"/);
    assert.doesNotMatch(html, /button-buy-rm/);
  });

  it("L4 the page keeps the private-stops line and draws no day outline", () => {
    const html = renderPage("rm-1", (qc) => qc.setQueryData(["/api/ready-made/rm-1"], { listing, preview: false }));
    assert.match(html, /stay private until this trip is yours/);
    assert.doesNotMatch(html, /Day outline/);
    assert.doesNotMatch(html, /Kiyomizu-dera &amp; more/);
    assert.match(html, />Included</);
    assert.doesNotMatch(html, /Transport between stops is included/);
  });
  it("L5 Book is the only buy action: no Start a plan on the page, and the price lines sit in the Booking section", () => {
    const html = renderPage("rm-1", (qc) => qc.setQueryData(["/api/ready-made/rm-1"], { listing, preview: false }));
    assert.doesNotMatch(html, /button-plan-entry-ready-made/);
    assert.doesNotMatch(readFileSync("client/src/pages/ready-made-detail.tsx", "utf8"), /PlanEntryCta/);
    const booking = html.slice(html.indexOf('data-testid="section-booking"'));
    assert.match(booking.slice(0, booking.indexOf("rm-notes")), /text-rm-price-caption/);
    assert.match(html, /<ul[^>]*data-testid="details-section-bullet-list"/);
  });
});
