/**
 * The "When do you arrive?" / "When do you leave?" sheet (board-planning-facts section 2, flights).
 *
 * SAVES THE FIXED TIMES THE RESERVATION SHEET ALREADY WRITES: one `temporal_anchors` row per answer, through the
 * existing `POST /api/trips/:tripId/anchors` rail. Nothing is booked ("Times only. Nothing is booked." = F22), and
 * no new column or endpoint is involved: the hour board, the overlap notes and the readiness count already read
 * these anchors through `r3FixedTimes`.
 *
 * Strings: F16 Arriving, F17 Leaving, F18 When do you arrive?, F19 When do you leave?, F20 Where do you arrive?,
 * F21 Airport or station, F22 Times only. Nothing is booked. (approved Dec 10).
 */
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { BOARD_CELL, BOARD_CTA, BOARD_LINE, BOARD_TEXT } from "@/components/r3/tokens";
import { useMinWidth } from "@/hooks/use-min-width";
import { apiRequest, queryClient } from "@/lib/queryClient";

export const FLIGHTS_COPY = {
  arriving: "Arriving",
  leaving: "Leaving",
  arriveTitle: "When do you arrive?",
  leaveTitle: "When do you leave?",
  station: "Airport or station",
  timesOnly: "Times only. Nothing is booked.",
  save: "Save",
  cancel: "Cancel",
} as const;

export interface FlightAnswer {
  date: string;
  time: string;
  place?: string;
}

/** The anchor body one answer writes: the wall clock the plan reads, and the anchor type the hour board knows. */
export function flightAnchorBody(kind: "arrival" | "departure", answer: FlightAnswer): { anchorType: string; anchorDatetime: string; description: string; location?: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(answer.date) || !/^\d{2}:\d{2}$/.test(answer.time)) return null;
  return {
    anchorType: kind === "arrival" ? "flight_arrival" : "flight_departure",
    anchorDatetime: `${answer.date}T${answer.time}:00`,
    description: kind === "arrival" ? FLIGHTS_COPY.arriving : FLIGHTS_COPY.leaving,
    ...(answer.place && answer.place.trim() ? { location: answer.place.trim() } : {}),
  };
}

function Row({
  label,
  answer,
  onChange,
  testId,
}: {
  label: string;
  answer: FlightAnswer;
  onChange: (next: FlightAnswer) => void;
  testId: string;
}) {
  return (
    <div className="mt-3 space-y-1" data-testid={testId}>
      <p className="text-[13px] font-semibold" style={{ color: BOARD_TEXT }}>{label}</p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="date"
          className="h-10 rounded-lg border px-2 text-[13px]"
          style={{ borderColor: BOARD_LINE, color: BOARD_TEXT }}
          value={answer.date}
          onChange={(e) => onChange({ ...answer, date: e.target.value })}
          data-testid={`${testId}-date`}
        />
        <input
          type="time"
          className="h-10 rounded-lg border px-2 text-[13px]"
          style={{ borderColor: BOARD_LINE, color: BOARD_TEXT }}
          value={answer.time}
          onChange={(e) => onChange({ ...answer, time: e.target.value })}
          data-testid={`${testId}-time`}
        />
        <input
          className="h-10 min-w-0 flex-1 rounded-lg border px-2 text-[13px]"
          style={{ borderColor: BOARD_LINE, color: BOARD_TEXT }}
          placeholder={FLIGHTS_COPY.station}
          value={answer.place ?? ""}
          onChange={(e) => onChange({ ...answer, place: e.target.value })}
          data-testid={`${testId}-place`}
        />
      </div>
    </div>
  );
}

export function FlightsSheet({
  tripId,
  arriving,
  leaving,
  onClose,
  onSaved,
}: {
  tripId: string;
  arriving?: FlightAnswer;
  leaving?: FlightAnswer;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const wide = useMinWidth(1024);
  const empty: FlightAnswer = { date: "", time: "", place: "" };
  const [arrival, setArrival] = useState<FlightAnswer>(arriving ?? empty);
  const [departure, setDeparture] = useState<FlightAnswer>(leaving ?? empty);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const save = async () => {
    if (saving) return;
    const bodies = [
      flightAnchorBody("arrival", arrival),
      flightAnchorBody("departure", departure),
    ].filter(Boolean) as Array<Record<string, unknown>>;
    if (bodies.length === 0) {
      setError("Add a date and a time.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      // One anchor per answered row, through the existing rail; a row left blank writes nothing.
      for (const body of bodies) await apiRequest("POST", `/api/trips/${tripId}/anchors`, body);
      queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
      onSaved?.();
      onClose();
    } catch (e: any) {
      setError(e?.message || "Couldn't save your times.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50" data-testid="r3-flights-overlay">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/30" data-testid="r3-flights-backdrop" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={FLIGHTS_COPY.arriveTitle}
        className={
          wide
            ? "absolute left-1/2 top-1/2 max-h-[90vh] w-[460px] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border p-5 shadow-2xl"
            : "absolute inset-x-0 bottom-0 top-0 overflow-y-auto border-t p-4 shadow-2xl"
        }
        style={{ backgroundColor: BOARD_CELL, borderColor: BOARD_LINE }}
        data-testid="r3-flights-sheet"
      >
        <div className="flex items-start justify-between gap-2">
          <h2 className="text-[18px] font-semibold" style={{ color: BOARD_TEXT }} data-testid="r3-flights-title">
            {FLIGHTS_COPY.arriveTitle}
          </h2>
          <button type="button" aria-label="Close" className="rounded p-1 text-muted-foreground" onClick={onClose} data-testid="r3-flights-close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1 text-[12px] text-muted-foreground" data-testid="r3-flights-times-only">
          {FLIGHTS_COPY.timesOnly}
        </p>
        <Row label={FLIGHTS_COPY.arriveTitle} answer={arrival} onChange={setArrival} testId="r3-flights-arrival" />
        <Row label={FLIGHTS_COPY.leaveTitle} answer={departure} onChange={setDeparture} testId="r3-flights-departure" />
        {error ? (
          <p className="mt-2 text-[12px] text-[color:var(--coral-text)]" data-testid="r3-flights-error">{error}</p>
        ) : null}
        <div className="mt-4 flex items-center justify-end gap-2">
          <button type="button" className="h-11 px-3 text-[13px] font-medium text-muted-foreground" onClick={onClose} data-testid="r3-flights-cancel">
            {FLIGHTS_COPY.cancel}
          </button>
          <button
            type="button"
            className="h-11 rounded-lg px-4 text-[13px] font-semibold text-white disabled:opacity-50"
            style={{ backgroundColor: BOARD_CTA }}
            onClick={save}
            disabled={saving}
            data-testid="r3-flights-save"
          >
            {FLIGHTS_COPY.save}
          </button>
        </div>
      </div>
    </div>
  );
}
