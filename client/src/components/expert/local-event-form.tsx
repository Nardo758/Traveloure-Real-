/**
 * "Post a local event" (board-expert-local-events, view 1). One form for a new event and for an edit.
 *
 * It sends the event to our team; nothing here puts an event on the feed. There is no draft and no flyer upload in
 * this version. The price is Free, Paid in the city's own currency, or no price line. The pin is placed by hand on
 * our street map.
 */
import React from "react";
import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { eventCity, EVENT_COPY, EVENT_DESCRIPTION_MAX, type EventIssue } from "@shared/expert-local-events";
import {
  coverCreditNotes,
  descriptionCount,
  EMPTY_EVENT_FORM,
  eventFieldId,
  eventFormBody,
  eventFormFromSubmission,
  eventFormIssues,
  EVENT_PRICE_OPTIONS,
  LOCAL_EVENT_COPY as COPY,
  type EventFormState,
  type MyEventView,
} from "@/lib/local-event-form";
import type { PinPoint } from "./local-event-pin-map";

export interface EventCityOption { name: string; currency: string | null; timeZone: string | null }
export const MY_EVENTS_KEY = ["/api/expert/local-events"] as const;
export const MY_EVENT_CITIES_KEY = ["/api/expert/local-events/cities"] as const;

type PinMap = ComponentType<{ center: PinPoint; pin: PinPoint | null; onChange: (p: PinPoint) => void; tiles?: boolean }>;

const FIELD = "h-11 w-full rounded-lg border border-[#C9C8BF] bg-white px-3 text-[14px] text-[#1A1A18]";
const LABEL = "mb-1 block text-[13px] font-semibold text-[#1A1A18]";
const HINT = "mt-1 text-[12px] leading-snug text-[#5F5F58]";

function Field({ id, label, hint, issue, children }: { id: string; label: string; hint?: ReactNode; issue?: string | null; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={LABEL}>{label}</label>
      {children}
      {issue ? <p className="mt-1 text-[12px] font-medium text-[#B42318]" data-testid={`issue-${id}`}>{issue}</p> : null}
      {hint ? <p className={HINT}>{hint}</p> : null}
    </div>
  );
}

function Section({ title, children, testId }: { title?: string; children: ReactNode; testId?: string }) {
  return (
    <section className="rounded-xl border border-[#DAD9D1] bg-white p-4" data-testid={testId}>
      {title ? <h3 className="mb-3 text-[15px] font-semibold text-[#1A1A18]">{title}</h3> : null}
      <div className="space-y-3">{children}</div>
    </section>
  );
}

async function send(method: string, url: string, body: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(String(json?.message ?? `Failed (${res.status})`)), { issues: Array.isArray(json?.issues) ? json.issues : [] });
  return json;
}

