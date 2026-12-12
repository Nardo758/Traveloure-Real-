/**
 * Admin verification of one local event (board-expert-local-events, view 3), on the ready-made review panel's pattern.
 *
 * Everything shown is the server's own read: the event as sent, how to verify it, and the automated checks the Approve
 * gate runs again. Reviewer notes are our team's and go to no expert read. Approve needs the tick and no Missing
 * check. Send back carries the message to the expert. An edit to a live event is flagged, and the live version stays
 * on the feed until the edit is approved.
 */
import React from "react";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { EVENT_COPY, eventPriceLine, type EventCheckLine } from "@shared/expert-local-events";
import { eventDay, eventWhenLine } from "@/lib/local-event-form";
import { canApproveEvent, canSendBackEvent, changedLabels, CHECK_STATE_LABEL, EVENT_REVIEW_COPY as COPY, postedByLine } from "@/lib/local-event-review";

export interface LocalEventReviewCard {
  submission: Record<string, any>;
  authorName: string;
  awaitsReview: boolean;
  isLiveEdit: boolean;
  checks: EventCheckLine[];
  changed: string[];
  timeZone: string;
}

export const EVENT_QUEUE_KEY = ["/api/admin/local-events/queue"] as const;
export const eventReviewKey = (id: string) => [`/api/admin/local-events/${id}`] as const;

const CHECK_TONE: Record<EventCheckLine["state"], string> = {
  met: "border-[#9CCBB1] bg-[#EAF6EF] text-[#14532D]",
  check: "border-[#E3C77A] bg-[#FFF8E1] text-[#6B4E00]",
  missing: "border-[#F1B5AE] bg-[#FEF3F2] text-[#7A271A]",
};

async function send(method: string, url: string, body: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(String(json?.message ?? `Failed (${res.status})`));
  return json;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 md:grid-cols-[130px_1fr] md:gap-3">
      <dt className="text-[12px] font-semibold text-[#5F5F58]">{label}</dt>
      <dd className="min-w-0 break-words text-[14px] text-[#1A1A18]">{children}</dd>
    </div>
  );
}

