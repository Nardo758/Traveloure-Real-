/**
 * H (2026-12-05): does a city feed render the feed, or only the waitlist state?
 *
 * An operating market that is neither the marquee nor live answers `marketOpen:false` with a reduced
 * payload; the page must then draw ONLY the waitlist state — no tiles, no Details, no events. A
 * payload with no market (a city outside the operating markets) is not a waitlist city and keeps its
 * own behaviour. Pure, so the branch can be tested without a full page render.
 */
export type CityFeedGatePayload = {
  marketOpen?: boolean;
  market?: string | null;
} | null | undefined;

export function cityFeedGate(payload: CityFeedGatePayload): "waitlist" | "feed" {
  return payload && payload.marketOpen === false && payload.market ? "waitlist" : "feed";
}
