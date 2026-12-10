/**
 * THE Details gallery (board 5 and the Dec 10 modals board): one photo, two thumbnails and "+n" at 1280; one photo with
 * 44px white arrows and a "1 of 3" counter bottom right at 390. Every photo carries its OWN credit line under it.
 *
 * Extracted verbatim from the modal body so the PAGE layout (ready-made, expert) draws the same gallery instead of a
 * look-alike: one implementation, every Details surface. It draws nothing when no photo is usable (no empty frame).
 *
 * Approved photos only: `usablePhotos` is the single gate the callers run, and a pending `photo_proposals` row is never
 * read anywhere (the live tables hold approved rows only). No Google photo can reach this component (the place-photo
 * service hard-blocks it).
 */
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PhotoCreditLine } from "./PhotoCredit";
import { photoCounter, usablePhotos, type DetailsPhoto } from "@/lib/details";

export function DetailsGallery({
  photos,
  index,
  onIndex,
  title,
  failed,
  onFail,
  wide,
  padded = true,
}: {
  photos: readonly DetailsPhoto[] | null | undefined;
  index: number;
  onIndex: (next: number) => void;
  title: string;
  /** The hero failed to load: the block hides itself rather than showing a broken frame. */
  failed: boolean;
  onFail: () => void;
  /** 1280 draws the grid; 390 draws one photo with arrows. */
  wide: boolean;
  /** The page layout sits inside its own padding already. */
  padded?: boolean;
}) {
  const gallery = usablePhotos(photos);
  if (gallery.length === 0 || failed) return null;
  const safeIndex = Math.min(index, gallery.length - 1);
  const current = gallery[safeIndex];
  const hero = current;
  const thumbs = gallery.slice(1, 3);
  const extra = gallery.length > 3 ? gallery.length - 3 : 0;

  return (
    <div data-testid="details-photo-block">
      {wide ? (
        <div className={padded ? "px-6 pt-5" : ""} data-testid="details-gallery-desktop">
          {gallery.length === 1 ? (
            <img
              src={hero.url}
              alt={title}
              className="h-[320px] w-full rounded-[10px] object-cover"
              data-testid="details-photo"
              onError={onFail}
            />
          ) : (
            <div className={`grid grid-cols-3 gap-1 overflow-hidden rounded-[10px] ${thumbs.length === 1 ? "grid-rows-1" : "grid-rows-2"}`}>
              <div className={`relative col-span-2 ${thumbs.length === 1 ? "row-span-1" : "row-span-2"}`} data-testid="details-photo-hero">
                <img src={hero.url} alt={title} className="h-[300px] w-full object-cover" data-testid="details-photo" onError={onFail} />
              </div>
              {thumbs.map((photo, i) => {
                // Every thumbnail and the "+n" tile is a BUTTON: a pointer swaps the hero (and therefore its credit
                // line), and so does Enter on a focused one. The selected tile wears the navy ring.
                const at = i + 1;
                const selected = at === safeIndex;
                return (
                  <button
                    key={photo.url + i}
                    type="button"
                    onClick={() => onIndex(at)}
                    aria-label={`Photo ${at + 1} of ${gallery.length}`}
                    aria-current={selected ? "true" : undefined}
                    data-testid={`details-photo-thumb-${at}`}
                    data-selected={selected ? "true" : "false"}
                    className={`relative block overflow-hidden text-left ${thumbs.length === 1 ? "row-span-1 h-[300px]" : "h-[150px]"}`}
                  >
                    <img src={photo.url} alt="" data-testid="details-photo-thumb" className="h-full w-full object-cover" />
                    {selected ? (
                      <span
                        className="pointer-events-none absolute inset-0 rounded-[2px] ring-2 ring-inset ring-[color:var(--earn-navy,#1E3A5F)]"
                        data-testid="details-photo-thumb-selected"
                      />
                    ) : null}
                    {i === 1 && extra > 0 ? (
                      <button
                        type="button"
                        onClick={() => onIndex(3)}
                        aria-label={`Photo 4 of ${gallery.length}`}
                        data-testid="details-gallery-more"
                        className="absolute inset-0 flex items-center justify-center bg-black/45 text-[13px] font-semibold text-white"
                      >
                        +{extra}
                      </button>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
          <PhotoCreditLine photo={current} className="pb-1 pt-2 text-[12px] text-[var(--earn-muted,#6A7480)]" />
        </div>
      ) : (
        <div className="px-6 pt-5">
          {/* The arrows and the counter sit ON the photo, not on the block: the credit line below gets its own row
              (owner ruling, Dec 10 2026), so "1 of 3" never crowds the photo's credit. */}
          <div className="relative">
            <img
              src={hero.url}
              alt={title}
              className="h-[280px] w-full rounded-[10px] object-cover"
              data-testid="details-photo-mobile"
              onError={onFail}
            />
            {gallery.length > 1 ? (
              <>
                <button
                  type="button"
                  aria-label="Previous photo"
                  data-testid="details-photo-prev"
                  onClick={() => onIndex((safeIndex - 1 + gallery.length) % gallery.length)}
                  className="absolute left-2 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-[color:var(--earn-navy,#1E3A5F)] shadow-sm"
                >
                  <ChevronLeft className="h-6 w-6" />
                </button>
                <button
                  type="button"
                  aria-label="Next photo"
                  data-testid="details-photo-next"
                  onClick={() => onIndex((safeIndex + 1) % gallery.length)}
                  className="absolute right-2 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-[color:var(--earn-navy,#1E3A5F)] shadow-sm"
                >
                  <ChevronRight className="h-6 w-6" />
                </button>
                <span
                  className="absolute bottom-2.5 right-2.5 rounded-full bg-[rgba(20,30,45,.7)] px-2.5 py-[3px] text-[12px] font-semibold text-white"
                  data-testid="details-photo-count"
                >
                  {photoCounter(safeIndex, gallery.length)}
                </span>
              </>
            ) : null}
          </div>
          <PhotoCreditLine photo={current} className="pb-1 pt-2 text-[12px] text-[var(--earn-muted,#6A7480)]" />
        </div>
      )}
    </div>
  );
}
