/**
 * The two fact sheets the board did not have: Where and Who's coming.
 *
 * Both edit an EXISTING column through an EXISTING rail, so neither needs a migration:
 *   - Where writes `trips.destination` through the ONE trip PATCH, whose `storage.updateTrip` re-derives the market
 *     slug and the timezone (ruling 30). Offered only while the plan has no stops (ruling 2).
 *   - Who reuses `InlineWhoPanel`, the party editor the slip already owns (adults, children and the pet pair), so
 *     there is ONE party editor and ONE writer (`PATCH /api/trips/:tripId/occasion`). No new party fields.
 *
 * Strings: F4 Who's coming? (the panel's own title), F5/F6 are the panel's own labels. Reused: Save, Cancel.
 */
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { BOARD_CELL, BOARD_CTA, BOARD_LINE, BOARD_TEXT } from "@/components/r3/tokens";
import { useMinWidth } from "@/hooks/use-min-width";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { InlineWhoPanel } from "@/components/plan/SlipAnchorPanels";

export function SheetFrame({
  title,
  onClose,
  testId,
  children,
}: {
  title: string;
  onClose: () => void;
  testId: string;
  children: React.ReactNode;
}) {
  const wide = useMinWidth(1024);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50" data-testid={`${testId}-overlay`}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/30" data-testid={`${testId}-backdrop`} onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={
          wide
            ? "absolute left-1/2 top-1/2 max-h-[90vh] w-[420px] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border p-5 shadow-2xl"
            : "absolute inset-x-0 bottom-0 max-h-[92vh] overflow-y-auto rounded-t-2xl border-t p-4 shadow-2xl"
        }
        style={{ backgroundColor: BOARD_CELL, borderColor: BOARD_LINE }}
        data-testid={testId}
      >
        <div className="flex items-start justify-between gap-2">
          <h2 className="text-[18px] font-semibold" style={{ color: BOARD_TEXT }} data-testid={`${testId}-title`}>
            {title}
          </h2>
          <button type="button" aria-label="Close" className="rounded p-1 text-muted-foreground" onClick={onClose} data-testid={`${testId}-close`}>
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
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
    <SheetFrame title="Where are you going?" onClose={onClose} testId="r3-where-sheet">
      <input
        className="mt-3 h-11 w-full rounded-lg border px-3 text-[14px]"
        style={{ borderColor: BOARD_LINE, color: BOARD_TEXT }}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        data-testid="r3-where-sheet-input"
      />
      {error ? (
        <p className="mt-2 text-[12px] text-[color:var(--coral-text)]" data-testid="r3-where-sheet-error">
          {error}
        </p>
      ) : null}
      <div className="mt-3 flex items-center justify-end gap-2">
        <button type="button" className="h-11 px-3 text-[13px] font-medium text-muted-foreground" onClick={onClose} data-testid="r3-where-sheet-cancel">
          Cancel
        </button>
        <button
          type="button"
          className="h-11 rounded-lg px-4 text-[13px] font-semibold text-white disabled:opacity-50"
          style={{ backgroundColor: BOARD_CTA }}
          onClick={save}
          disabled={saving || !value.trim()}
          data-testid="r3-where-sheet-save"
        >
          Save
        </button>
      </div>
    </SheetFrame>
  );
}

export function WhoSheet({
  tripId,
  current,
  onClose,
  onSaved,
}: {
  tripId: string;
  current: { adults?: number | null; kids?: number | null; petKind?: string | null; petCount?: number | null };
  onClose: () => void;
  onSaved?: () => void;
}) {
  return (
    <SheetFrame title="Who's coming?" onClose={onClose} testId="r3-who-sheet">
      <InlineWhoPanel
        tripId={tripId}
        current={current as any}
        onSaved={() => {
          queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
          onSaved?.();
          onClose();
        }}
        onCancel={onClose}
      />
    </SheetFrame>
  );
}
