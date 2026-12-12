/**
 * The two service-card facts a traveler is allowed to see, in one place.
 *
 * A missing location is ABSENCE, never "Unknown" and never a placeholder line.
 * A rating needs at least five reviews; fewer is not a rating yet. Callers hide the
 * whole line rather than drawing stars, a count or a "New" badge.
 */

export function serviceLocationLine(location: string | null | undefined): string | null {
  const value = (location ?? "").trim();
  if (!value || value.toLowerCase() === "unknown") return null;
  return value;
}

export function serviceRatingVisible(
  reviewCount: number | string | null | undefined,
  averageRating: number | string | null | undefined,
): boolean {
  const count = Number(reviewCount ?? 0);
  const rating = Number(averageRating ?? 0);
  return Number.isFinite(count) && count >= 5 && Number.isFinite(rating) && rating > 0;
}
