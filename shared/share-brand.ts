/**
 * THE SHARE-CARD AND OG BRAND RULE (P1-8; Leon's approved rule, Dec 12 2026).
 *
 * Every image Traveloure puts in front of someone else - a share card, an `og:image`, a link
 * preview - is one of exactly three things:
 *
 *   1. THE BRAND IMAGE. The real Traveloure mark (`BRAND_LOGO_SVG_PATH`, the committed SVG) and
 *      the brand OG cover (`BRAND_OG_IMAGE_PATH`). Not a re-drawn wordmark, not a letter in a
 *      coloured square, not a PNG screenshot of the logo.
 *   2. A LICENSED OR LOCAL-EXPERT PHOTO, WITH ITS CREDIT. Unsplash is allowed sitewide with the
 *      photographer's name, profile URL and download tracking, and Wikimedia Commons is the
 *      fallback (Leon, Dec 3 2026 - ledger `2026-12-03-unsplash-photos`); a local expert's own
 *      photo carries their credit. A licensed photo WITHOUT its credit is not admissible, so the
 *      credit travels with the image or the image does not render.
 *   3. NOTHING. An honest absence beats a photo of nowhere (CLAUDE.md 13). Where there is no brand
 *      image and no credited photo, the surface falls back to the brand OG cover or omits the tag.
 *
 * AND TWO THINGS ARE NEVER IN ONE:
 *
 *   * A STOCK OR PLACEHOLDER GENERATOR. `picsum.photos/seed/<anything>` is a photo of nowhere
 *      presented as this trip's cover. The same goes for every random-image endpoint
 *      (`source.unsplash.com` is the RANDOM one, which arrives with no photographer to credit -
 *      a SPECIFIC Unsplash image with its credit is rule 2 and is fine).
 *   * A GOOGLE IMAGE. Google photos are never stored and never drawn (LD 57, as amended by the
 *      Oct 16 2026 terms ruling), and Google coordinates are never drawn on a non-Google
 *      rendering (LD 21, GC-1). A share card therefore carries no Google photo and no raw,
 *      un-jittered coordinate: the ready-made map frame normalises its stop positions inside its
 *      own frame, and that is the only shape a point may take on a card.
 *
 * This module is the ONE place those lists live, so a surface cannot restate them and drift
 * (CLAUDE.md 18 rule 1), and `scripts/check-share-brand.cjs` pins it at CI.
 */

/** The brand OG cover, served from `client/public`. The one fallback for a missing share image. */
export const BRAND_OG_IMAGE_PATH = "/og-cover.png";

/** The real Traveloure mark. A card that needs the logo uses this file, never a re-drawn one. */
export const BRAND_LOGO_SVG_PATH = "/traveloure-logo.svg";
/** The single-colour mark, for a card whose background the full-colour mark cannot sit on. */
export const BRAND_LOGO_MONO_SVG_PATH = "/traveloure-logo-mono.svg";

/**
 * Hosts and endpoints a share card or an `og:image` may never point at.
 *
 * Each entry is matched as a substring of the URL, lower-cased, which is deliberately blunt: this
 * is a rule about where an image comes from, and a blunt match cannot be slipped past with a query
 * string. `source.unsplash.com` is listed and `images.unsplash.com` is NOT, because the first
 * returns a RANDOM photo with nobody to credit and the second is how a credited photo is served.
 */
export const FORBIDDEN_SHARE_IMAGE_SOURCES: readonly string[] = [
  // Stock and placeholder generators: a photo of nowhere.
  "picsum.photos",
  "source.unsplash.com",
  "placekitten.com",
  "placehold.it",
  "placehold.co",
  "via.placeholder.com",
  "dummyimage.com",
  "lorempixel.com",
  "loremflickr.com",
  // Google imagery: never stored, never drawn.
  "googleusercontent.com",
  "maps.googleapis.com/maps/api/place/photo",
  "maps.googleapis.com/maps/api/staticmap",
  "streetviewpixels",
];

/** True when this URL comes from a source a share card or `og:image` may never use. */
export function shareImageSourceForbidden(url: unknown): boolean {
  if (typeof url !== "string" || url.length === 0) return false;
  const lower = url.toLowerCase();
  return FORBIDDEN_SHARE_IMAGE_SOURCES.some((source) => lower.includes(source));
}

/**
 * The image a share surface should use: the one it was given, or the brand cover.
 *
 * A forbidden source is dropped and replaced by the brand cover rather than passed through, so a
 * surface that reaches for a stock photo ends up branded instead of lying. `origin` is prefixed
 * only for the fallback, since an absolute URL supplied by the caller is already addressed.
 */
export function shareImageOrBrand(url: unknown, origin = ""): string {
  if (typeof url === "string" && url.length > 0 && !shareImageSourceForbidden(url)) return url;
  return `${origin}${BRAND_OG_IMAGE_PATH}`;
}

/**
 * A licensed photo is admissible only WITH its credit (rule 2 above).
 *
 * Takes the fields the photo rails already carry. A photo whose credit cannot be rendered is not
 * a photo this platform shows, which is why this answers false rather than trimming the credit.
 */
export function licensedPhotoCredited(photo: { authorName?: unknown; authorUrl?: unknown } | null | undefined): boolean {
  const name = typeof photo?.authorName === "string" ? photo.authorName.trim() : "";
  const url = typeof photo?.authorUrl === "string" ? photo.authorUrl.trim() : "";
  return name.length > 0 && url.length > 0;
}

export const SHARE_BRAND_COPY = {
  /** The one-line statement of the rule, for a surface that has to explain a dropped image. */
  rule: "Share images use the Traveloure mark, or a licensed photo with its credit, or nothing.",
} as const;
