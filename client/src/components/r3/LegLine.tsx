/**
 * The line between two stops in the day view (board-plan-legs): who gets the party there, and how long it takes.
 * It formats the shared getting-there answer and reads nothing else. No route is drawn and no map is touched.
 */
import { Bus, Car, Footprints, Lock, TrainFront } from "lucide-react";
import type { R3LegRow } from "@/lib/r3-logistics";
import { BOARD_INK } from "@/components/r3/tokens";

function LegIcon({ row }: { row: R3LegRow }) {
  const g = row.gettingThere;
  const cls = "h-3.5 w-3.5 shrink-0";
  if (g.kind === "pickup_included") return <Lock className={cls} style={{ color: BOARD_INK }} aria-hidden="true" />;
  if (g.mode === "transit") return <TrainFront className={`${cls} text-muted-foreground`} aria-hidden="true" />;
  if (g.mode === "drive") return <Car className={`${cls} text-muted-foreground`} aria-hidden="true" />;
  if (g.mode === "cycle") return <Bus className={`${cls} text-muted-foreground`} aria-hidden="true" />;
  return <Footprints className={`${cls} text-muted-foreground`} aria-hidden="true" />;
}

export function LegLine({ row }: { row: R3LegRow }) {
  const { line } = row;
  const pickup = row.gettingThere.kind === "pickup_included";
  return (
    <div
      className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-md bg-muted/60 px-2 py-1.5 text-[12px] text-muted-foreground"
      data-testid="r3-leg-line"
      data-leg-kind={row.gettingThere.kind}
      data-leg-who={row.gettingThere.who}
      data-leg-to={row.toId}
      data-leg-unverified={row.unverified ? "true" : undefined}
    >
      <LegIcon row={row} />
      <span className={pickup ? "font-semibold" : ""} style={pickup ? { color: BOARD_INK } : undefined} data-testid="r3-leg-label">{line.label}</span>
      {line.time ? (
        <span className="whitespace-nowrap" data-testid="r3-leg-time">
          {"\u00B7"} {line.time}
          {line.estimated ? <span data-testid="r3-leg-est"> {"\u00B7"} est.</span> : null}
        </span>
      ) : null}
      {line.notChecked ? (
        <span className="text-[color:var(--coral-text)]" data-testid="r3-leg-not-checked">{"\u00B7"} {line.notChecked}</span>
      ) : null}
    </div>
  );
}

/** N52, on the later stop, in the same style as the overlap note. */
export function TightNote({ row }: { row: R3LegRow | undefined }) {
  if (!row?.tight) return null;
  return (
    <p className="mt-1 text-[12px] text-[color:var(--coral-text)]" data-testid="r3-stop-tight-note">{row.tight}</p>
  );
}
