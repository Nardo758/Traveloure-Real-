import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Loader2,
  Plus,
} from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { anchorWallClockMs, anchorWallClockString } from "@shared/anchor-time";
import { calendarDateToIso } from "@/lib/calendar-date";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { BuildAroundDialog } from "@/components/plancard/BuildAroundDialog";
import { SetPlanDates } from "@/components/plancard/SetPlanDates";
import { InlineDatesPanel } from "@/components/plan/SlipAnchorPanels";
import { invalidatePlan } from "@/components/plancard/SlipOptionSets";
import { useOptimizerLeadData } from "@/components/plan/use-optimizer-lead-data";

/**
 * The reservation sheet (FULL-CONSOLE-UI section 5). It is mounted only by OccasionToolSheet's
 * `the_reservation` tool; the legacy slip still mounts SlipAnchorsTool and is unchanged.
 */

interface ReservationAnchor {
  id: string;
  tripId: string;
  anchorType: string;
  anchorDatetime: string;
  location: string | null;
  description: string | null;
}

type FormKind = "arrival" | "departure" | "reservation";
type FormState = {
  kind: FormKind;
  anchorType: string;
  id?: string;
  name: string;
  day: string;
  hour: string;
  where: string;
};

const PART_C_TYPES = new Set(["custom", "dinner_reservation", "pre_booked_tour"]);
const CARD = "rounded-xl border p-4";
const CARD_STYLE = { borderColor: "var(--r3-board-line)", background: "var(--r3-cell)" } as const;

