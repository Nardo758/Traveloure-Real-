/**
 * The two fact sheets the board did not have: Where and Who's coming.
 *
 * Both edit an EXISTING column through an EXISTING rail, so neither needs a migration:
 *   - Where writes `trips.destination` through the ONE trip PATCH, whose `storage.updateTrip` re-derives the market
 *     slug and the timezone (ruling 30). Offered only while the plan has no stops (ruling 2).
 *   - Who is the board's own small sheet: adults and children with steppers, written through the party's ONE writer
 *     (`PATCH /api/trips/:tripId/occasion`). No pet fields and no child age here. No new party fields.
 *
 * Strings: F4 Who's coming?, F5 Adults, F6 Children. Reused: Save, Cancel.
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { BOARD_CELL, BOARD_INK, BOARD_LINE } from "@/components/r3/tokens";
import { useMinWidth } from "@/hooks/use-min-width";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { writePlanAnswersToContext } from "@/lib/trip-context";

/**
 * THE ONE SHEET SHELL (board-planning-facts section B). A centred popup at 1280 over a backdrop that covers the whole
 * viewport; full screen at 390, top to bottom, with a 24px gutter. One title, the close icon top right, and the
 * sheet's actions (`footer`) at the bottom. Drawn through a portal on `document.body`, so no ancestor's transform or
 * overflow can clip the backdrop.
 */
