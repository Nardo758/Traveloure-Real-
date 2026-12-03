/**
 * The R3 occasion board's estimate strip — the shell's one-line read of the plan's listed prices.
 * The line itself is `r3EstimateLine` (`client/src/lib/r3-occasion-chrome.ts`); no number or word is
 * composed here. A plan that states no price draws no strip (`null`), never "0 of 0".
 *
 * Ledger `2026-12-02-r3-occasion-layouts-shell`. The budget-by-event PANEL is PR B and is not drawn.
 */
import { BOARD_LINE } from "@/components/r3/tokens";

export function EstimateStrip({
  line,
  amount,
}: {
  line: string | null;
  /** The summed listed prices, already formatted in the plan's currency; null when nothing is priced. */
  amount?: string | null;
}) {
  if (!line) return null;
  return (
    <div
      className="mt-3 flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-[12.5px]"
      style={{ borderColor: BOARD_LINE }}
      data-testid="r3-estimate-strip"
    >
      <span className="min-w-0 text-muted-foreground">{line}</span>
      {amount ? (
        <span
          className="ml-auto shrink-0 text-right font-semibold tabular-nums text-foreground"
          data-testid="r3-estimate-amount"
        >
          {amount}
        </span>
      ) : null}
    </div>
  );
}
