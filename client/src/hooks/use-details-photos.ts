/**
 * V31 - the gallery for one place/item. The server already orders it (position 0 = cover), caps it at 8 and drops an
 * uncredited third-party row, so the hook adds no rule of its own. Q2 (2026-12-05): the place-photos API calls the
 * photographer `attribution`; map it to `author` so the Details credit line can render.
 */
import { useQuery } from "@tanstack/react-query";
import { placePhotoToDetails, type PlacePhotoRow } from "@/lib/details";

export function useDetailsPhotos(key: string | null | undefined, enabled = true) {
  const { data, isLoading } = useQuery<{ photos: PlacePhotoRow[] }>({
    queryKey: ["/api/place-photos", key],
    enabled: enabled && !!key,
  });
  const photos = (data?.photos ?? []).map(placePhotoToDetails);
  return { photos, loading: enabled && !!key && isLoading };
}