export function SheetFrame({
  title,
  onClose,
  testId,
  prefix,
  width = 420,
  footer,
  children,
}: {
  title: string;
  onClose: () => void;
  /** The dialog's own test id. */
  testId: string;
  /** The stem of the overlay, backdrop, title and close ids. Defaults to `testId`. */
  prefix?: string;
  /** The popup's width at 1280. */
  width?: number;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const wide = useMinWidth(1024);
  const stem = prefix ?? testId;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-50" data-testid={`${stem}-overlay`}>
      <button type="button" aria-label="Close" className="absolute inset-0 h-full w-full bg-black/30" data-testid={`${stem}-backdrop`} onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={
          wide
            ? "absolute left-1/2 top-1/2 flex max-h-[90vh] max-w-[calc(100vw-48px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-2xl border p-6 shadow-2xl"
            : "absolute inset-0 flex flex-col overflow-y-auto p-6"
        }
        style={{ backgroundColor: BOARD_CELL, borderColor: BOARD_LINE, ...(wide ? { width } : {}) }}
        data-testid={testId}
        data-sheet-shell={wide ? "popup" : "full"}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-[18px] font-semibold" style={{ color: BOARD_INK }} data-testid={`${stem}-title`}>
            {title}
          </h2>
          <button
            type="button"
            aria-label="Close"
            className="-mr-2 -mt-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
            style={{ color: BOARD_INK }}
            onClick={onClose}
            data-testid={`${stem}-close`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className={wide ? "min-w-0" : "min-w-0 flex-1"}>{children}</div>
        {footer ? <div className="mt-6 flex items-center justify-end gap-2">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

/** Cancel plus the black Save, the same pair at the bottom of every fact sheet. */
export function SheetActions({
  onCancel,
  onSave,
  disabled,
  prefix,
}: {
  onCancel: () => void;
  onSave: () => void;
  disabled?: boolean;
  prefix: string;
}) {
  return (
    <>
      <button type="button" className="h-11 px-3 text-[14px] font-medium" style={{ color: BOARD_INK }} onClick={onCancel} data-testid={`${prefix}-cancel`}>
        Cancel
      </button>
      <button
        type="button"
        className="h-11 rounded-lg px-5 text-[14px] font-semibold text-white disabled:opacity-50"
        style={{ backgroundColor: BOARD_INK }}
        onClick={onSave}
        disabled={disabled}
        data-testid={`${prefix}-save`}
      >
        Save
      </button>
    </>
  );
}

export function WhereSheet({
  tripId,
  destination,
  onClose,
  onSaved,
}: {
  tripId: string;
  destination: string;
  onClose: () => void;
  onSaved?: (destination: string) => void;
}) {
  const [value, setValue] = useState(destination);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const next = value.trim();
    if (!next || saving) return;
    setSaving(true);
    setError(null);
    try {
      await apiRequest("PATCH", `/api/trips/${tripId}`, { destination: next });
      queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
      onSaved?.(next);
      onClose();
    } catch (e: any) {
      setError(e?.message || "Couldn't save where you are going.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <SheetFrame
      title="Where are you going?"
      onClose={onClose}
      testId="r3-where-sheet"
      footer={<SheetActions prefix="r3-where-sheet" onCancel={onClose} onSave={save} disabled={saving || !value.trim()} />}
    >
      <input
        className="mt-4 h-11 w-full rounded-lg border px-3 text-[14px]"
        style={{ borderColor: BOARD_LINE, color: BOARD_INK }}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        data-testid="r3-where-sheet-input"
      />
      {error ? (
        <p className="mt-2 text-[12px] text-[color:var(--coral-text)]" data-testid="r3-where-sheet-error">
          {error}
        </p>
      ) : null}
    </SheetFrame>
  );
}

/** One counted row of the party sheet: the label, then minus, the count and plus. */
function StepperRow({
  label,
  value,
  min,
  max,
  onChange,
  testId,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
  testId: string;
}) {
  const labelId = `${testId}-label`;
  const step = "flex h-11 w-11 items-center justify-center rounded-full text-[18px] leading-none disabled:opacity-30";
  return (
    <div className="flex items-center justify-between gap-3 py-2" role="group" aria-labelledby={labelId} data-testid={testId}>
      <span id={labelId} className="text-[15px]" style={{ color: BOARD_INK }}>
        {label}
      </span>
      <div className="flex items-center gap-1">
        <button type="button" className={step} style={{ color: BOARD_INK }} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} data-testid={`${testId}-minus`}>
          {"\u2212"}
        </button>
        <span className="w-8 text-center text-[15px] font-semibold tabular-nums" style={{ color: BOARD_INK }} aria-live="polite" data-testid={`${testId}-value`}>
          {value}
        </span>
        <button type="button" className={step} style={{ color: BOARD_INK }} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} data-testid={`${testId}-plus`}>
          +
        </button>
      </div>
    </div>
  );
}

/** The party sheet opens at two adults when the plan states none, so Save is ready (R3-4). Shown, not stored. */
const PARTY_DEFAULT_ADULTS = 2;
const PARTY_MAX = 30;

/**
 * What the party sheet sends: adults always (the sheet showed a count and the traveler saved it), children only when
 * the plan already held a count or the traveler moved the stepper. An untouched children row on a plan that never
 * stated one stays unstated rather than becoming "0 children".
 */
export function partySheetBody(input: { adults: number; kids: number; kidsStated: boolean }): { adults: number; kids?: number } {
  return { adults: input.adults, ...(input.kidsStated ? { kids: input.kids } : {}) };
}

/**
 * Who's coming (board-planning-facts section B, "Party"): adults and children with steppers and nothing else. Pets
 * stay on the occasion form and there is no child-age field (neither is approved for this sheet). It writes the
 * same two columns through the same rail the slip's party panel uses, `PATCH /api/trips/:tripId/occasion`.
 */
export function WhoSheet({
  tripId,
  current,
  onClose,
  onSaved,
}: {
  tripId: string;
  current: { adults?: number | null; kids?: number | null };
  onClose: () => void;
  onSaved?: () => void;
}) {
  const [adults, setAdults] = useState(Number(current.adults ?? 0) >= 1 ? Number(current.adults) : PARTY_DEFAULT_ADULTS);
  const [kids, setKids] = useState(Number(current.kids ?? 0) > 0 ? Number(current.kids) : 0);
  const [kidsTouched, setKidsTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const body = partySheetBody({ adults, kids, kidsStated: kidsTouched || current.kids != null });
      await apiRequest("PATCH", `/api/trips/${tripId}/occasion`, body);
      writePlanAnswersToContext(tripId, body);
      queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
      queryClient.invalidateQueries({ queryKey: ["/api/trips", tripId] });
      onSaved?.();
      onClose();
    } catch (e: any) {
      setError(e?.message || "Couldn't save who's coming");
    } finally {
      setSaving(false);
    }
  };
  return (
    <SheetFrame
      title="Who's coming?"
      onClose={onClose}
      testId="r3-who-sheet"
      footer={<SheetActions prefix="r3-who-sheet" onCancel={onClose} onSave={save} disabled={saving} />}
    >
      <div className="mt-4">
        <StepperRow label="Adults" value={adults} min={1} max={PARTY_MAX} onChange={setAdults} testId="r3-who-adults" />
        <StepperRow
          label="Children"
          value={kids}
          min={0}
          max={PARTY_MAX}
          onChange={(n) => {
            setKids(n);
            setKidsTouched(true);
          }}
          testId="r3-who-children"
        />
      </div>
      {error ? (
        <p className="mt-2 text-[12px] text-[color:var(--coral-text)]" data-testid="r3-who-sheet-error">
          {error}
        </p>
      ) : null}
    </SheetFrame>
  );
}
