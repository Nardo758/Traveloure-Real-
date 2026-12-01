/**
 * U11 / board V33 panels 1, 2 and 5 - the after-trip review form.
 *
 * A SHEET FROM THE BOTTOM at 390 and a DIALOG over the past Trip Card at 1280, centred, 440 wide (V33 panel 5).
 * One review per booking, no edit and no delete (approved 28 Nov 2026): the sheet only ever opens on a booking the
 * traveler has not reviewed, and the row it closes to reads "Review sent \u2713".
 *
 * The write is the app's EXISTING service-review rail (`POST /api/services/:serviceId/reviews`). It already refuses a
 * booking that is not the caller's own COMPLETED booking and answers 409 when one exists, so this form states no
 * second eligibility rule; it only keeps what was typed on a failure and offers Retry.
 *
 * Every string here is board text and stays DRAFT until Leon stamps it.
 */
import { useEffect, useRef, useState } from "react";
import { Star, X } from "lucide-react";
import { BOARD_CELL, BOARD_CTA, BOARD_DANGER, BOARD_INK, BOARD_LINE, BOARD_TEXT } from "@/components/r3/tokens";
import { useMinWidth } from "@/hooks/use-min-width";

export interface ReviewTargetView {
  bookingId: string;
  serviceId: string;
  serviceName: string;
  /** The stop's own day line ("Tue 8 Dec"), when the plan carries it. */
  dayLabel?: string | null;
}

export function ReviewSheet({
  target,
  onClose,
  onSent,
}: {
  target: ReviewTargetView;
  onClose: () => void;
  onSent: (bookingId: string) => void;
}) {
  const wide = useMinWidth(1024);
  const [rating, setRating] = useState(0);
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "failed">("idle");
  const panel = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && state !== "sending") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, state]);

  useEffect(() => {
    const first = panel.current?.querySelector<HTMLElement>('[data-testid="r3-review-star"]');
    first?.focus();
  }, []);

  const send = async () => {
    if (!rating || state === "sending") return;
    setState("sending");
    try {
      const res = await fetch(`/api/services/${encodeURIComponent(target.serviceId)}/reviews`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: target.bookingId, rating, reviewText: text.trim() || undefined }),
      });
      // 409 = a review already exists for this booking (a double-tap, or a second tab). The booking IS reviewed;
      // the row says so. Never shown as a failed send.
      if (res.ok || res.status === 409) {
        onSent(target.bookingId);
        return;
      }
      setState("failed");
    } catch {
      setState("failed");
    }
  };

  const sheetStyle = wide
    ? { width: 440, backgroundColor: BOARD_CELL, borderColor: BOARD_LINE }
    : { backgroundColor: BOARD_CELL, borderColor: BOARD_LINE };

  return (
    <div className="fixed inset-0 z-50" data-testid="r3-review-overlay">
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-black/30"
        data-testid="r3-review-backdrop"
        onClick={() => state !== "sending" && onClose()}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="r3-review-title"
        className={
          wide
            ? "absolute left-1/2 top-1/2 max-h-[90vh] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border p-5 shadow-2xl"
            : "absolute inset-x-0 bottom-0 max-h-[92vh] overflow-y-auto rounded-t-2xl border-t p-4 shadow-2xl"
        }
        style={sheetStyle}
        data-testid="r3-review-sheet"
        data-form="review"
      >
        <div className="flex items-start justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">How was it?</p>
          {wide ? (
            <button
              type="button"
              aria-label="Close"
              className="rounded p-1 text-muted-foreground"
              onClick={() => state !== "sending" && onClose()}
              data-testid="r3-review-close"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
        <h2 id="r3-review-title" className="mt-1 text-[20px] font-semibold leading-tight" style={{ color: BOARD_INK }} data-testid="r3-review-title">
          {target.serviceName}
        </h2>
        {target.dayLabel ? (
          <p className="mt-0.5 text-[12px] text-muted-foreground" data-testid="r3-review-when">{target.dayLabel}</p>
        ) : null}

        <fieldset className="mt-4" disabled={state === "sending"}>
          <legend className="text-[13px] font-medium" style={{ color: BOARD_INK }}>
            Your rating
          </legend>
          <div className="mt-2 flex items-center gap-1" role="radiogroup" aria-label="Your rating" data-testid="r3-review-stars">
            {[1, 2, 3, 4, 5].map((n) => {
              const on = n <= rating;
              return (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={rating === n}
                  aria-label={`${n} ${n === 1 ? "star" : "stars"}`}
                  data-testid="r3-review-star"
                  data-value={n}
                  data-on={on ? "true" : "false"}
                  className="rounded p-0.5"
                  onClick={() => setRating(n)}
                >
                  <Star className="h-7 w-7" style={{ color: on ? BOARD_CTA : BOARD_LINE, fill: on ? BOARD_CTA : "transparent" }} />
                </button>
              );
            })}
          </div>
        </fieldset>

        <label className="mt-4 block text-[13px] font-medium" style={{ color: BOARD_INK }} htmlFor="r3-review-text">
          Your review <span className="font-normal text-muted-foreground">optional</span>
        </label>
        <textarea
          id="r3-review-text"
          className="mt-1 min-h-[96px] w-full rounded-lg border bg-transparent px-3 py-2 text-[13px] outline-none"
          style={{ borderColor: BOARD_LINE, color: BOARD_INK }}
          value={text}
          maxLength={2000}
          disabled={state === "sending"}
          onChange={(e) => setText(e.target.value)}
          data-testid="r3-review-text"
        />
        <p className="mt-2 text-[12px] text-muted-foreground" data-testid="r3-review-name-note">
          Shown with your first name once it has been checked.
        </p>

        {state === "failed" ? (
          <div
            className="mt-3 rounded-lg border px-3 py-2 text-[13px]"
            style={{ borderColor: BOARD_DANGER, color: BOARD_DANGER }}
            data-testid="r3-review-failed"
            role="alert"
          >
            <span>Your review was not sent. </span>
            <button type="button" className="font-semibold underline underline-offset-2" onClick={() => void send()} data-testid="r3-review-retry">
              Retry
            </button>
          </div>
        ) : null}

        <div className={wide ? "mt-4 flex items-center justify-end gap-2" : "mt-4 flex flex-col-reverse gap-2"}>
          <button
            type="button"
            className="h-11 rounded-lg border px-4 text-[13px] font-medium"
            style={{ borderColor: BOARD_LINE, color: BOARD_TEXT }}
            onClick={() => state !== "sending" && onClose()}
            disabled={state === "sending"}
            data-testid="r3-review-cancel"
          >
            Cancel
          </button>
          <button
            type="button"
            className="h-11 rounded-lg px-4 text-[13px] font-semibold text-white disabled:opacity-50"
            style={{ backgroundColor: BOARD_CTA }}
            onClick={() => void send()}
            disabled={!rating || state === "sending"}
            data-testid="r3-review-send"
            data-sending={state === "sending" ? "true" : "false"}
          >
            Send review
          </button>
        </div>
      </div>
    </div>
  );
}
