/**
 * R3 boards - the "To book" pill and its Book link, ONE component.
 *
 * A stop that needs booking says so on every board that draws it: the day columns, the phone's day
 * body, the one-evening hour list and the Corporate Events columns. The pill and the link were
 * copied into two of those files before this; a third copy is the drift the READINESS_COPY
 * vocabulary exists to prevent.
 *
 * Gates, identical everywhere:
 *   - a guest sees neither (the board's owner read is the caller's `isOwner`, and the pill never
 *     replaces a booking state the viewer cannot see);
 *   - with no dates the CTA is not drawn at all, the same rule the day board has always had;
 *   - in waitlist mode the caller passes no `onBookStop`, so the pill may stand and the link is not
 *     drawn (nothing can be booked from a waitlist plan);
 *   - a stop already booked, asked for or quoted is not "to book" - `bookingStateFor` decides, so
 *     this component never re-derives the state.
 *
 * Board text only; no new wording - the pill is P8 and the link is `bookLabel("instant")`.
 */
import { BOARD_INK } from "@/components/r3/tokens";
import { READINESS_COPY, bookingStateFor } from "@/lib/r3-readiness";
import type { QuoteForState } from "@/lib/r3-stop-state";
import { bookLabel } from "@/lib/plan-actions";

export function ToBookCta({
  stop,
  quotes,
  isOwner,
  hasDates,
  onBookStop,
  variant = "day",
  testId = "r3-stop",
}: {
  /** The plan row the board is drawing. Its quotes live on the plancard, not on the row. */
  stop: any;
  /** Absent while the owner's quotes are still loading; `bookingStateFor` then reads the row alone. */
  quotes?: readonly QuoteForState[];
  /** The plan's owner fact. A guest is never shown a booking the owner has not made. */
  isOwner: boolean;
  /** A dated plan is the only one that can book (the day board's `!noDates`). */
  hasDates: boolean;
  /** Absent for a viewer who may not edit, and in waitlist mode. */
  onBookStop?: (stop: any) => void;
  /** `phone` is the touch size under the day strip; `day` is the column and line size. */
  variant?: "day" | "phone";
  /** The board's own id stem: `${testId}-to-book` and `${testId}-book-link`. */
  testId?: string;
}) {
  if (!isOwner || !hasDates) return null;
  if (bookingStateFor(stop, quotes, { owner: isOwner }) !== "to_book") return null;
  const phone = variant === "phone";
  return (
    <p className={phone ? "mt-2 flex flex-wrap items-center gap-3" : "mt-1 flex flex-wrap items-center gap-2"}>
      <span
        className={
          phone
            ? "rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-tight"
            : "rounded-full border px-1.5 py-0.5 text-[10px] font-semibold leading-tight"
        }
        style={{ borderColor: BOARD_INK, color: BOARD_INK }}
        data-testid={`${testId}-to-book`}
      >
        {READINESS_COPY.toBookPill}
      </span>
      {onBookStop ? (
        <button
          type="button"
          className={
            phone
              ? "min-h-11 text-[13px] font-semibold underline underline-offset-2"
              : "min-h-9 text-[12px] font-semibold underline underline-offset-2"
          }
          style={{ color: BOARD_INK }}
          onClick={() => onBookStop(stop)}
          data-testid={`${testId}-book-link`}
        >
          {bookLabel("instant")}
        </button>
      ) : null}
    </p>
  );
}
