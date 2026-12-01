/**
 * U11 / board V25 panel 3 (after the trip) + V33 panels 1, 3, 5 and 6 - the plan page once the trip is over.
 *
 * The past Trip Card keeps the board's order: the eyebrow, the title, the dates and travelers, then "HOW WAS IT?"
 * with one row per completed booked stop (V33), then Receipts. A plan with no completed booked stops shows NO
 * "How was it?" block (V33's own rule), and a plan with no purchases shows no Receipts block - absent, not empty.
 *
 * Reviews are service reviews only at launch (V33: the expert-as-person row waits). The write is the app's existing
 * `POST /api/services/:serviceId/reviews`; this surface only opens the form and remembers the row it sent.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "wouter";
import type { SlipData } from "@/components/plancard/SlipView";
import { BOARD_CELL, BOARD_INK, BOARD_LINE, BOARD_TEXT } from "@/components/r3/tokens";
import { r3PlanZone, r3ReviewTargets, r3BookingCountLabel, r3PastEyebrow, type MyBookingLike } from "@/lib/r3-past";
import { r3Columns, r3WhenLine } from "@/lib/r3-surface";
import { ReviewSheet, type ReviewTargetView } from "@/components/r3/ReviewSheet";

/** The day line under a booked stop: the column heading's own "Tue \u00b7 8 Dec" -> "Tue 8 Dec". */
function dayLines(data: SlipData): Map<string, string> {
  const out = new Map<string, string>();
  for (const col of r3Columns(data)) {
    for (const stop of col.stops) {
      const ids = [stop?.booking?.id, stop?.bookingId].filter(Boolean).map(String);
      if (!ids.length || !col.label) continue;
      const label = col.label.replace(/\s*\u00b7\s*/g, " ").trim();
      for (const id of ids) out.set(id, label);
    }
  }
  return out;
}

export function PastPlanCard({ data, tripId }: { data: SlipData; tripId: string }) {
  const trip: any = (data as any)?.trip ?? {};
  const role = (data as any)?.tripRole as string | null | undefined;
  const owner = role === "owner";
  const queryClient = useQueryClient();
  const search = useSearch();
  const wantedReview = new URLSearchParams(search).get("review");
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const [openFor, setOpenFor] = useState<ReviewTargetView | null>(null);
  const autoOpened = useRef(false);

  // The traveler's own bookings carry the ONE review fact this surface reads (`hasReview`, server-projected).
  // Owner-only: an advisor or share-token guest never sees a review invitation on someone else's trip.
  const { data: bookingRows, isLoading } = useQuery<MyBookingLike[]>({
    queryKey: ["/api/my-bookings"],
    enabled: owner,
  });

  const dayFor = useMemo(() => dayLines(data), [data]);
  const targets = useMemo(() => {
    const rows = r3ReviewTargets(bookingRows ?? [], tripId);
    return rows.map((t) => ({ ...t, reviewed: t.reviewed || sent.has(t.bookingId) }));
  }, [bookingRows, tripId, sent]);

  // A bell or email deep link may name the booking directly: /plans/:id?surface=r3&review=<bookingId>.
  useEffect(() => {
    if (autoOpened.current || !wantedReview || isLoading) return;
    const match = targets.find((t) => t.bookingId === wantedReview && !t.reviewed);
    if (!match) return;
    autoOpened.current = true;
    setOpenFor({ ...match, dayLabel: dayFor.get(match.bookingId) ?? null });
  }, [wantedReview, isLoading, targets, dayFor]);

  const when = r3WhenLine(trip?.startDate, trip?.endDate);
  const travelers = Number(trip?.numberOfTravelers ?? trip?.travelers ?? 0) || 0;
  const headerLine = [when, travelers > 0 ? `${travelers} ${travelers === 1 ? "traveler" : "travelers"}` : ""].filter(Boolean).join(" \u00b7 ");
  const receipts = Array.isArray((data as any)?.bookings) ? ((data as any).bookings as any[]) : [];

  return (
    <div className="mx-auto max-w-[720px] px-4 py-6 pb-24" data-testid="r3-past-plan" data-plan-zone={r3PlanZone(trip) ?? ""}>
      <section className="rounded-2xl border bg-card p-4" style={{ borderColor: BOARD_LINE }} data-testid="r3-past-card">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: BOARD_TEXT }} data-testid="r3-past-eyebrow">
          {r3PastEyebrow(trip?.finalVersion)}
        </p>
        <h1 className="mt-1 text-[28px] font-bold leading-[1.1] text-foreground" data-testid="r3-past-title">
          {trip?.title ?? "Your plan"}
        </h1>
        {headerLine ? (
          <p className="mt-1 text-[13px] text-muted-foreground" data-testid="r3-past-dates">{headerLine}</p>
        ) : null}

        {owner && targets.length > 0 ? (
          <section className="mt-4 rounded-xl border p-3" style={{ borderColor: BOARD_LINE, backgroundColor: BOARD_CELL }} data-testid="r3-past-reviews">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">How was it?</h2>
            <ul className="mt-1 divide-y" style={{ borderColor: BOARD_LINE }}>
              {targets.map((t) => (
                <li key={t.bookingId} className="flex items-center justify-between gap-3 py-2" data-testid="r3-past-review-row" data-booking-id={t.bookingId} data-reviewed={t.reviewed ? "true" : "false"}>
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-medium" style={{ color: BOARD_INK }} data-testid="r3-past-review-name">{t.serviceName}</span>
                    {dayFor.get(t.bookingId) ? (
                      <span className="block text-[12px] text-muted-foreground" data-testid="r3-past-review-day">{dayFor.get(t.bookingId)}</span>
                    ) : null}
                  </span>
                  {t.reviewed ? (
                    <span className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium" style={{ backgroundColor: "rgba(0,0,0,0.05)", color: BOARD_TEXT }} data-testid="r3-past-review-sent">
                      Review sent {"\u2713"}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="shrink-0 rounded-lg px-3 py-2 text-[12px] font-medium no-underline"
                      style={{ backgroundColor: BOARD_CELL, border: `1px solid ${BOARD_LINE}`, color: BOARD_TEXT }}
                      data-testid="r3-past-write-review"
                      aria-label={`Write a review for ${t.serviceName}`}
                      onClick={() => setOpenFor({ ...t, dayLabel: dayFor.get(t.bookingId) ?? null })}
                    >
                      Write a review
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {owner && receipts.length > 0 ? (
          <section className="mt-3 flex items-center justify-between gap-3 rounded-xl border p-3" style={{ borderColor: BOARD_LINE }} data-testid="r3-past-receipts">
            <span className="min-w-0">
              <span className="block text-[14px] font-medium" style={{ color: BOARD_INK }}>Receipts</span>
              <span className="block text-[12px] text-muted-foreground" data-testid="r3-past-receipts-line">
                {`${r3BookingCountLabel(receipts.length)} \u00b7 in Bookings and receipts`}
              </span>
            </span>
            <Link
              href="/bookings"
              className="shrink-0 rounded-lg border px-3 py-2 text-[12px] font-medium"
              style={{ borderColor: BOARD_LINE, color: BOARD_TEXT }}
              data-testid="r3-past-receipts-open"
            >
              Open
            </Link>
          </section>
        ) : null}
      </section>

      {openFor ? (
        <ReviewSheet
          target={openFor}
          onClose={() => setOpenFor(null)}
          onSent={(bookingId) => {
            setSent((prev) => new Set(prev).add(bookingId));
            setOpenFor(null);
            void queryClient.invalidateQueries({ queryKey: ["/api/my-bookings"] });
          }}
        />
      ) : null}
    </div>
  );
}
