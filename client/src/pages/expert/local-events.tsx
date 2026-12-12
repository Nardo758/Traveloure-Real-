/**
 * Local events: the expert's own page. "My submitted events" with "Post a local event" above it; the form opens in
 * place for a new event or an edit. Posting is open only in the cities the server says this expert is approved for.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExpertLayout } from "@/components/expert/expert-layout";
import { Button } from "@/components/ui/button";
import { EVENT_COPY } from "@shared/expert-local-events";
import { LocalEventForm, MY_EVENT_CITIES_KEY, type EventCityOption } from "@/components/expert/local-event-form";
import { LocalEventList } from "@/components/expert/local-event-list";
import { LOCAL_EVENT_COPY as COPY, type MyEventView } from "@/lib/local-event-form";

export function LocalEventsBoard({ tiles = true }: { tiles?: boolean }) {
  const { data } = useQuery<{ cities: EventCityOption[]; weeklyCap: number; sentThisWeek: number }>({ queryKey: MY_EVENT_CITIES_KEY });
  const [open, setOpen] = useState<"new" | MyEventView | null>(null);
  const cities = data?.cities ?? [];

  if (open) {
    return (
      <LocalEventForm
        key={open === "new" ? "new" : open.id}
        cities={cities}
        sentThisWeek={data?.sentThisWeek ?? 0}
        editing={open === "new" ? null : open}
        tiles={tiles}
        onDone={() => setOpen(null)}
        onCancel={() => setOpen(null)}
      />
    );
  }
  return (
    <div className="space-y-4" data-testid="local-events-board">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-semibold text-foreground">{COPY.myEvents}</h1>
        {cities.length > 0 ? (
          <Button type="button" className="h-11 bg-[color:var(--earn-navy)] px-4 text-white hover:opacity-90" onClick={() => setOpen("new")} data-testid="button-post-event">{COPY.post}</Button>
        ) : null}
      </div>
      <p className="text-[13px] leading-snug text-muted-foreground">{data && cities.length === 0 ? EVENT_COPY.notApproved : EVENT_COPY.statusNote}</p>
      <LocalEventList onEdit={(e) => setOpen(e)} />
    </div>
  );
}

export default function ExpertLocalEvents() {
  return (
    <ExpertLayout>
      <div className="mx-auto w-full max-w-[860px] p-4 md:p-6">
        <LocalEventsBoard />
      </div>
    </ExpertLayout>
  );
}
