/**
 * A LISTING'S COVER PHOTO: WHAT IS STORED, AND WHAT IS ONLY EVER SHOWN (P0-1).
 *
 * `provider_services.service_image` holds ONE of two things:
 *   - a managed reference, `covers:<object key>`, written by the owner-gated cover-photo upload
 *     (`POST /api/provider/services/:id/cover-photo`). The bucket is private, so the key is NEVER
 *     disclosed to a client; the bytes are streamed by `GET /api/services/:id/cover-image`.
 *   - a plain external URL an owner pasted (the legacy Unsplash-era rail), which the same proxy
 *     route redirects to.
 *
 * Every read a client gets is NORMALIZED (`DatabaseStorage.normalizeServiceImage`): a managed
 * reference is replaced by the proxy PATH, because the key cannot be shown. That path is therefore
 * a SERVER-DERIVED PROJECTION, not a value any client may store.
 *
 * THE BUG THIS MODULE EXISTS FOR. The provider edit form hydrates from the owner read, so it holds
 * the proxy path, and its save sent that path back as `serviceImage`. The stored `covers:` key was
 * overwritten by a path that is neither a managed reference nor an `http` URL, so the proxy route
 * then answered 404 "No cover image on file" and the uploaded bytes were orphaned in storage with
 * nothing left pointing at them. An upload followed by any save destroyed the photo. The same
 * happened to a cover uploaded in-session, since the upload response IS that path.
 *
 * THE POSTURE IS THE ONE `ServiceForm` ALREADY TAKES FOR THE DELIVERABLE FILE (FP-1 / B7
 * NEVER-CLOBBER): a client that hands back the opaque value it was shown is saying "unchanged", so
 * the key is OMITTED from the write and the stored value survives. Typing a real URL still
 * replaces it, because a real URL is not this shape.
 *
 * It is enforced in the WRITER as well as the form (`storage.updateProviderService`), so a rail
 * that never read this file cannot destroy a cover either.
 */

/** The stored prefix of a managed cover. The bytes live behind the proxy route, never a public URL. */
export const MANAGED_COVER_PREFIX = "covers:";

/** The ONE spelling of the proxy path. Every reader and every normalizer asks for it here. */
export function coverProxyPath(serviceId: string): string {
  return `/api/services/${serviceId}/cover-image`;
}

/** True for a stored managed reference (`covers:<key>`). False for an external URL and for null. */
export function isManagedCoverRef(value: unknown): boolean {
  return typeof value === "string" && value.trim().startsWith(MANAGED_COVER_PREFIX);
}

/**
 * The listing id inside a cover proxy path, or null when `value` is not that shape.
 *
 * Deliberately exact: a leading path, the literal segments, and an id segment that is not empty
 * and carries no slash. A query string or a fragment is tolerated, because a client that round
 * trips a URL may add a cache buster, and that is still the same derived value.
 */
export function coverProxyServiceId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = /^\/api\/services\/([^/?#]+)\/cover-image(?:[?#].*)?$/.exec(trimmed);
  return match ? match[1] : null;
}

/**
 * True when `value` is a cover proxy path, for ANY listing.
 *
 * Any listing, not just this one: the path is never a storable cover value, so one listing's path
 * stored on another would be just as broken (the proxy would answer 404 for it too). Storing it is
 * refused in both cases; the caller says in its log WHICH case it saw, because a form round trip
 * and a cross-listing paste are different mistakes (CLAUDE.md 13).
 */
export function coverValueIsServerDerived(value: unknown): boolean {
  return coverProxyServiceId(value) !== null;
}

export const LISTING_COVER_COPY = {
  /** Shown under the cover URL field when it holds the uploaded photo's derived path. */
  managedCoverHint: "This is the photo you uploaded. Saving keeps it. To change it, upload a new photo or paste a different image URL.",
} as const;
