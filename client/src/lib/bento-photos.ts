/**
 * Bento tile text + photos (batch 4).
 *
 * ONE place that answers "what is this tile called?" and "which photo does it show?", so the
 * anchor, the 1x1 tile and the wide tile never disagree, and so the page can dedupe photos by
 * URL across EVERY area before anything renders.
 *
 * A tile with no photo is never a grey box: it renders the navy fallback with its title.
 */
import type { FeedItem } from "./feed-stream";

/** The composite item shapes the feed carries (a composed item wraps some listings in `candidate`). */
function record(value: unknown): Record<string, any> {
  return value && typeof value === "object" ? (value as Record<string, any>) : {};
}

function firstString(values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

/** The tile's visible title, from the item itself (never invented wording, only a last-resort label). */
export function bentoDisplayTitle(item: any): string {
  const data = record(item?.data);
  const candidate = record(data.candidate);
  const kind = item?.kind;
  if (kind === "expert" || kind === "lead-expert") {
    const name = firstString([
      `${data.firstName ?? ""} ${data.lastName ?? ""}`.trim(),
      data.displayName,
      data.name,
      data.handle,
      `${candidate.firstName ?? ""} ${candidate.lastName ?? ""}`.trim(),
    ]);
    return name ?? "Local expert";
  }
  return (
    firstString([
      data.placeName,
      data.title,
      data.name,
      data.serviceName,
      data.displayName,
      data.venueName,
      data.activityName,
      data.experienceName,
      candidate.placeName,
      candidate.title,
      candidate.name,
      candidate.displayName,
      candidate.serviceName,
      data.tagline,
    ]) ?? "Local pick"
  );
}

/** The tile's own photo, when it has one. */
export function bentoPhotoUrl(item: any): string | null {
  const data = record(item?.data);
  const candidate = record(data.candidate);
  return firstString([
    data.imageUrl,
    data.imagePath,
    data.photoUrl,
    candidate.imageUrl,
    candidate.imagePath,
    candidate.photoUrl,
    data.profileImageUrl,
    candidate.profileImageUrl,
  ]);
}

/** A stable key for one rendered tile, unique across areas (the same gem can sit in two sections). */
export function bentoPhotoKey(areaSlug: string, item: any): string {
  return `${areaSlug}::${item?.kind ?? "gem"}::${item?.id ?? ""}`;
}

/**
 * First tile to claim a URL keeps it; every later tile showing the same URL drops to the fallback.
 * Pure and order-driven: the caller passes the page's render order.
 */
export function dedupeBentoPhotos(entries: { key: string; url: string | null }[]): Map<string, string | null> {
  const claimed = new Set<string>();
  const out = new Map<string, string | null>();
  for (const entry of entries) {
    if (!entry.url || claimed.has(entry.url)) {
      out.set(entry.key, null);
      continue;
    }
    claimed.add(entry.url);
    out.set(entry.key, entry.url);
  }
  return out;
}
