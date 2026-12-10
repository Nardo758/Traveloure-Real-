import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { formatMoneyCents } from "@/lib/optimization-preview";
import { BOARD_BORDER, BOARD_INK, BOARD_SLATE } from "@/components/r3/tokens";

/** Strings for Leon's stamp. */
export const PAYMENT_BAND_DUE = "Amount due";
export const PAYMENT_BAND_PAY = "Pay now";

type TripCart = { itemCount?: number; amountDue?: string; total?: string };

/** The band's amount in cents, or null when this plan has no cart line. */
export function paymentBandCents(data: TripCart | undefined): number | null {
  if (!data?.itemCount) return null;
  const due = data.amountDue ?? data.total;
  const cents = due != null ? Math.round(parseFloat(due) * 100) : NaN;
  return Number.isFinite(cents) ? cents : null;
}

/**
 * The payment band under the plan header. It reads the same cart the checkout reads, scoped to
 * this plan; a plan with no projected cart line draws nothing.
 */
export function PaymentBand({ tripId }: { tripId: string }) {
  const { data } = useQuery<TripCart>({
    queryKey: [`/api/cart?tripId=${tripId}`],
    queryFn: async () => {
      const res = await fetch(`/api/cart?tripId=${encodeURIComponent(tripId)}`, { credentials: "include" });
      if (!res.ok) return { itemCount: 0 };
      return (await res.json()) as TripCart;
    },
    staleTime: 15_000,
  });
  const cents = paymentBandCents(data);
  if (cents == null) return null;
  return (
    <section
      className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3 py-2"
      style={{ borderColor: BOARD_BORDER, backgroundColor: "var(--r3-board-fill)" }}
      data-testid="r3-payment-band"
    >
      <p className="text-[13px]" style={{ color: BOARD_SLATE }}>
        {PAYMENT_BAND_DUE}{" "}
        <span className="font-semibold" style={{ color: BOARD_INK }}>{formatMoneyCents(cents, "USD")}</span>
      </p>
      <Link
        href="/cart"
        className="inline-flex h-11 items-center rounded-lg px-4 text-[13px] font-semibold text-white"
        style={{ backgroundColor: "var(--r3-board-ink)" }}
        data-testid="r3-payment-band-pay"
      >
        {PAYMENT_BAND_PAY}
      </Link>
    </section>
  );
}
