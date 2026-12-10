/**
 * R3 planning board - the "Before you finalize" line (board-planning-improvements, item 1).
 *
 * One row of counts under the header. A count of zero draws no chip; all zero reads "Ready to finalize.". Each chip
 * jumps to the first stop it means. Tokens only - no hex in this file.
 */
import { BOARD_COLUMN, BOARD_INK, BOARD_LINE } from "@/components/r3/tokens";
import { READINESS_COPY, type Readiness, type ReadinessCount } from "@/lib/r3-readiness";

export function ReadinessLine({
  readiness,
  onJump,
}: {
  readiness: Readiness;
  onJump: (target: ReadinessCount) => void;
}) {
  const chips: Array<{ key: string; label: string; target: ReadinessCount; warn: boolean }> = [];
  if (readiness.toBook && readiness.toBook.count > 0) {
    chips.push({ key: "to-book", label: READINESS_COPY.toBook(readiness.toBook.count), target: readiness.toBook, warn: false });
  }
  if (readiness.noTime.count > 0) {
    chips.push({ key: "no-time", label: READINESS_COPY.noTime(readiness.noTime.count), target: readiness.noTime, warn: false });
  }
  if (readiness.overlapping.count > 0) {
    chips.push({ key: "overlapping", label: READINESS_COPY.overlapping(readiness.overlapping.count), target: readiness.overlapping, warn: true });
  }
  // Nothing known to be open, and the booking count not in yet: say nothing rather than claim the plan is ready.
  if (chips.length === 0 && !readiness.ready) return null;
  return (
    <div
      className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2 text-[13px]"
      style={{ borderColor: BOARD_LINE }}
      data-testid="r3-readiness"
      data-ready={readiness.ready ? "true" : "false"}
    >
      {chips.length === 0 ? (
        <span className="font-medium" style={{ color: BOARD_INK }} data-testid="r3-readiness-ready">{READINESS_COPY.ready}</span>
      ) : (
        <>
          <span className="mr-1 font-semibold" style={{ color: BOARD_INK }}>{READINESS_COPY.label}</span>
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              className={`min-h-11 rounded-full border px-3 text-[12px] font-semibold sm:min-h-8 ${chip.warn ? "text-[color:var(--coral-text)]" : ""}`}
              style={{ borderColor: BOARD_LINE, backgroundColor: BOARD_COLUMN, ...(chip.warn ? {} : { color: BOARD_INK }) }}
              onClick={() => onJump(chip.target)}
              data-testid={`r3-readiness-${chip.key}`}
              data-count={chip.target.count}
            >
              {chip.label}
            </button>
          ))}
        </>
      )}
    </div>
  );
}
