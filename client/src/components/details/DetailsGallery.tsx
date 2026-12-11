/**
 * THE Details gallery (board 5, the Dec 10 modals board, and Claude's details-check fixes 12/17/18/19):
 *
 *   1280  three slots ALWAYS holding three DIFFERENT photos: the large one and the two others, in order. A fourth photo
 *         or more puts "+n" on the last slot. The right column is exactly as tall as the large photo. The arrows and
 *         the "1 of n" counter sit on the large photo whenever there are two photos or more.
 *   390   the large photo, then a row of two thumbnails directly under it, "+n" on the last one when there are more.
 *         Swipe, the 44px white arrows and the "1 of n" counter stay ON the large photo. Tapping a thumbnail puts it
 *         in the large slot.
 *   one   unchanged: one wide photo, no thumbnails, no arrows, no counter.
 *
 * Every photo keeps its OWN credit line under the block. Approved photos only (`usablePhotos` is the gate), and the set
 * is de-duplicated by URL, so a repeated row can never show the same photo twice or repeat the large one in a slot.
 */
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PhotoCreditLine } from "./PhotoCredit";
import { photoCounter, photoCreditLine, usablePhotos, type DetailsPhoto } from "@/lib/details";

/** The index a horizontal swipe lands on. Pure, so the 390 gesture is testable without a browser. */
export function swipeIndex(input: { startX: number; endX: number; index: number; count: number }): number {
  const { startX, endX, index, count } = input;
  if (count <= 1) return 0;
  const dx = endX - startX;
  if (Math.abs(dx) < 40) return Math.min(index, count - 1); // a tap, not a swipe
  return dx < 0 ? (index + 1) % count : (index - 1 + count) % count;
}

