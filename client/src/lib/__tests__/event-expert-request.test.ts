import { test } from "node:test";
import assert from "node:assert/strict";
import { eventExpertRequestPayload, requestEventHelp } from "../event-expert-request";
import type { CityEventCard } from "@shared/city-events";

const event = {
  id: "e1", sourceId: "kyoto-event-1", title: "Kaomise kabuki at Minamiza", city: "Kyoto",
  venue: "Minamiza", firstDate: "2026-12-01", lastDate: "2026-12-24", nights: 24,
} as CityEventCard;

test("event request carries id, title, date and city; guest hits the sign-in gate", async () => {
  const body = eventExpertRequestPayload(event, "trip-1");
  assert.equal(body.tripId, "trip-1");
  assert.equal(body.destination, "Kyoto");
  assert.equal((body.optimizationContext as any).event.id, "kyoto-event-1");
  assert.equal((body.optimizationContext as any).event.firstDate, "2026-12-01");

  let returnTo: string | null = null;
  let posted = false;
  const result = await requestEventHelp({
    signedIn: false,
    event,
    tripId: null,
    openSignIn: (opts) => { returnTo = opts.returnTo; },
    post: async () => { posted = true; return { id: "x" }; },
  });
  assert.equal(result, "sign_in");
  assert.equal(returnTo, "/events/kyoto-event-1");
  assert.equal(posted, false);
});

test("signed-in event request posts to the existing queue rail", async () => {
  let posted = false;
  const result = await requestEventHelp({
    signedIn: true,
    event,
    tripId: null,
    openSignIn: () => {},
    post: async () => { posted = true; return { id: "request-1" }; },
  });
  assert.equal(result, "sent");
  assert.equal(posted, true);
});
