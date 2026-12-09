/**
 * The PUBLIC plan page, `/plan-share/:token` (ledger `2026-12-08-plan-share-rsvp`, Batch 1 item A3).
 *
 * Read-only by design: no prices, no owner contact details, no street address, no RSVP yet (Batch 2).
 * Non-public stops are COUNTED, never named, using the server's per-day `localCount` (FD-4).
 * Every string below is an UNAPPROVED wording proposal in
 * `deepseek-rebuild-pack/plan-share/WORDING-PROPOSALS.md`; none may be treated as approved copy.
 */
import { useEffect, useState } from "react";
import { useParams } from "wouter";
import { CalendarDays, Lock, MapPin } from "lucide-react";
import { SEOHead } from "@/components/seo-head";
import type { PublicPlanSharePayload } from "@shared/plan-share";

type ViewState =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "ready"; data: PublicPlanSharePayload };

function formatDay(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

/** Loading is a silent skeleton: the proposed copy list has no loading sentence, so none is invented. */
export function PlanShareLoading() {
  return (
    <div className="min-h-screen bg-background" data-testid="plan-share-loading" aria-busy="true">
      <div className="mx-auto w-full max-w-3xl px-4 py-8">
        <div className="h-7 w-2/3 animate-pulse rounded bg-muted" />
        <div className="mt-3 h-4 w-1/3 animate-pulse rounded bg-muted" />
        <div className="mt-8 space-y-4">
          <div className="h-24 animate-pulse rounded-xl bg-muted" />
          <div className="h-24 animate-pulse rounded-xl bg-muted" />
        </div>
      </div>
    </div>
  );
}

/** The one refusal. Unknown, off, reset-away, expired, hidden, authoring and guest plans all land here. */
export function PlanShareUnavailable() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4" data-testid="plan-share-unavailable">
      <div className="max-w-sm text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-muted">
          <Lock className="h-6 w-6 text-muted-foreground" />
        </div>
        <h1 className="mt-4 text-lg font-semibold text-foreground">{"This link isn't available."}</h1>
      </div>
    </main>
  );
}

/** The read-only plan. Pure props, so the client test can render it without a network or a router. */
export function PlanShareView({ data }: { data: PublicPlanSharePayload }) {
  const plan = data.plan;
  const dates = plan.datesConfirmed && plan.startDate
    ? [formatDay(plan.startDate), formatDay(plan.endDate)].filter(Boolean).join(" - ")
    : null;
  return (
    <main className="min-h-screen bg-background" data-testid="plan-share-page">
      <div className="mx-auto w-full max-w-3xl px-4 pb-16 pt-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Traveloure</p>
        <h1 className="mt-2 text-[26px] font-bold leading-tight text-foreground sm:text-[34px]" data-testid="plan-share-title">
          {plan.title}
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
          {plan.destinationCity ? (
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5" />
              {plan.destinationCity}
            </span>
          ) : null}
          {dates ? (
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="h-3.5 w-3.5" />
              {dates}
            </span>
          ) : null}
        </div>
        {data.ownerFirstName ? (
          <p className="mt-3 text-[13px] text-foreground" data-testid="plan-share-byline">
            Shared by {data.ownerFirstName}
          </p>
        ) : null}

        {data.events.length ? (
          <section className="mt-6 space-y-2">
            {data.events.map((event) => (
              <article key={event.id} className="rounded-xl border border-border bg-card p-4" data-testid="plan-share-event">
                <p className="text-[15px] font-semibold text-foreground">{event.title}</p>
                <p className="mt-1 text-[13px] text-muted-foreground">
                  {[formatDay(event.date), event.startTime, event.venueName].filter(Boolean).join(" \u00b7 ")}
                </p>
              </article>
            ))}
          </section>
        ) : null}

        <div className="mt-6 space-y-4">
          {data.days.map((day) => (
            <section key={day.dayNumber} className="rounded-xl border border-border bg-card p-4" data-testid="plan-share-day">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-[13px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">{day.label}</h2>
                {day.date ? (
                  <p className="text-[12px] text-muted-foreground">{formatDay(day.date)}</p>
                ) : null}
              </div>
              {day.items.length ? (
                <ul className="mt-3 divide-y divide-border">
                  {day.items.map((item) => (
                    <li key={item.id} className="flex gap-3 py-2.5" data-testid="plan-share-item">
                      {item.startTime ? <span className="w-16 shrink-0 text-[13px] text-muted-foreground">{item.startTime}</span> : null}
                      <div className="min-w-0">
                        <p className="text-[15px] font-medium text-foreground">{item.title}</p>
                        {item.locationName ? <p className="mt-0.5 text-[13px] text-muted-foreground">{item.locationName}</p> : null}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
              {typeof day.localCount === "number" && day.localCount > 0 ? (
                <p className="mt-2 text-[13px] text-muted-foreground" data-testid="plan-share-private">
                  {day.localCount} stops are private and not shown.
                </p>
              ) : null}
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}

/** The page: fetches the public payload by token. 404 and every other refusal share one screen. */
export default function PlanSharePage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? "";
  const [state, setState] = useState<ViewState>({ kind: "loading" });

  useEffect(() => {
    let live = true;
    setState({ kind: "loading" });
    fetch(`/api/plan-share/${encodeURIComponent(token)}`, { credentials: "same-origin" })
      .then(async (res) => {
        if (!live) return;
        if (res.status === 404) {
          setState({ kind: "unavailable" });
          return;
        }
        if (!res.ok) {
          setState({ kind: "unavailable" });
          return;
        }
        const data = (await res.json()) as PublicPlanSharePayload;
        setState({ kind: "ready", data });
      })
      .catch(() => {
        if (live) setState({ kind: "unavailable" });
      });
    return () => {
      live = false;
    };
  }, [token]);

  return (
    <>
      <SEOHead title="Share this plan" noindex />
      {state.kind === "loading" ? <PlanShareLoading /> : null}
      {state.kind === "unavailable" ? <PlanShareUnavailable /> : null}
      {state.kind === "ready" ? <PlanShareView data={state.data} /> : null}
    </>
  );
}