export function DetailsGallery({
  photos,
  index,
  onIndex,
  title,
  failed,
  onFail,
  wide,
  padded = true,
  creditSpace = true,
  tiles = false,
}: {
  photos: readonly DetailsPhoto[] | null | undefined;
  index: number;
  onIndex: (next: number) => void;
  title: string;
  /** The hero failed to load: the block hides itself rather than showing a broken frame. */
  failed: boolean;
  onFail: () => void;
  /** 1280 draws the three slots; 390 draws the large photo and the thumbnail row. */
  wide: boolean;
  /** The page layout sits inside its own padding already. */
  padded?: boolean;
  /** False for a person's OWN photos (board 5 G): they carry no credit line, so no line's worth of space is kept. */
  creditSpace?: boolean;
  /** Board 5 G: each 1280 tile is rounded on its own with a 6px gap and no shared outline, 280px tall. */
  tiles?: boolean;
}) {
  const gallery = usablePhotos(photos).filter(
    (photo, i, all) => all.findIndex((other) => other.url === photo.url) === i,
  );
  if (gallery.length === 0 || failed) return null;
  const safeIndex = Math.min(index, gallery.length - 1);
  const current = gallery[safeIndex];
  const more = gallery.length > 3 ? gallery.length - 3 : 0;

  const thumb = (photo: DetailsPhoto, at: number, extra: number, cls: string, onSelectAt = at) => {
    const selected = at === safeIndex;
    return (
      <button
        key={photo.url + at}
        type="button"
        onClick={() => onIndex(onSelectAt)}
        aria-label={`Photo ${at + 1} of ${gallery.length}`}
        aria-current={selected ? "true" : undefined}
        data-testid={`details-photo-thumb-${at}`}
        data-selected={selected ? "true" : "false"}
        className={`relative block overflow-hidden text-left ${cls}`}
      >
        <img src={photo.url} alt="" data-testid="details-photo-thumb" className="h-full w-full object-cover" />
        {selected ? (
          <span
            className="pointer-events-none absolute inset-0 rounded-[inherit] ring-2 ring-inset ring-[color:var(--earn-navy,#1E3A5F)]"
            data-testid="details-photo-thumb-selected"
          />
        ) : null}
        {extra > 0 ? (
          <span
            className="absolute inset-0 flex items-center justify-center bg-black/45 text-[13px] font-semibold text-white"
            data-testid="details-gallery-more"
          >
            +{extra}
          </span>
        ) : null}
      </button>
    );
  };

  const arrows = gallery.length > 1;
  const tileRound = tiles ? " rounded-[10px]" : "";

  return (
    <div data-testid="details-photo-block">
      {wide ? (
        <div className={padded ? "px-6 pt-5" : ""} data-testid="details-gallery-desktop">
          {gallery.length === 1 ? (
            <img
              src={current.url}
              alt={title}
              className="h-[320px] w-full rounded-[10px] object-cover"
              data-testid="details-photo"
              onError={onFail}
            />
          ) : (
            // Exactly the large photo's height: the two slots split it, gap included, so the right column never runs long.
            <div className="relative">
            <div
              className={
                tiles
                  ? "grid h-[280px] grid-cols-3 grid-rows-2 gap-1.5"
                  : "grid h-[300px] grid-cols-3 grid-rows-2 gap-1 overflow-hidden rounded-[10px]"
              }
              data-testid="details-gallery-grid"
            >
              <div
                className={`relative col-span-2 row-span-2 ${tiles ? "overflow-hidden rounded-[10px]" : ""}`}
                data-testid="details-photo-hero"
              >
                <img
                  src={current.url}
                  alt={title}
                  className="h-full w-full object-cover"
                  data-testid="details-photo"
                  onError={onFail}
                />
                {arrows ? (
                  // Two photos or more: the SAME chrome as 390, anchored to the LARGE photo's own box (never the seam
                  // between it and the right column), in every view.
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
                      className="absolute bottom-3 right-3 rounded-full bg-[rgba(20,30,45,.7)] px-2.5 py-[3px] text-[12px] font-semibold text-white"
                      data-testid="details-photo-count"
                    >
                      {photoCounter(safeIndex, gallery.length)}
                    </span>
                  </>
                ) : null}
              </div>
              {gallery.length === 2
                ? thumb(gallery[1], 1, 0, `col-span-1 row-span-2 h-full${tileRound}`)
                : (
                  <>
                    {thumb(gallery[1], 1, 0, `col-span-1 row-span-1 h-full${tileRound}`)}
                    {thumb(gallery[2], 2, more, `col-span-1 row-span-1 h-full${tileRound}`, more > 0 ? 3 : 2)}
                  </>
                )}
              </div>
          </div>
          )}
          {/* A gallery with no credit keeps the same gap the credit line would take (fix 5). */}
          <PhotoCreditLine photo={current} className="pt-1.5 text-[12px] leading-[18px] text-[var(--earn-muted,#6A7480)]" />
          {photoCreditLine(current) || !creditSpace ? null : <div className="h-6" data-testid="details-photo-credit-gap" />}
        </div>
      ) : (
        <div className={padded ? "px-6 pt-5" : ""}>
          {/* The large photo carries the swipe, the arrows and the counter; the thumbnails sit UNDER it. */}
          <div
            className="relative"
            data-testid="details-photo-swipe"
            onTouchStart={(e) => {
              (e.currentTarget as HTMLElement).dataset.swipeStart = String(e.touches[0]?.clientX ?? 0);
            }}
            onTouchEnd={(e) => {
              const startX = Number((e.currentTarget as HTMLElement).dataset.swipeStart ?? 0);
              const endX = e.changedTouches[0]?.clientX ?? startX;
              onIndex(swipeIndex({ startX, endX, index: safeIndex, count: gallery.length }));
            }}
          >
            <img
              src={current.url}
              alt={title}
              className="h-[280px] w-full rounded-[10px] object-cover"
              data-testid="details-photo-mobile"
              onError={onFail}
            />
            {arrows ? (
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
                  className="absolute bottom-3 right-3 rounded-full bg-[rgba(20,30,45,.7)] px-2.5 py-[3px] text-[12px] font-semibold text-white"
                  data-testid="details-photo-count"
                >
                  {photoCounter(safeIndex, gallery.length)}
                </span>
              </>
            ) : null}
          </div>
          {arrows ? (
            <div className="mt-2 flex gap-2" data-testid="details-photo-thumbs">
              {thumb(gallery[1], 1, 0, "h-16 w-16 rounded-[6px]")}
              {gallery.length > 2 ? thumb(gallery[2], 2, more, "h-16 w-16 rounded-[6px]", more > 0 ? 3 : 2) : null}
            </div>
          ) : null}
          <PhotoCreditLine photo={current} className="pt-1.5 text-[12px] leading-[18px] text-[var(--earn-muted,#6A7480)]" />
        </div>
      )}
    </div>
  );
}
