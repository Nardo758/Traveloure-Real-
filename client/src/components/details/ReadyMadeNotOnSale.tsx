/**
 * What the store page shows for a ready-made that is not on sale: never published, withdrawn or paused. The server
 * answers all three the same way, so this page cannot say which. A buyer who already has the plan is told it is
 * untouched (board round 2: "Paused: hidden and not for sale; plans already bought are untouched").
 */
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { RECHECK_COPY } from "@shared/ready-made-review-level";

export function ReadyMadeNotOnSale() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center bg-[var(--earn-ground)]">
      <div className="mx-auto max-w-md px-6 py-16 text-center" data-testid="rm-not-found">
        <h1 className="mb-2 text-[24px] font-semibold text-foreground">Trip not found</h1>
        <p className="mb-2 text-[13px] text-muted-foreground">It may have been removed or isn't available yet.</p>
        <p className="mb-6 text-[13px] text-muted-foreground" data-testid="text-rm-bought-unaffected">{RECHECK_COPY.storeUnavailableLine}</p>
        <Button asChild>
          <Link href="/ready-made">Browse Ready Made Trips</Link>
        </Button>
      </div>
    </div>
  );
}
