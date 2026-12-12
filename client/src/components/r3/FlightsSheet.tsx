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
import { useState } from "react";
import { BOARD_INK, BOARD_LINE } from "@/components/r3/tokens";
import { SheetActions, SheetFrame } from "@/components/r3/FactSheets";
import { apiRequest, queryClient } from "@/lib/queryClient";

export const FLIGHTS_COPY = {
  arriving: "Arriving",
  leaving: "Leaving",
  arriveTitle: "When do you arrive?",
  leaveTitle: "When do you leave?",
  arriveWhere: "Where do you arrive?",
  date: "Date",
  time: "Time",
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

/** One stacked field: its label above a full-width control, so nothing sits side by side at 390. */
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="mt-3 block">
      <span className="block text-[13px]" style={{ color: BOARD_INK }}>{label}</span>
      {children}
    </label>
  );
}

const CONTROL = "mt-1 block h-11 w-full min-w-0 max-w-full rounded-lg border px-3 text-[14px]";
const controlStyle = { borderColor: BOARD_LINE, color: BOARD_INK } as const;

/** The date and the time of one answer, stacked. The arrival block adds its place under them (F20, F21). */
function DateTime({ answer, onChange, testId }: { answer: FlightAnswer; onChange: (next: FlightAnswer) => void; testId: string }) {
  return (
    <>
      <Field label={FLIGHTS_COPY.date}>
        <input type="date" className={CONTROL} style={controlStyle} value={answer.date} onChange={(e) => onChange({ ...answer, date: e.target.value })} data-testid={`${testId}-date`} />
      </Field>
      <Field label={FLIGHTS_COPY.time}>
        <input type="time" className={CONTROL} style={controlStyle} value={answer.time} onChange={(e) => onChange({ ...answer, time: e.target.value })} data-testid={`${testId}-time`} />
      </Field>
    </>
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
  const empty: FlightAnswer = { date: "", time: "", place: "" };
  const [arrival, setArrival] = useState<FlightAnswer>(arriving ?? empty);
  const [departure, setDeparture] = useState<FlightAnswer>(leaving ?? empty);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    <SheetFrame
      title={FLIGHTS_COPY.arriveTitle}
      onClose={onClose}
      testId="r3-flights-sheet"
      prefix="r3-flights"
      width={460}
      footer={<SheetActions prefix="r3-flights" onCancel={onClose} onSave={save} disabled={saving} />}
    >
      <p className="mt-4 text-[13px] text-muted-foreground" data-testid="r3-flights-times-only">
        {FLIGHTS_COPY.timesOnly}
      </p>
      {/* The arrival block sits under the sheet's one title, so its question is not written a second time. */}
      <div data-testid="r3-flights-arrival">
        <DateTime answer={arrival} onChange={setArrival} testId="r3-flights-arrival" />
        <Field label={FLIGHTS_COPY.arriveWhere}>
          <input
            className={CONTROL}
            style={controlStyle}
            placeholder={FLIGHTS_COPY.station}
            value={arrival.place ?? ""}
            onChange={(e) => setArrival({ ...arrival, place: e.target.value })}
            data-testid="r3-flights-arrival-place"
          />
        </Field>
      </div>
      <div className="mt-5" data-testid="r3-flights-departure">
        <p className="text-[15px] font-semibold" style={{ color: BOARD_INK }} data-testid="r3-flights-leave-title">
          {FLIGHTS_COPY.leaveTitle}
        </p>
        <DateTime answer={departure} onChange={setDeparture} testId="r3-flights-departure" />
      </div>
      {error ? (
        <p className="mt-2 text-[12px] text-[color:var(--coral-text)]" data-testid="r3-flights-error">{error}</p>
      ) : null}
    </SheetFrame>
  );
}