export function LocalEventForm({
  cities,
  sentThisWeek = 0,
  editing = null,
  initial,
  showIssues = false,
  tiles = true,
  now,
  onDone,
  onCancel,
}: {
  /** The expert's approved cities, from the server. */
  cities: readonly EventCityOption[];
  sentThisWeek?: number;
  /** The event being edited, or null for a new one. */
  editing?: MyEventView | null;
  /** Starting values for a new event (a capture or a test). */
  initial?: Partial<EventFormState>;
  /** Start with the problems listed (a capture or a test). */
  showIssues?: boolean;
  tiles?: boolean;
  now?: Date;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState<EventFormState>(() =>
    editing ? eventFormFromSubmission(editing) : { ...EMPTY_EVENT_FORM, city: cities[0]?.name ?? "", ...initial },
  );
  const [tried, setTried] = useState(showIssues);
  const [serverIssues, setServerIssues] = useState<EventIssue[]>([]);
  const set = <K extends keyof EventFormState>(key: K, value: EventFormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setServerIssues([]);
  };

  // The map is loaded in the browser only, so the form itself renders anywhere.
  const [Map, setMap] = useState<PinMap | null>(null);
  useEffect(() => {
    let alive = true;
    void import("./local-event-pin-map").then((m) => { if (alive) setMap(() => m.LocalEventPinMap as PinMap); });
    return () => { alive = false; };
  }, []);

  const city = eventCity(form.city);
  const currency = cities.find((c) => c.name === form.city)?.currency ?? city?.currency ?? null;
  const { data: areas } = useQuery<{ data: Array<{ id: string; name: string }> }>({
    queryKey: [`/api/city-neighborhoods?city=${encodeURIComponent(form.city)}`],
    enabled: !!form.city,
    staleTime: 300_000,
  });

  const issues = useMemo(
    () => eventFormIssues(form, { approvedCities: cities.map((c) => c.name), sentThisWeek, isNew: !editing, now: now ?? new Date() }),
    [form, cities, sentThisWeek, editing, now],
  );
  const shown = tried ? [...issues, ...serverIssues.filter((s) => !issues.some((i) => i.field === s.field))] : serverIssues;
  const issueFor = (field: string) => shown.find((i) => i.field === field)?.message ?? null;
  const credit = coverCreditNotes(form);
  const creditFor = (field: string) => credit.find((i) => i.field === field)?.message ?? null;

  const save = useMutation({
    mutationFn: () =>
      editing ? send("PATCH", `/api/expert/local-events/${editing.id}`, eventFormBody(form)) : send("POST", "/api/expert/local-events", eventFormBody(form)),
    onSuccess: (json: any) => {
      qc.invalidateQueries({ queryKey: MY_EVENTS_KEY });
      qc.invalidateQueries({ queryKey: MY_EVENT_CITIES_KEY });
      toast({ title: String(json?.message ?? EVENT_COPY.sent) });
      onDone();
    },
    onError: (e: Error & { issues?: EventIssue[] }) => {
      setServerIssues(e.issues?.length ? e.issues : [{ field: "form", message: e.message }]);
    },
  });

  const submit = () => {
    setTried(true);
    if (issues.length > 0) return;
    save.mutate();
  };
  const goTo = (field: string) => {
    const el = typeof document !== "undefined" ? document.getElementById(eventFieldId(field)) : null;
    el?.scrollIntoView({ block: "center" });
    (el as HTMLElement | null)?.focus?.();
  };

  return (
    <form
      className="space-y-4"
      data-testid="local-event-form"
      id="event-form-top"
      noValidate
      onSubmit={(e) => { e.preventDefault(); submit(); }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[20px] font-semibold text-[#1A1A18]">{COPY.post}</h2>
        <Button type="button" variant="outline" className="h-11" onClick={onCancel} data-testid="button-event-cancel">{COPY.cancel}</Button>
      </div>
      <p className="rounded-lg border border-[#DAD9D1] bg-[#F4F1E9] px-3 py-2.5 text-[13px] leading-snug text-[#1A1A18]" data-testid="note-event-status">
        {EVENT_COPY.statusNote}
      </p>
      {editing?.status === "live" ? (
        <p className="rounded-lg border border-[#B7D3C4] bg-[#EEF6F1] px-3 py-2.5 text-[13px] leading-snug text-[#1A1A18]" data-testid="note-live-edit">
          {COPY.liveEditNote}
        </p>
      ) : null}

      <Section testId="section-event-what">
        <Field id="event-title" label={COPY.title} issue={issueFor("title")}>
          <Input id="event-title" className={FIELD} value={form.title} maxLength={300} onChange={(e) => set("title", e.target.value)} data-testid="input-event-title" />
        </Field>
        <div className="grid gap-3 md:grid-cols-2">
          <Field id="event-city" label={COPY.city} hint={EVENT_COPY.cityHint} issue={issueFor("city")}>
            <select id="event-city" className={FIELD} value={form.city} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value, neighbourhoodId: "", pin: null }))} data-testid="select-event-city">
              {cities.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
          </Field>
          <Field id="event-neighbourhoodId" label={COPY.neighbourhood}>
            <select id="event-neighbourhoodId" className={FIELD} value={form.neighbourhoodId} onChange={(e) => set("neighbourhoodId", e.target.value)} data-testid="select-event-neighbourhood">
              <option value="">{" "}</option>
              {(areas?.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </Field>
        </div>
        <Field id="event-description" label={COPY.description} hint={descriptionCount(form.description)} issue={issueFor("description")}>
          <Textarea id="event-description" className="min-h-[84px] w-full rounded-lg border border-[#C9C8BF] bg-white px-3 py-2 text-[14px]" value={form.description} maxLength={EVENT_DESCRIPTION_MAX} onChange={(e) => set("description", e.target.value)} data-testid="input-event-description" />
        </Field>
      </Section>

      <Section testId="section-event-where">
        <div className="grid gap-3 md:grid-cols-2">
          <Field id="event-venue" label={COPY.venue} issue={issueFor("venue")}>
            <Input id="event-venue" className={FIELD} value={form.venue} maxLength={300} onChange={(e) => set("venue", e.target.value)} data-testid="input-event-venue" />
          </Field>
          <Field id="event-venueAddress" label={COPY.address}>
            <Input id="event-venueAddress" className={FIELD} value={form.venueAddress} maxLength={500} onChange={(e) => set("venueAddress", e.target.value)} data-testid="input-event-address" />
          </Field>
        </div>
        <div id="event-pin" tabIndex={-1} data-testid="event-pin" data-pin={form.pin ? "set" : "none"}>
          <p className={LABEL} data-testid="text-pin-state">{form.pin ? COPY.pinSet : COPY.pinAsk}</p>
          <div className="relative h-[240px] overflow-hidden rounded-[10px] border border-[#C9C8BF] bg-[#E6EBDF]">
            {Map && city ? (
              <Map center={{ lat: city.lat, lng: city.lng }} pin={form.pin} onChange={(p) => set("pin", p)} tiles={tiles} />
            ) : null}
            <span className="pointer-events-none absolute bottom-1 right-1.5 z-[500] rounded bg-white/85 px-1 text-[10px] text-[#5F5F58]">{"©"} OpenStreetMap contributors</span>
          </div>
          {issueFor("pin") ? <p className="mt-1 text-[12px] font-medium text-[#B42318]" data-testid="issue-event-pin">{issueFor("pin")}</p> : null}
        </div>
      </Section>

      <Section testId="section-event-when">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field id="event-startsOn" label={COPY.starts} issue={issueFor("startsOn")}>
            <Input id="event-startsOn" type="date" className={FIELD} value={form.startsOn} onChange={(e) => set("startsOn", e.target.value)} data-testid="input-event-starts-on" />
          </Field>
          <Field id="event-startTime" label={COPY.startTime}>
            <Input id="event-startTime" type="time" className={FIELD} value={form.timeNotAnnounced ? "" : form.startTime} disabled={form.timeNotAnnounced} onChange={(e) => set("startTime", e.target.value)} data-testid="input-event-start-time" />
          </Field>
          <Field id="event-endsOn" label={COPY.ends} issue={issueFor("endsOn")}>
            <Input id="event-endsOn" type="date" className={FIELD} value={form.endsOn} onChange={(e) => set("endsOn", e.target.value)} data-testid="input-event-ends-on" />
          </Field>
          <Field id="event-endTime" label={COPY.endTime}>
            <Input id="event-endTime" type="time" className={FIELD} value={form.endTime} onChange={(e) => set("endTime", e.target.value)} data-testid="input-event-end-time" />
          </Field>
        </div>
        <label className="flex min-h-11 items-center gap-2.5 text-[14px] text-[#1A1A18]">
          <input type="checkbox" className="h-5 w-5" checked={form.timeNotAnnounced} onChange={(e) => set("timeNotAnnounced", e.target.checked)} data-testid="check-time-not-announced" />
          <span>{COPY.timeNotAnnounced}</span>
        </label>
        {form.timeNotAnnounced ? <p className={HINT}>{COPY.dateOnly}</p> : null}
      </Section>

      <Section title={COPY.price} testId="section-event-price">
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={COPY.price}>
          {EVENT_PRICE_OPTIONS.map((o) => (
            <label key={o.value} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-[14px] ${form.price === o.value ? "border-[#1E3A5F] bg-[#EEF2F7] font-semibold" : "border-[#C9C8BF] bg-white"}`}>
              <input type="radio" name="event-price" className="h-4 w-4" checked={form.price === o.value} onChange={() => set("price", o.value)} data-testid={`radio-price-${o.value}`} />
              <span>{o.label}</span>
            </label>
          ))}
        </div>
        <p className={HINT}>{COPY.priceHint}</p>
        {form.price === "paid" ? (
          <div className="grid grid-cols-[1fr_110px] gap-3 md:max-w-[420px]">
            <Field id="event-priceAmount" label={COPY.pricePerPerson} hint={COPY.priceAmountHint} issue={issueFor("priceAmount")}>
              <Input id="event-priceAmount" inputMode="numeric" className={FIELD} value={form.priceAmount} onChange={(e) => set("priceAmount", e.target.value)} data-testid="input-event-price-amount" />
            </Field>
            <Field id="event-currency" label={COPY.currency}>
              <Input id="event-currency" className={`${FIELD} bg-[#F4F1E9]`} value={currency ?? ""} readOnly data-testid="input-event-currency" />
            </Field>
          </div>
        ) : null}
      </Section>

      <Section title={COPY.cover} testId="section-event-cover">
        <Field id="event-imagePath" label={COPY.photoLink} hint={COPY.photoHint} issue={issueFor("imagePath")}>
          <Input id="event-imagePath" className={FIELD} value={form.imagePath} maxLength={2000} onChange={(e) => set("imagePath", e.target.value)} data-testid="input-event-photo-link" />
        </Field>
        <div className="grid gap-3 md:grid-cols-3">
          <Field id="event-imageAuthor" label={COPY.photographer} issue={creditFor("imageAuthor")}>
            <Input id="event-imageAuthor" className={FIELD} value={form.imageAuthor} maxLength={200} onChange={(e) => set("imageAuthor", e.target.value)} data-testid="input-event-photographer" />
          </Field>
          <Field id="event-imageLicense" label={COPY.license} issue={creditFor("imageLicense")}>
            <Input id="event-imageLicense" className={FIELD} value={form.imageLicense} maxLength={200} onChange={(e) => set("imageLicense", e.target.value)} data-testid="input-event-license" />
          </Field>
          <Field id="event-imageSource" label={COPY.source} issue={creditFor("imageSource")}>
            <Input id="event-imageSource" className={FIELD} value={form.imageSource} maxLength={200} onChange={(e) => set("imageSource", e.target.value)} data-testid="input-event-source" />
          </Field>
        </div>
        <p className={HINT}>{COPY.coverRule}</p>
      </Section>

      <Section title={COPY.verify} testId="section-event-verify">
        <div id="event-verify" tabIndex={-1} className="flex flex-wrap gap-2" role="radiogroup" aria-label={COPY.verify}>
          {([["link", COPY.verifyLink], ["note", COPY.verifyNote]] as const).map(([value, label]) => (
            <label key={value} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-[14px] ${form.verifyKind === value ? "border-[#1E3A5F] bg-[#EEF2F7] font-semibold" : "border-[#C9C8BF] bg-white"}`}>
              <input type="radio" name="event-verify-kind" className="h-4 w-4" checked={form.verifyKind === value} onChange={() => set("verifyKind", value)} data-testid={`radio-verify-${value}`} />
              <span>{label}</span>
            </label>
          ))}
        </div>
        {issueFor("verify") ? <p className="text-[12px] font-medium text-[#B42318]" data-testid="issue-event-verify">{issueFor("verify")}</p> : null}
        {form.verifyKind === "link" ? (
          <Field id="event-verifyUrl" label={COPY.organizerLink} hint={COPY.organizerHint} issue={issueFor("verifyUrl")}>
            <Input id="event-verifyUrl" className={FIELD} value={form.verifyUrl} maxLength={2000} onChange={(e) => set("verifyUrl", e.target.value)} data-testid="input-event-verify-url" />
          </Field>
        ) : null}
        <Field id="event-verifyNote" label={form.verifyKind === "note" ? COPY.howYouKnow : COPY.anythingElse} hint={COPY.teamOnly}>
          <Textarea id="event-verifyNote" className="min-h-[72px] w-full rounded-lg border border-[#C9C8BF] bg-white px-3 py-2 text-[14px]" value={form.verifyNote} maxLength={2000} onChange={(e) => set("verifyNote", e.target.value)} data-testid="input-event-verify-note" />
        </Field>
      </Section>

      {shown.length > 0 ? (
        <ul className="space-y-1.5 rounded-lg border border-[#F1B5AE] bg-[#FEF3F2] p-3" data-testid="list-event-issues">
          {shown.map((issue, i) => (
            <li key={`${issue.field}-${i}`} className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[#7A271A]">
              <span>{issue.message}</span>
              {issue.field !== "form" ? (
                <button type="button" className="min-h-11 rounded-md px-2 text-[13px] font-semibold underline" onClick={() => goTo(issue.field)} data-testid={`button-go-to-${issue.field}`}>
                  {COPY.goToField}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <p className={`${HINT} mt-0`}>{COPY.afterSend}</p>
        <Button type="submit" className="h-11 shrink-0 bg-[#1E3A5F] px-5 text-white hover:bg-[#16304F]" disabled={save.isPending} data-testid="button-event-send">
          {COPY.send}
        </Button>
      </div>
    </form>
  );
}
