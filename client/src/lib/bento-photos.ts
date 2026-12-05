/**
 * Bento tile text + photos (batch 4).
 *
 * ONE place that answers "what is this tile called?" and "which photo does it show?", so the
 * anchor, the 1x1 tile and the wide tile never disagree, and so the page can dedupe photos by
 * URL across EVERY area before anything renders.
 *
 * A tile with no photo is never a grey box: it takes a kind-keyed tint (item 11) and keeps its title.
 */
import type { FeedItem } from "./feed-stream";
import { wikimediaHeroThumbUrl } from "@shared/photo-srcset";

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

/** The tile's own photo, when it has one. P1: a Commons original is served as its 960 px thumb. */
export function bentoPhotoUrl(item: any): string | null {
  const data = record(item?.data);
  const candidate = record(data.candidate);
  const raw = firstString([
    data.imageUrl,
    data.imagePath,
    data.photoUrl,
    candidate.imageUrl,
    candidate.imagePath,
    candidate.photoUrl,
    data.profileImageUrl,
    candidate.profileImageUrl,
  ]);
  return raw ? (wikimediaHeroThumbUrl(raw) ?? raw) : null;
}

/** A stable key for one rendered tile, unique across areas (the same gem can sit in two sections). */
export function bentoPhotoKey(areaSlug: string, item: any): string {
  return `${areaSlug}::${item?.kind ?? "gem"}::${item?.id ?? ""}`;
}

/** The four fallback tints the mock uses for photo-less tiles (item 11). */
const BENTO_TINTS = [
  "linear-gradient(135deg,#CFE3D3,#6FA383)", // green
  "linear-gradient(135deg,#E5C6B6,#B97C7C)", // warm
  "linear-gradient(135deg,#F3E2B8,#D2A24C)", // gold
  "linear-gradient(135deg,#B9C8D8,#7C97B4)", // blue
] as const;
const KIND_TINT: Record<string, number> = { gem: 0, service: 1, event: 2, package: 3 };

/** A kind-keyed tint, rotated by `nth` so two touching fallbacks never share one (item 12). */
export function bentoFallbackTint(kind: string, nth = 0): string {
  return BENTO_TINTS[((KIND_TINT[kind] ?? 0) + nth) % BENTO_TINTS.length];
}

/** A price as the tile shows it: no trailing `.00`, no currency symbol until Q7 is answered (item 14). */
export function bentoPriceLabel(value: unknown): string | null {
  if (value == null || value === "") return null;
  const raw = String(value).trim();
  if (!raw) return null;
  return raw.replace(/\.00$/, "");
}

/** A feed date as one readable line: `2026-10-23` → `Fri, Oct 23` (item 8). */
export function bentoDateLabel(value: unknown): string {
  const raw = String(value ?? "").trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (!match) return raw;
  const date = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00`);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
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
