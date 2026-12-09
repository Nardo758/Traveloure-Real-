/**
 * The existing sheet behind an R3 occasion board's LIVE tool chip. It mounts the SAME component the
 * legacy tray mounts (`toolContent`, `client/src/components/plan/ToolsTray.tsx`) — this file builds
 * no tool and adds no second registry.
 *
 * A coming-soon key never reaches this component: the bar does not open it (the chip is still drawn).
 * Ledger `2026-12-02-r3-occasion-layouts-shell`.
 */
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toolContent, type ToolsTrayProps } from "@/components/plan/ToolsTray";
import { SlipAnchorsTool } from "@/components/plancard/SlipLogisticsSection";
import { ReservationSheet, type ReservationSheetTrip } from "@/components/r3/ReservationSheet";
import { toolSheetTitle, type ToolKey } from "@shared/group-manifest";
import type { PlanEvent } from "@/lib/slip-events";

export function OccasionToolSheet({
  tool,
  onClose,
  tripId,
  group,
  occasionSlug,
  planEvents,
  trip,
  isHidden,
  isOwner = false,
  builtAroundName = null,
  initialAnchorId = null,
  width = 512,
}: {
  tool: ToolKey | null;
  onClose: () => void;
  tripId: string;
  group: string | null;
  occasionSlug: string | null;
  planEvents?: readonly PlanEvent[];
  trip: ReservationSheetTrip;
  isHidden: boolean;
  isOwner?: boolean;
  builtAroundName?: string | null;
  initialAnchorId?: string | null;
  width?: 480 | 512;
}) {
  // `whereToStay` is the one sheet body the tray's own caller resolves on the slip. On this board the
  // plan's stay is the venue anchor, so the existing anchor tool is the honest stand-in — no second
  // "where to stay" surface is built here.
  const props: ToolsTrayProps = {
    tripId,
    group,
    occasionSlug,
    planEvents,
    isHidden,
    whereToStay: <SlipAnchorsTool tripId={tripId} planEvents={planEvents} />,
    trip: trip as any,
  };
  const content = tool
    ? tool === "the_reservation"
      ? <ReservationSheet tripId={tripId} trip={trip} isOwner={isOwner} builtAroundName={builtAroundName} initialAnchorId={initialAnchorId} />
      : toolContent(tool, props)
    : null;
  return (
    <Sheet open={tool !== null} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <SheetContent
        side="right"
        className={`w-full overflow-y-auto ${width === 480 ? "sm:max-w-[480px] p-4 sm:p-6" : "sm:max-w-lg"}`}
        data-testid={tool ? `tool-sheet-${tool}` : undefined}
      >
        {tool ? (
          <>
            <SheetHeader
              className={width === 480 ? "sticky top-0 z-10 bg-[color:var(--r3-cell)] pb-3" : undefined}
            >
              <SheetTitle>{toolSheetTitle(tool)}</SheetTitle>
              <SheetDescription className="sr-only">{toolSheetTitle(tool)}</SheetDescription>
            </SheetHeader>
            <div className="mt-4">{content}</div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
