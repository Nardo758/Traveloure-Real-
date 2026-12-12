/**
 * "My submitted events" (board-expert-local-events, view 2).
 *
 * Every state is the server's: the pill is `displayStatus` (Ended is worked out from the end time there), and Edit and
 * Withdraw are drawn only when the server says the event can still change. Our team's message shows only while the
 * event is sent back. Reviewer notes are never in this read.
 */
import React from "react";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { EVENT_COPY } from "@shared/expert-local-events";
import { eventStatusText, eventWhenLine, LOCAL_EVENT_COPY as COPY, type MyEventView } from "@/lib/local-event-form";
import { MY_EVENTS_KEY } from "./local-event-form";

const PILL: Record<MyEventView["displayStatus"], string> = {
  in_review: "border-[#E3C77A] bg-[#FFF8E1] text-[#6B4E00]",
  live: "border-[#9CCBB1] bg-[#EAF6EF] text-[#14532D]",
  sent_back: "border-[#F1B5AE] bg-[#FEF3F2] text-[#7A271A]",
  ended: "border-[#DAD9D1] bg-[#F4F1E9] text-[#5F5F58]",
  withdrawn: "border-[#DAD9D1] bg-white text-[#5F5F58]",
};

export function LocalEventCard({ event, onEdit }: { event: MyEventView; onEdit: (e: MyEventView) => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const status = eventStatusText(event);
  const withdraw = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/expert/local-events/${event.id}/withdraw`, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: "{}" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(String(json?.message ?? `Failed (${res.status})`));
      return json;
    },
    onSuccess: () => { setAsking(false); qc.invalidateQueries({ queryKey: MY_EVENTS_KEY }); toast({ title: EVENT_COPY.withdrawn }); },
    onError: (e: Error) => toast({ title: e.message, variant: "destructive" }),
  });
  const sentBack = event.displayStatus === "sent_back";

  return (
    <article className="rounded-xl border border-[#DAD9D1] bg-white p-4" data-testid={`card-my-event-${event.id}`} data-status={event.displayStatus}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="break-words text-[16px] font-semibold text-[#1A1A18]">{event.title}</h3>
          <p className="mt-0.5 break-words text-[13px] text-[#5F5F58]">
            {eventWhenLine(event)}{" · "}{event.venue}{event.priceLine ? <>{" · "}{event.priceLine}</> : null}
          </p>
        </div>
        <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[12px] font-semibold ${PILL[event.displayStatus]}`} data-testid={`pill-my-event-${event.id}`}>
          {status.pill}
        </span>
      </div>
      {status.line ? <p className="mt-2 text-[13px] text-[#1A1A18]" data-testid={`text-my-event-status-${event.id}`}>{status.line}</p> : null}
      {event.editWaiting ? (
        <p className="mt-2 rounded-lg border border-[#B7D3C4] bg-[#EEF6F1] px-3 py-2 text-[13px] leading-snug text-[#1A1A18]" data-testid={`note-edit-waiting-${event.id}`}>
          {EVENT_COPY.editWaiting}
        </p>
      ) : null}
      {sentBack && event.teamMessage ? (
        <div className="mt-2 rounded-lg border border-[#F1B5AE] bg-[#FEF3F2] px-3 py-2" data-testid={`note-team-message-${event.id}`}>
          <p className="text-[12px] font-semibold text-[#7A271A]">{COPY.teamMessage}</p>
          <p className="mt-0.5 whitespace-pre-line break-words text-[13px] text-[#1A1A18]">{event.teamMessage}</p>
        </div>
      ) : null}

      {asking ? (
        <div className="mt-3 rounded-lg border border-[#DAD9D1] bg-[#F4F1E9] p-3" data-testid={`ask-withdraw-${event.id}`}>
          <p className="text-[13px] text-[#1A1A18]">{COPY.withdrawAsk}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" className="h-11 bg-[#B42318] text-white hover:bg-[#912018]" disabled={withdraw.isPending} onClick={() => withdraw.mutate()} data-testid={`button-withdraw-yes-${event.id}`}>{COPY.withdrawYes}</Button>
            <Button type="button" variant="outline" className="h-11" onClick={() => setAsking(false)} data-testid={`button-withdraw-keep-${event.id}`}>{COPY.keep}</Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {event.canEdit ? (
            <Button type="button" variant={sentBack ? "default" : "outline"} className={`h-11 ${sentBack ? "bg-[#1E3A5F] text-white hover:bg-[#16304F]" : ""}`} onClick={() => onEdit(event)} data-testid={`button-edit-event-${event.id}`}>
              {sentBack ? COPY.fixAndSend : COPY.edit}
            </Button>
          ) : null}
          {event.canWithdraw ? (
            <Button type="button" variant="outline" className="h-11" onClick={() => setAsking(true)} data-testid={`button-withdraw-event-${event.id}`}>{COPY.withdraw}</Button>
          ) : null}
          {event.displayStatus === "live" ? (
            <a href={`/events/${encodeURIComponent(event.id)}`} className="inline-flex h-11 items-center rounded-md px-3 text-[14px] font-semibold text-[#1E3A5F] underline" data-testid={`link-view-on-feed-${event.id}`}>
              {COPY.viewOnFeed}
            </a>
          ) : null}
        </div>
      )}
    </article>
  );
}

export function LocalEventList({ onEdit }: { onEdit: (e: MyEventView) => void }) {
  const { data, isLoading, isError } = useQuery<{ events: MyEventView[] }>({ queryKey: MY_EVENTS_KEY });
  if (isLoading) return <Skeleton className="h-32 w-full" />;
  if (isError) return <p className="text-[13px] text-[#7A271A]">Failed to load your events</p>;
  const events = data?.events ?? [];
  if (events.length === 0) return <p className="rounded-xl border border-dashed border-[#C9C8BF] bg-white p-6 text-center text-[14px] text-[#5F5F58]" data-testid="text-no-events">{COPY.none}</p>;
  return (
    <div className="space-y-3" data-testid="list-my-events">
      {events.map((e) => <LocalEventCard key={e.id} event={e} onEdit={onEdit} />)}
    </div>
  );
}
