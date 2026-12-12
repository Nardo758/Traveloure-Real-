/**
 * THE OWNER'S LISTING READ, AND HOW A CHILD-ROW WRITE REFRESHES IT (P0-9).
 *
 * `GET /api/provider/services/:id` is cached under TWO different query keys, because the default
 * query function builds its URL by joining the key with "/":
 *
 *   ["/api/provider/services", id]        the wizard's shape (ServiceForm, and the surcharge-tier
 *                                         and attestation reads beside it)
 *   [`/api/provider/services/${id}`]      the one-string shape (listing home, Catalog's map view)
 *
 * Both fetch the same URL and are two separate cache entries. An invalidation written in one shape
 * does not touch the other, which is the bug this module exists for: the route-stop and pickup-stop
 * autosaves invalidated the one-string key while the wizard that mounts them reads the array key,
 * so a saved stop never reached the stop list, the saved-stop count or the publish checklist.
 * Unifying the two shapes across every reader is separate work; this states the fact and handles it.
 *
 * WHY A PATCH AND NOT AN INVALIDATION. `ServiceForm` hydrates its whole form state off that query,
 * so invalidating it mid-edit discards whatever the provider has typed and not yet saved - which is
 * exactly why `service-photos-drawer` says in its own header that it deliberately does not
 * invalidate it. A child-row write knows precisely which field it changed and gets that field back
 * from the server, so it writes THAT into the cache and leaves every other field alone.
 */
import { queryClient } from "@/lib/queryClient";

/** The wizard's key shape. */
export function providerServiceQueryKey(id: string): [string, string] {
  return ["/api/provider/services", id];
}

/** The one-string key shape used by listing home and Catalog's map view. */
export function providerServicePathQueryKey(id: string): [string] {
  return [`/api/provider/services/${id}`];
}

/**
 * Merge server-returned fields into every cached copy of this listing read.
 *
 * Only an entry that ALREADY exists is touched: a partial patch must never become the whole cached
 * listing, which is what seeding a missing entry would do. Returns how many entries were updated,
 * so a caller can tell "nothing was cached" (0, and the next mount reads fresh) from "updated".
 */
export function patchCachedProviderService(id: string, patch: Record<string, unknown>): number {
  let touched = 0;
  for (const key of [providerServiceQueryKey(id), providerServicePathQueryKey(id)]) {
    queryClient.setQueryData<Record<string, unknown> | undefined>(key, (current) => {
      if (!current) return current;
      touched += 1;
      return { ...current, ...patch };
    });
  }
  return touched;
}
