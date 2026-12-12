/**
 * Admin: local events to verify. One panel per event our team has not decided yet (new events and edits to live
 * ones), oldest first. Each panel reads the server's own card for that event.
 */
import { useQuery } from "@tanstack/react-query";
import { AdminLayout } from "@/components/admin-layout";
import { Skeleton } from "@/components/ui/skeleton";
import { EVENT_QUEUE_KEY, LocalEventReviewPanel } from "@/components/admin/local-event-review-panel";
import { EVENT_REVIEW_COPY as COPY, waitingLine } from "@/lib/local-event-review";

export function LocalEventQueue() {
  const { data, isLoading } = useQuery<{ events: Array<{ id: string }> }>({ queryKey: EVENT_QUEUE_KEY });
  const events = data?.events ?? [];
  return (
    <div className="space-y-4" data-testid="local-event-queue">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-[22px] font-semibold text-foreground">{COPY.heading}</h1>
        <span className="text-[13px] font-semibold text-muted-foreground" data-testid="text-events-waiting">{waitingLine(events.length)}</span>
      </div>
      {isLoading ? <Skeleton className="h-40 w-full" /> : null}
      {events.map((e) => (
        <div key={e.id} className="rounded-xl border border-border bg-card p-4">
          <LocalEventReviewPanel id={e.id} onDone={() => {}} />
        </div>
      ))}
    </div>
  );
}

export default function AdminLocalEvents() {
  return (
    <AdminLayout>
      <div className="mx-auto w-full max-w-[820px] p-4 md:p-6">
        <LocalEventQueue />
      </div>
    </AdminLayout>
  );
}
