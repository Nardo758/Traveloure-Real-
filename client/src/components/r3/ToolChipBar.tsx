/**
 * The R3 occasion board's tool-chip bar (V16–V18). Unlike the legacy `ToolsTray`, a COMING-SOON key
 * is still drawn here (Budget, Checklist, Split activities, Who pays what) and simply opens nothing —
 * the brief's deliberate rule, so this bar reads `layout.tools` rather than the manifest's rows.
 *
 * Ledger `2026-12-02-r3-occasion-layouts-shell`. The chip labels come from `r3ToolChips`
 * (`client/src/lib/r3-occasion-chrome.ts`), never from a literal here.
 */
import type { ToolKey } from "@shared/group-manifest";
import { BOARD_INK, BOARD_LINE } from "@/components/r3/tokens";
import type { R3ToolChip } from "@/lib/r3-occasion-chrome";

export function ToolChipBar({
  chips,
  onOpen,
}: {
  chips: readonly R3ToolChip[];
  onOpen?: (key: ToolKey) => void;
}) {
  if (chips.length === 0) return null;
  return (
    <div className="-mx-1 mt-4 flex gap-2 overflow-x-auto px-1 pb-0.5" data-testid="r3-tool-bar">
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          onClick={() => {
            if (chip.live) onOpen?.(chip.key);
          }}
          aria-disabled={chip.live ? undefined : true}
          className="inline-flex h-[38px] flex-shrink-0 items-center whitespace-nowrap rounded-full border bg-card px-3.5 text-[13px] font-semibold"
          style={{ borderColor: BOARD_LINE, color: BOARD_INK, opacity: chip.live ? 1 : 0.72 }}
          data-testid={`r3-tool-chip-${chip.key}`}
          data-tool-state={chip.state.kind}
          data-tool-live={chip.live ? "true" : "false"}
          data-tool-opens={chip.opensPanel ? "panel" : chip.live ? "sheet" : undefined}
        >
          {chip.label}
        </button>
      ))}
    </div>
  );
}