function planDays(trip: ReservationSheetTrip): string[] {
  if (trip.datesConfirmed === false) return [];
  const start = calendarDateToIso(trip.startDate as any);
  const end = calendarDateToIso(trip.endDate as any);
  if (!start || !end) return [];
  const out: string[] = [];
  let cursor = start;
  for (let i = 0; i < 366; i++) {
    out.push(cursor);
    if (cursor >= end) break;
    cursor = new Date(Date.parse(`${cursor}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  }
  return out;
}

function dayLabel(ymd: string): string {
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

function hourLabel(hour: string): string {
  const [h] = hour.split(":").map(Number);
  return new Date(Date.UTC(2026, 0, 1, Number.isFinite(h) ? h : 0)).toLocaleTimeString("en-US", {
    hour: "numeric",
    timeZone: "UTC",
  });
}

function hourOptions(): string[] {
  return Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, "0")}:00`);
}

function splitAnchor(dt: string): { day: string; hour: string } {
  const ms = anchorWallClockMs(dt);
  const d = new Date(ms);
  return {
    day: d.toISOString().slice(0, 10),
    hour: d.toISOString().slice(11, 13) + ":00",
  };
}

function anchorLine(anchor: ReservationAnchor): string {
  const { day, hour } = splitAnchor(anchor.anchorDatetime);
  return `${dayLabel(day)}, ${hourLabel(hour)}`;
}

function anchorName(anchor: ReservationAnchor): string {
  const desc = (anchor.description ?? "").trim();
  if (desc) return desc;
  if (anchor.anchorType === "dinner_reservation") return "Dinner reservation";
  if (anchor.anchorType === "pre_booked_tour") return "Pre-booked tour";
  return "Reservation";
}

function fieldError(error: string | null): string | null {
  return error;
}

export interface ReservationSheetTrip {
  title?: string | null;
  destination?: string | null;
  startDate?: string | Date | null;
  endDate?: string | Date | null;
  datesConfirmed?: boolean | null;
  finalizedAt?: string | null;
}

export interface ReservationSheetProps {
  tripId: string;
  trip: ReservationSheetTrip;
  isOwner: boolean;
  builtAroundName?: string | null;
  /** A fixed row's anchor opens that row's Change form. */
  initialAnchorId?: string | null;
}

export function ReservationSheet({ tripId, trip, isOwner, builtAroundName, initialAnchorId }: ReservationSheetProps) {
  const queryClient = useQueryClient();
  const readOnly = !isOwner || !!trip.finalizedAt;
  const days = useMemo(() => planDays(trip), [trip.startDate, trip.endDate, trip.datesConfirmed]);
  const [form, setForm] = useState<FormState | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [removeName, setRemoveName] = useState<ReservationAnchor | null>(null);
  const [datesOpen, setDatesOpen] = useState(false);
  const [buildOpen, setBuildOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const lead = useOptimizerLeadData(tripId, isOwner && !readOnly);

  const anchorsQuery = useQuery<ReservationAnchor[]>({
    queryKey: [`/api/trips/${tripId}/anchors`],
    enabled: !!tripId,
    retry: false,
  });
  const anchors = anchorsQuery.data ?? [];
  const arrival = anchors.find((a) => a.anchorType === "flight_arrival") ?? null;
  const departure = anchors.find((a) => a.anchorType === "flight_departure") ?? null;
  const others = anchors
    .filter((a) => PART_C_TYPES.has(a.anchorType))
    .sort((a, b) => a.anchorDatetime.localeCompare(b.anchorDatetime));

  const createAnchor = useMutation({
    mutationFn: async (body: Record<string, unknown>) => {
      const res = await apiRequest("POST", `/api/trips/${tripId}/anchors`, body);
      return res.json();
    },
  });
  const updateAnchor = useMutation({
    mutationFn: async ({ id, body }: { id: string; body: Record<string, unknown> }) => {
      const res = await apiRequest("PUT", `/api/anchors/${id}`, body);
      return res.json();
    },
  });
  const deleteAnchor = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/anchors/${id}`);
    },
  });

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/anchors`] });
    invalidatePlan(tripId);
  }

  function openForm(kind: FormKind, anchor: ReservationAnchor | null, anchorType?: string) {
    const parts = anchor ? splitAnchor(anchor.anchorDatetime) : null;
    setForm({
      kind,
      anchorType: anchor?.anchorType ?? anchorType ?? "custom",
      id: anchor?.id,
      name: anchor?.description ?? "",
      day: parts?.day ?? (days.length === 1 ? days[0] : ""),
      hour: parts?.hour ?? "",
      where: anchor?.location ?? "",
    });
    setErrors({});
    setSaveError(null);
    setRemoveName(null);
  }

  function openArrival(anchor: ReservationAnchor | null) {
    openForm("arrival", anchor, "flight_arrival");
  }
  function openDeparture(anchor: ReservationAnchor | null) {
    openForm("departure", anchor, "flight_departure");
  }
  function openReservation(anchor: ReservationAnchor | null) {
    openForm("reservation", anchor, anchor?.anchorType ?? "custom");
  }

  const openedInitial = useRef<string | null>(null);
  useEffect(() => {
    if (!initialAnchorId || readOnly || anchorsQuery.isLoading) return;
    if (openedInitial.current === initialAnchorId) return;
    const anchor = anchors.find((a) => a.id === initialAnchorId);
    if (!anchor) return;
    openedInitial.current = initialAnchorId;
    if (anchor.anchorType === "flight_arrival") openArrival(anchor);
    else if (anchor.anchorType === "flight_departure") openDeparture(anchor);
    else openReservation(anchor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAnchorId, anchors, anchorsQuery.isLoading, readOnly]);

  function closeForm() {
    setForm(null);
    setErrors({});
    setSaveError(null);
  }

  function validate(f: FormState): Record<string, string> {
    const next: Record<string, string> = {};
    if (!days.includes(f.day)) next.day = "Pick a day in your plan.";
    if (!f.hour) next.hour = "Pick a time.";
    if (f.kind === "reservation" && !f.name.trim()) next.name = "Add a name.";
    if (Object.keys(next).length) return next;
    if (arrival && departure) {
      const a = splitAnchor(arrival.anchorDatetime);
      const d = splitAnchor(departure.anchorDatetime);
      const aKey = `${a.day} ${a.hour}`;
      const dKey = `${d.day} ${d.hour}`;
      if (dKey <= aKey) next.hour = "Departure must be after arrival.";
    }
    if (next.hour) return next;
    if (f.day && f.hour) {
      const me = `${f.day} ${f.hour}`;
      const other = anchors.find((a) => {
        if (a.id === f.id) return false;
        const p = splitAnchor(a.anchorDatetime);
        return `${p.day} ${p.hour}` === me;
      });
      if (other) {
        const name =
          other.anchorType === "flight_arrival"
            ? "Arrival"
            : other.anchorType === "flight_departure"
              ? "Departure"
              : anchorName(other);
        next.hour = `This overlaps ${name}.`;
      }
    }
    return next;
  }

  async function save() {
    if (!form || readOnly) return;
    const next = validate(form);
    setErrors(next);
    if (Object.keys(next).length) return;
    const body = {
      anchorType: form.anchorType,
      anchorDatetime: anchorWallClockString(form.day, form.hour),
      location: form.where.trim() || null,
      ...(form.kind === "reservation" ? { description: form.name.trim() } : {}),
    };
    setBusyId(form.id ?? "new");
    setSaveError(null);
    try {
      if (form.id) await updateAnchor.mutateAsync({ id: form.id, body });
      else await createAnchor.mutateAsync(body);
      invalidate();
      closeForm();
    } catch {
      setSaveError("That didn't save.");
    } finally {
      setBusyId(null);
    }
  }

  function removeAnchor(anchor: ReservationAnchor) {
    setBusyId(anchor.id);
    deleteAnchor.mutate(anchor.id, {
      onSuccess: () => {
        invalidate();
        setRemoveName(null);
      },
      onSettled: () => setBusyId(null),
    });
  }

  if (anchorsQuery.isLoading) {
    return (
      <div className="space-y-4" data-testid="reservation-sheet-loading">
        {[0, 1, 2].map((i) => (
          <div key={i} className={CARD} style={CARD_STYLE}>
            <Skeleton className="h-4 w-40" />
            <Skeleton className="mt-3 h-4 w-full" />
            <Skeleton className="mt-2 h-4 w-2/3" />
          </div>
        ))}
      </div>
    );
  }

  if (anchorsQuery.isError) {
    return (
      <div className={CARD} style={CARD_STYLE} data-testid="reservation-sheet-error">
        <p className="text-[14px] text-[color:var(--coral-text)]">That didn't load.</p>
        <Button type="button" variant="ghost" className="mt-2 px-0" onClick={() => void anchorsQuery.refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6" data-testid="reservation-sheet">
      {isOwner && !readOnly ? (
        <section className={CARD} style={CARD_STYLE} data-testid="reservation-part-a">
          <h2 className="text-[15px] font-semibold">Build around a location</h2>
          <div className="mt-2 flex min-h-12 items-center justify-between gap-3">
            {builtAroundName ? (
              <p className="min-w-0 truncate text-[14px]" data-testid="reservation-built-around">Built around {builtAroundName}</p>
            ) : <span />}
            <Button type="button" variant="ghost" className="h-11 px-2 text-[14px] sm:h-8" onClick={() => setBuildOpen(true)} data-testid="reservation-build-around">
              {builtAroundName ? "Change" : "Add"}
            </Button>
          </div>
        </section>
      ) : null}

      <section className={CARD} style={CARD_STYLE} data-testid="reservation-part-b">
        <h2 className="text-[15px] font-semibold">Arrival and departure</h2>
        <div className="mt-2 divide-y" style={{ borderColor: "var(--r3-board-line)" }}>
          <ReservationRow
            tripId={tripId}
            label="Arrival"
            anchor={arrival}
            emptyLabel={arrival ? null : "Add"}
            readOnly={readOnly}
            busy={busyId === arrival?.id}
            onChange={() => openArrival(arrival)}
            form={form?.kind === "arrival" ? form : null}
            days={days}
            errors={errors}
            saveError={saveError}
            busyForm={busyId === (form?.id ?? "new")}
            onField={(patch) => setForm((f) => (f ? { ...f, ...patch } : f))}
            onSave={() => void save()}
            onCancel={closeForm}
            onRemove={() => arrival && removeAnchor(arrival)}
            onSetDates={() => setDatesOpen(true)}
          />
          <ReservationRow
            tripId={tripId}
            label="Departure"
            anchor={departure}
            emptyLabel={departure ? null : "Add"}
            readOnly={readOnly}
            busy={busyId === departure?.id}
            onChange={() => openDeparture(departure)}
            form={form?.kind === "departure" ? form : null}
            days={days}
            errors={errors}
            saveError={saveError}
            busyForm={busyId === (form?.id ?? "new")}
            onField={(patch) => setForm((f) => (f ? { ...f, ...patch } : f))}
            onSave={() => void save()}
            onCancel={closeForm}
            onRemove={() => departure && removeAnchor(departure)}
            onSetDates={() => setDatesOpen(true)}
          />
        </div>
      </section>

      <section className={CARD} style={CARD_STYLE} data-testid="reservation-part-c">
        <h2 className="text-[15px] font-semibold">Other reservations</h2>
        {others.length === 0 ? (
          <p className="mt-2 text-[14px] text-muted-foreground">Nothing fixed yet.</p>
        ) : (
          <div className="mt-2 divide-y" style={{ borderColor: "var(--r3-board-line)" }}>
            {others.map((anchor) => (
              <div key={anchor.id} className="py-3" data-testid={`reservation-row-${anchor.id}`}>
                {form?.kind === "reservation" && form.id === anchor.id ? (
                  <ReservationForm
                    tripId={tripId}
                    form={form}
                    days={days}
                    errors={errors}
                    saveError={saveError}
                    busy={busyId === anchor.id}
                    onField={(patch) => setForm((f) => (f ? { ...f, ...patch } : f))}
                    onSave={() => void save()}
                    onCancel={closeForm}
                    onRemove={() => removeAnchor(anchor)}
                    onSetDates={() => setDatesOpen(true)}
                  />
                ) : removeName?.id === anchor.id ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[14px]">Remove {anchorName(anchor)}?</p>
                    <div className="flex items-center gap-2">
                      <Button type="button" variant="ghost" className="h-11 px-2 text-[color:var(--coral-text)]" onClick={() => removeAnchor(anchor)} disabled={busyId === anchor.id}>
                        Remove
                      </Button>
                      <Button type="button" variant="ghost" className="h-11 px-2" onClick={() => setRemoveName(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-semibold">{anchorName(anchor)}</p>
                      <p className="mt-0.5 text-[13px] text-muted-foreground">
                        {anchorLine(anchor)}
                        {anchor.location ? ` \u00B7 ${anchor.location}` : ""}
                      </p>
                    </div>
                    {readOnly ? null : (
                      <div className="flex shrink-0 items-center justify-end gap-1">
                        <Button type="button" variant="ghost" className="h-11 px-2 text-[14px] sm:h-8" onClick={() => openReservation(anchor)}>Change</Button>
                        <Button type="button" variant="ghost" className="h-11 px-2 text-[14px] text-[color:var(--coral-text)] sm:h-8" onClick={() => setRemoveName(anchor)}>Remove</Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {form?.kind === "reservation" && !form.id ? (
          <div className="mt-3 border-t pt-3" style={{ borderColor: "var(--r3-board-line)" }}>
            <ReservationForm
              tripId={tripId}
              form={form}
              days={days}
              errors={errors}
              saveError={saveError}
              busy={busyId === "new"}
              onField={(patch) => setForm((f) => (f ? { ...f, ...patch } : f))}
              onSave={() => void save()}
              onCancel={closeForm}
              onSetDates={() => setDatesOpen(true)}
            />
          </div>
        ) : null}
        {readOnly ? null : (
          <Button
            type="button"
            variant="outline"
            className="mt-3 h-11 w-full"
            onClick={() => openReservation(null)}
            data-testid="reservation-add"
          >
            <Plus className="mr-1 h-4 w-4" /> Add a reservation
          </Button>
        )}
      </section>

      {datesOpen ? (
        <InlineDatesPanel
          tripId={tripId}
          startDate={trip.startDate}
          endDate={trip.endDate}
          datesConfirmed={trip.datesConfirmed === true}
          onSaved={() => setDatesOpen(false)}
          onCancel={() => setDatesOpen(false)}
          testId="reservation-dates-panel"
        />
      ) : null}

      <BuildAroundDialog
        open={buildOpen}
        tripId={tripId}
        planName={trip.title ?? trip.destination ?? null}
        fee={lead.fee}
        stackAboveSheet
        onOpenChange={setBuildOpen}
        onConfirm={() => {
          setBuildOpen(false);
          invalidatePlan(tripId);
        }}
      />
    </div>
  );
}

function ReservationRow({
  tripId,
  label,
  anchor,
  emptyLabel,
  readOnly,
  busy,
  onChange,
  form,
  days,
  errors,
  saveError,
  busyForm,
  onField,
  onSave,
  onCancel,
  onRemove,
  onSetDates,
}: {
  tripId: string;
  label: string;
  anchor: ReservationAnchor | null;
  emptyLabel: string | null;
  readOnly: boolean;
  busy: boolean;
  onChange: () => void;
  form: FormState | null;
  days: string[];
  errors: Record<string, string>;
  saveError: string | null;
  busyForm: boolean;
  onField: (patch: Partial<FormState>) => void;
  onSave: () => void;
  onCancel: () => void;
  onRemove: () => void;
  onSetDates: () => void;
}) {
  return (
    <div className="py-3" data-testid={`reservation-row-${label.toLowerCase()}`}>
      {form ? (
        <ReservationForm
          tripId={tripId}
          form={form}
          title={label}
          days={days}
          errors={errors}
          saveError={saveError}
          busy={busyForm}
          onField={onField}
          onSave={onSave}
          onCancel={onCancel}
          onRemove={form.id ? onRemove : undefined}
          onSetDates={onSetDates}
        />
      ) : (
        <div className="flex min-h-12 items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[14px] font-semibold">{label}</p>
            {anchor ? (
              <>
                <p className="text-[14px]">
                  {anchorLine(anchor)}
                </p>
                {anchor.location ? <p className="text-[12px] text-muted-foreground">{anchor.location}</p> : null}
              </>
            ) : null}
          </div>
          {readOnly ? null : (
            <Button type="button" variant="ghost" className="h-11 px-2 text-[14px] sm:h-8" onClick={onChange} disabled={busy}>
              {anchor ? "Change" : emptyLabel}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function ReservationForm({
  tripId,
  form,
  title,
  days,
  errors,
  saveError,
  busy,
  onField,
  onSave,
  onCancel,
  onRemove,
  onSetDates,
}: {
  tripId: string;
  form: FormState;
  title?: string;
  days: string[];
  errors: Record<string, string>;
  saveError: string | null;
  busy: boolean;
  onField: (patch: Partial<FormState>) => void;
  onSave: () => void;
  onCancel: () => void;
  onRemove?: () => void;
  onSetDates: () => void;
}) {
  const isReservation = form.kind === "reservation";
  return (
    <div data-testid={`reservation-form-${form.kind}`}>
      {title ? <p className="text-[14px] font-semibold">{title}</p> : null}
      <div className="mt-3 space-y-3">
        {isReservation ? (
          <Field label="Name" error={fieldError(errors.name)}>
            <Input value={form.name} onChange={(e) => onField({ name: e.target.value })} disabled={busy} className="h-10" data-testid="reservation-input-name" />
          </Field>
        ) : null}
        <Field label="Day" error={fieldError(errors.day)}>
          {days.length === 0 ? (
            <SetPlanDates tripId={tripId} startDate={null} endDate={null} datesConfirmedAt={false} isOwner onSetDates={onSetDates} />
          ) : (
            <select
              value={form.day}
              onChange={(e) => onField({ day: e.target.value })}
              disabled={busy}
              className="h-10 w-full rounded-md border bg-transparent px-2 text-[14px]"
              style={{ borderColor: "var(--r3-board-line)" }}
              data-testid="reservation-select-day"
            >
              <option value="" />
              {days.map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
            </select>
          )}
        </Field>
        <Field label="Time" error={fieldError(errors.hour)}>
          <select
            value={form.hour}
            onChange={(e) => onField({ hour: e.target.value })}
            disabled={busy}
            className="h-10 w-full rounded-md border bg-transparent px-2 text-[14px]"
            style={{ borderColor: "var(--r3-board-line)" }}
            data-testid="reservation-select-hour"
          >
            <option value="" />
            {hourOptions().map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
          </select>
        </Field>
        <Field label="Where" error={null}>
          <Input value={form.where} onChange={(e) => onField({ where: e.target.value })} disabled={busy} className="h-10" data-testid="reservation-input-where" />
        </Field>
      </div>
      {saveError ? (
        <div className="mt-3 flex items-center gap-2 text-[13px] text-[color:var(--coral-text)]" data-testid="reservation-save-error">
          <span>{saveError}</span>
          <Button type="button" variant="ghost" className="h-9 px-1" onClick={onSave} disabled={busy}>Retry</Button>
        </div>
      ) : null}
      <div className="mt-3 flex items-center justify-between gap-2">
        {onRemove ? (
          <Button type="button" variant="ghost" className="h-11 px-1 text-[color:var(--coral-text)]" onClick={onRemove} disabled={busy}>Remove</Button>
        ) : <span />}
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" className="h-11 px-2" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button type="button" className="h-11 px-4" onClick={onSave} disabled={busy || days.length === 0} data-testid="reservation-save">
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
            Save
          </Button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, error, children }: { label: string; error: string | null; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[72px_1fr] sm:items-start sm:gap-3">
      <span className="pt-2 text-[13px] font-semibold">{label}</span>
      <div>
        {children}
        {error ? <p className="mt-1 text-[12px] text-[color:var(--coral-text)]">{error}</p> : null}
      </div>
    </div>
  );
}

export { dayLabel, hourLabel, hourOptions, planDays, splitAnchor, anchorLine, anchorName };
