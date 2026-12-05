/**
 * P5-7b (2026-12-05). A category / affiliate recommendation tile is a shop window for a REAL
 * product, offer or link in this city. A bare category candidate ("Adventure Activity") has none,
 * so it must not be drawn at all — not even as a dashed or empty tile.
 *
 * The candidate's concrete product is `bookable.serviceId` (the approved listing behind it), plus
 * the shapes an affiliate/product candidate may carry (`productId`, `listingId`, `url`, `targetUrl`).
 * No field ⇒ no product ⇒ the tile is filtered before composition; nothing is deleted from the
 * database and no CSS hides it.
 */
export function recommendationHasRealProduct(candidate: unknown): boolean {
  const c = candidate as Record<string, any> | null | undefined;
  if (!c || typeof c !== "object") return false;
  const bookable = c.bookable && typeof c.bookable === "object" ? c.bookable : null;
  return Boolean(bookable?.serviceId || c.productId || c.listingId || c.url || c.targetUrl);
}

/** The candidates that name a real product/offer/link, in the engine's order (no re-ranking). */
export function realRecommendationCandidates<T>(candidates: readonly T[]): T[] {
  return candidates.filter(recommendationHasRealProduct);
}