export function LocalEventReviewPanel({ id, onDone }: { id: string; onDone: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data, isLoading, isError } = useQuery<LocalEventReviewCard>({ queryKey: eventReviewKey(id) });
  const [notes, setNotes] = useState("");
  const [message, setMessage] = useState("");
  const [ticked, setTicked] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const storedNotes = data?.submission?.reviewNotes ?? "";
  useEffect(() => { setNotes(storedNotes); }, [storedNotes]);

  const done = (title: string) => {
    qc.invalidateQueries({ queryKey: EVENT_QUEUE_KEY });
    qc.invalidateQueries({ queryKey: eventReviewKey(id) });
    toast({ title });
    onDone();
  };
  const saveNotes = useMutation({
    mutationFn: () => send("PUT", `/api/admin/local-events/${id}/review-notes`, { reviewNotes: notes }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: eventReviewKey(id) }); toast({ title: "Notes saved" }); },
    onError: (e: Error) => toast({ title: "Notes not saved", description: e.message, variant: "destructive" }),
  });
  const approve = useMutation({
    mutationFn: () => send("POST", `/api/admin/local-events/${id}/approve`, { confirmed: true, reviewNotes: notes }),
    onSuccess: (json: any) => done(String(json?.message ?? EVENT_COPY.approved)),
    onError: (e: Error) => setRefusal(e.message),
  });
  const sendBack = useMutation({
    mutationFn: () => send("POST", `/api/admin/local-events/${id}/send-back`, { message: message.trim(), reviewNotes: notes }),
    onSuccess: (json: any) => done(String(json?.message ?? EVENT_COPY.sentBackDone)),
    onError: (e: Error) => setRefusal(e.message),
  });
  const takeOff = useMutation({
    mutationFn: () => send("POST", `/api/admin/local-events/${id}/take-off-feed`, {}),
    onSuccess: () => done(COPY.takeOff),
    onError: (e: Error) => setRefusal(e.message),
  });

  if (isLoading) return <Skeleton className="h-40 w-full" />;
  if (isError || !data) return <p className="text-[13px] text-[#7A271A]">Failed to load the event</p>;

  const s = data.submission;
  const busy = approve.isPending || sendBack.isPending || takeOff.isPending;
  const price = eventPriceLine(s);
  const changed = changedLabels(data.changed);
  const approveOn = canApproveEvent({ ticked, checks: data.checks, awaitsReview: data.awaitsReview });
  const sendBackOn = canSendBackEvent({ message, awaitsReview: data.awaitsReview });

  return (
    <div className="space-y-4" data-testid={`local-event-review-${id}`} data-live-edit={data.isLiveEdit ? "true" : "false"}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="break-words text-[17px] font-semibold text-[#1A1A18]">{s.title}</h3>
          <p className="mt-0.5 text-[13px] text-[#5F5F58]" data-testid={`text-posted-by-${id}`}>{postedByLine(data.authorName, eventDay(s.submittedAt, s.city))}</p>
        </div>
        <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[12px] font-semibold ${data.isLiveEdit ? "border-[#B7D3C4] bg-[#EEF6F1] text-[#14532D]" : "border-[#DAD9D1] bg-[#F4F1E9] text-[#1A1A18]"}`} data-testid={`pill-review-kind-${id}`}>
          {data.isLiveEdit ? COPY.liveEdit : COPY.newEvent}
        </span>
      </div>

      {data.isLiveEdit && changed.length > 0 ? (
        <p className="rounded-lg border border-[#B7D3C4] bg-[#EEF6F1] px-3 py-2 text-[13px] text-[#1A1A18]" data-testid={`text-what-changed-${id}`}>
          <span className="font-semibold">{COPY.whatChanged}</span>{": "}{changed.join(", ")}
        </p>
      ) : null}

      <dl className="space-y-2 rounded-lg border border-[#DAD9D1] p-3">
        <Row label={COPY.when}>{eventWhenLine({ startsAt: s.startsAt, endsAt: s.endsAt, startTimeKnown: s.startTimeKnown === true, city: s.city })}</Row>
        <Row label={COPY.where}>
          {s.venue}{s.venueAddress ? <>{" · "}{s.venueAddress}</> : null}{" · "}{s.city}
        </Row>
        {price ? <Row label="Price">{price}</Row> : null}
        {s.description ? <Row label={COPY.description}>{s.description}</Row> : null}
      </dl>

      <div className="rounded-lg border border-[#DAD9D1] p-3" data-testid={`block-verify-${id}`}>
        <p className="mb-2 text-[13px] font-semibold text-[#1A1A18]">{COPY.howToVerify}</p>
        <dl className="space-y-2">
          <Row label={COPY.officialLink}>
            {s.verifyKind === "link" && s.verifyUrl ? (
              <>
                <span className="block break-all">{s.verifyUrl}</span>
                <a href={s.verifyUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-11 items-center font-semibold text-[#1E3A5F] underline" data-testid={`link-verify-${id}`}>
                  {COPY.openLink}
                </a>
              </>
            ) : COPY.noneSent}
          </Row>
          <Row label={COPY.expertNote}>{s.verifyNote ? <span className="whitespace-pre-line">{s.verifyNote}</span> : COPY.noneSent}</Row>
        </dl>
      </div>

      <div data-testid={`block-checks-${id}`}>
        <p className="mb-2 text-[13px] font-semibold text-[#1A1A18]">{COPY.checks}</p>
        <ul className="space-y-1.5">
          {data.checks.map((line) => (
            <li key={line.key} className="flex items-start gap-2 text-[13px] text-[#1A1A18]" data-testid={`check-${line.key}-${id}`} data-state={line.state}>
              <span className={`mt-px w-[64px] shrink-0 rounded-full border px-2 py-0.5 text-center text-[11px] font-semibold ${CHECK_TONE[line.state]}`}>{CHECK_STATE_LABEL[line.state]}</span>
              <span className="min-w-0 break-words">{line.message}</span>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <label htmlFor={`event-notes-${id}`} className="mb-1 block text-[13px] font-semibold text-[#1A1A18]">{COPY.notes}</label>
        <Textarea id={`event-notes-${id}`} className="min-h-[72px] w-full rounded-lg border border-[#C9C8BF] bg-white px-3 py-2 text-[14px]" value={notes} maxLength={4000} onChange={(e) => setNotes(e.target.value)} data-testid={`input-review-notes-${id}`} />
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12px] text-[#5F5F58]">{COPY.notesHint}</p>
          <Button type="button" variant="outline" className="h-11" disabled={saveNotes.isPending || notes === storedNotes} onClick={() => saveNotes.mutate()} data-testid={`button-save-notes-${id}`}>Save notes</Button>
        </div>
      </div>

      <div>
        <label htmlFor={`event-message-${id}`} className="mb-1 block text-[13px] font-semibold text-[#1A1A18]">{COPY.message}</label>
        <Textarea id={`event-message-${id}`} className="min-h-[72px] w-full rounded-lg border border-[#C9C8BF] bg-white px-3 py-2 text-[14px]" value={message} maxLength={2000} onChange={(e) => { setMessage(e.target.value); setRefusal(null); }} data-testid={`input-team-message-${id}`} />
      </div>

      <label className="flex min-h-11 items-center gap-2.5 text-[14px] font-medium text-[#1A1A18]">
        <input type="checkbox" className="h-5 w-5 shrink-0" checked={ticked} onChange={(e) => { setTicked(e.target.checked); setRefusal(null); }} data-testid={`check-i-checked-${id}`} />
        <span>{COPY.tick}</span>
      </label>

      {refusal ? <p className="rounded-lg border border-[#F1B5AE] bg-[#FEF3F2] px-3 py-2 text-[13px] text-[#7A271A]" data-testid={`text-refusal-${id}`}>{refusal}</p> : null}

      <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
        <Button type="button" className="h-11 bg-[#1E3A5F] px-4 text-white hover:bg-[#16304F]" disabled={busy || !approveOn} onClick={() => approve.mutate()} data-testid={`button-approve-event-${id}`}>
          {data.isLiveEdit ? COPY.approveEdit : COPY.approve}
        </Button>
        <Button type="button" variant="outline" className="h-11" disabled={busy || !sendBackOn} onClick={() => sendBack.mutate()} data-testid={`button-send-back-event-${id}`}>{COPY.sendBack}</Button>
        {s.status === "live" ? (
          <Button type="button" variant="outline" className="h-11 border-[#F1B5AE] text-[#7A271A]" disabled={busy} onClick={() => takeOff.mutate()} data-testid={`button-take-off-feed-${id}`}>{COPY.takeOff}</Button>
        ) : null}
      </div>
      <p className="text-[12px] leading-snug text-[#5F5F58]">{EVENT_COPY.approveNeeds}</p>
    </div>
  );
}
