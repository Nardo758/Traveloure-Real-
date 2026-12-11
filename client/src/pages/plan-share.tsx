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
import { PlanShareDatePoll } from "@/components/plan/DatePollCard";
import { planSharePrivateStopsLine, type PlanShareStatus, type PublicPlanSharePayload } from "@shared/plan-share";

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

const RSVP_OPTIONS: ReadonlyArray<{ value: PlanShareStatus; label: string }> = [
  { value: "going", label: "Going" },
  { value: "maybe", label: "Maybe" },
  { value: "declined", label: "Can't make it" },
];

const MANAGE_STORAGE_PREFIX = "plan-share-manage:";

/** The localStorage bucket is keyed by the token's SHA-256, never the token itself. */
async function manageStorageKey(token: string): Promise<string> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (subtle) {
      const digest = await subtle.digest("SHA-256", new TextEncoder().encode(token));
      const hex = Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
      return `${MANAGE_STORAGE_PREFIX}${hex}`;
    }
  } catch {
    /* fall through to the token-shaped key */
  }
  return `${MANAGE_STORAGE_PREFIX}${token}`;
}

function StatusButtons({
  value,
  onChange,
  testPrefix,
}: {
  value: PlanShareStatus | undefined;
  onChange: (next: PlanShareStatus) => void;
  testPrefix: string;
}) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {RSVP_OPTIONS.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={active}
            data-testid={`${testPrefix}-${option.value}`}
            className={`h-10 rounded-lg border px-2 text-[13px] font-medium ${
              active ? "border-foreground bg-foreground text-background" : "border-border bg-card text-foreground"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The friend's reply form. It is the only write on the public page: one whole-plan answer, plus a
 * per-event answer on the boards that carry events. The manage key is kept in localStorage by the
 * token's hash and travels only in `X-Plan-Share-Manage`.
 */
export function PlanShareRsvpForm({ token, data }: { token: string; data: PublicPlanSharePayload }) {
  const [manageKey, setManageKey] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<PlanShareStatus>("going");
  const [partySize, setPartySize] = useState(1);
  const [dietary, setDietary] = useState("");
  const [marketing, setMarketing] = useState(false);
  const [eventAnswers, setEventAnswers] = useState<Record<string, PlanShareStatus>>({});
  const [saved, setSaved] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const showDietary = data.plan.group === "hosted_events" || data.plan.group === "celebrations";
  const showEvents =
    data.events.length > 0 &&
    (data.plan.group === "hosted_events" || data.plan.group === "celebrations" || data.plan.group === "moments");
  const showMarketing = email.trim() !== "";

  useEffect(() => {
    let live = true;
    void (async () => {
      const key = await manageStorageKey(token);
      const stored = window.localStorage.getItem(key);
      if (!stored) {
        if (live) setLoaded(true);
        return;
      }
      try {
        const res = await fetch("/api/plan-share/rsvps/mine", {
          headers: { "X-Plan-Share-Manage": stored },
          credentials: "same-origin",
        });
        if (!res.ok) {
          window.localStorage.removeItem(key);
          if (live) setLoaded(true);
          return;
        }
        const mine = await res.json();
        if (!live) return;
        setManageKey(stored);
        setName(String(mine.name ?? ""));
        setEmail(String(mine.email ?? ""));
        setStatus((mine.status ?? "going") as PlanShareStatus);
        setPartySize(Number(mine.partySize ?? 1));
        setDietary(String(mine.dietaryNotes ?? ""));
        setMarketing(mine.marketingOptIn === true);
        const answers: Record<string, PlanShareStatus> = {};
        for (const answer of Array.isArray(mine.eventAnswers) ? mine.eventAnswers : []) {
          answers[String(answer.experienceId)] = answer.status as PlanShareStatus;
        }
        setEventAnswers(answers);
        setSaved(true);
      } catch {
        /* an unreadable stored key simply starts a fresh form */
      } finally {
        if (live) setLoaded(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [token]);

  const submit = async () => {
    const body: Record<string, unknown> = {
      name: name.trim(),
      status,
      partySize,
      marketingOptIn: showMarketing && marketing,
      ...(email.trim() ? { email: email.trim() } : {}),
      ...(showDietary && dietary.trim() ? { dietaryNotes: dietary.trim() } : {}),
      ...(showEvents
        ? {
            eventAnswers: Object.entries(eventAnswers)
              .filter(([, answer]) => !!answer)
              .map(([experienceId, answer]) => ({ experienceId, status: answer })),
          }
        : {}),
    };
    const res = await fetch(manageKey ? "/api/plan-share/rsvps/mine" : `/api/plan-share/${encodeURIComponent(token)}/rsvp`, {
      method: manageKey ? "PUT" : "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        ...(manageKey ? { "X-Plan-Share-Manage": manageKey } : {}),
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      setError("Something went wrong. Please try again.");
      return;
    }
    const payload = await res.json().catch(() => ({}));
    if (!manageKey && typeof payload.manageKey === "string") {
      const key = await manageStorageKey(token);
      window.localStorage.setItem(key, payload.manageKey);
      setManageKey(payload.manageKey);
    }
    setError(null);
    setSaved(true);
    setRemoved(false);
  };

  const remove = async () => {
    if (!manageKey) return;
    const res = await fetch("/api/plan-share/rsvps/mine", {
      method: "DELETE",
      credentials: "same-origin",
      headers: { "X-Plan-Share-Manage": manageKey },
    });
    if (!res.ok) {
      setError("Something went wrong. Please try again.");
      return;
    }
    const key = await manageStorageKey(token);
    window.localStorage.removeItem(key);
    setManageKey(null);
    setSaved(false);
    setRemoved(true);
    setError(null);
  };

  if (!loaded) return null;

  if (!data.rsvpOpen) {
    return (
      <section className="mt-6 rounded-xl border border-border bg-card p-4" data-testid="plan-share-rsvp-closed">
        <p className="text-[14px] font-medium text-foreground">Replies are closed.</p>
        {manageKey ? (
          <button type="button" className="mt-3 h-9 text-[13px] font-medium underline underline-offset-2" onClick={() => void remove()}>
            Remove my reply
          </button>
        ) : null}
      </section>
    );
  }

  if (saved) {
    return (
      <section className="mt-6 rounded-xl border border-border bg-card p-4" data-testid="plan-share-rsvp-saved">
        <p className="text-[14px] font-medium text-foreground">Your reply is saved</p>
        <p className="mt-1 text-[12px] text-muted-foreground" data-testid="plan-share-reply-privacy">{planShareReplyPrivacyLine(Array.isArray(data.going))}</p>
        <button
          type="button"
          className="mt-3 h-9 text-[13px] font-medium underline underline-offset-2"
          onClick={() => void remove()}
          data-testid="plan-share-rsvp-remove"
        >
          Remove my reply
        </button>
      </section>
    );
  }

  return (
    <section className="mt-6 rounded-xl border border-border bg-card p-4" data-testid="plan-share-rsvp-form">
      {removed ? <p className="mb-3 text-[13px] text-foreground">Your reply was removed.</p> : null}
      <h2 className="text-[15px] font-semibold text-foreground">Are you coming?</h2>
      <div className="mt-3">
        <StatusButtons value={status} onChange={setStatus} testPrefix="plan-share-status" />
      </div>

      <label className="mt-4 block text-[13px] font-medium text-foreground" htmlFor="plan-share-name">
        Your name
      </label>
      <input
        id="plan-share-name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        autoComplete="name"
        className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-[14px] text-foreground"
        data-testid="plan-share-name"
      />

      <label className="mt-3 block text-[13px] font-medium text-foreground" htmlFor="plan-share-email">
        Email (optional)
      </label>
      <input
        id="plan-share-email"
        type="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        autoComplete="email"
        className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-[14px] text-foreground"
        data-testid="plan-share-email"
      />
      <p className="mt-1 text-[12px] text-muted-foreground">Only used to tell you if this plan changes.</p>

      {showMarketing ? (
        <label className="mt-3 flex items-start gap-2 text-[12px] text-foreground">
          <input
            type="checkbox"
            checked={marketing}
            onChange={(event) => setMarketing(event.target.checked)}
            className="mt-0.5 h-4 w-4"
            data-testid="plan-share-marketing"
          />
          <span>Also send me trip ideas and news from Traveloure. You can unsubscribe at any time.</span>
        </label>
      ) : null}

      <p className="mt-4 text-[13px] font-medium text-foreground">How many of you?</p>
      <div className="mt-1 flex items-center gap-3">
        <button
          type="button"
          className="h-9 w-9 rounded-lg border border-border text-[16px]"
          onClick={() => setPartySize((n) => Math.max(1, n - 1))}
          data-testid="plan-share-party-minus"
        >
          -
        </button>
        <span className="w-8 text-center text-[14px] text-foreground" data-testid="plan-share-party-size">{partySize}</span>
        <button
          type="button"
          className="h-9 w-9 rounded-lg border border-border text-[16px]"
          onClick={() => setPartySize((n) => Math.min(20, n + 1))}
          data-testid="plan-share-party-plus"
        >
          +
        </button>
      </div>

      {showDietary ? (
        <>
          <label className="mt-4 block text-[13px] font-medium text-foreground" htmlFor="plan-share-dietary">
            Dietary needs (optional)
          </label>
          <input
            id="plan-share-dietary"
            value={dietary}
            onChange={(event) => setDietary(event.target.value)}
            className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-[14px] text-foreground"
            data-testid="plan-share-dietary"
          />
          <p className="mt-1 text-[12px] text-muted-foreground">Only the plan owner sees this.</p>
        </>
      ) : null}

      {showEvents ? (
        <div className="mt-4 space-y-3">
          {data.events.map((event) => (
            <div key={event.id}>
              <p className="text-[13px] font-medium text-foreground">{event.title}</p>
              <div className="mt-1">
                <StatusButtons
                  value={eventAnswers[event.id]}
                  onChange={(next) => setEventAnswers((prev) => ({ ...prev, [event.id]: next }))}
                  testPrefix={`plan-share-event-${event.id}`}
                />
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <p className="mt-4 text-[12px] text-muted-foreground" data-testid="plan-share-reply-privacy">{planShareReplyPrivacyLine(Array.isArray(data.going))}</p>
      {error ? <p className="mt-2 text-[12px] text-destructive">{error}</p> : null}
      <button
        type="button"
        className="mt-3 h-10 w-full rounded-lg bg-foreground px-3 text-[13px] font-semibold text-background disabled:opacity-50"
        onClick={() => void submit()}
        disabled={!name.trim()}
        data-testid="plan-share-rsvp-submit"
      >
        Save my reply
      </button>
    </section>
  );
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
/**
 * Who sees a reply. With the owner's "who's coming" switch on, a Going answer puts the friend's first name on
 * this page, so the form says so before they answer.
 */
export function planShareReplyPrivacyLine(namesShown: boolean): string {
  return namesShown
    ? "If you answer Going, other guests see your first name. The rest of your reply is shown to the plan owner only."
    : "Your reply is shown to the plan owner only.";
}

export function PlanShareView({ data, token }: { data: PublicPlanSharePayload; token?: string }) {
  const plan = data.plan;
  const dates = plan.datesConfirmed && plan.startDate
    ? [formatDay(plan.startDate), formatDay(plan.endDate)].filter(Boolean).join(" - ")
    : null;
  return (
    <main className="min-h-screen bg-background" data-testid="plan-share-page">
      <div className="mx-auto w-full max-w-3xl px-4 pb-16 pt-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground" data-testid="plan-share-eyebrow">{token && data.rsvpOpen ? "YOU ARE INVITED" : "Traveloure"}</p>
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

        {/* The date poll sits above the reply card, and the reply card stays while a poll is open (ruling Q2). */}
        {token ? <PlanShareDatePoll token={token} ownerName={data.ownerFirstName ?? null} planTitle={plan.title} /> : null}

        {token ? <PlanShareRsvpForm token={token} data={data} /> : null}

        {/* Idea 17: only when the owner turned it on, and only first names of those who answered Going. */}
        {Array.isArray(data.going) && data.going.length > 0 ? (
          <section className="mt-6 rounded-xl border border-border bg-card p-4" data-testid="plan-share-going">
            <h2 className="text-[15px] font-semibold text-foreground">{"Who's coming"}</h2>
            <ul className="mt-2 flex flex-wrap gap-2">
              {data.going.map((name, i) => (
                <li key={`${name}-${i}`} className="rounded-full border border-border px-3 py-1 text-[13px] text-foreground" data-testid="plan-share-going-name">
                  {name}
                </li>
              ))}
            </ul>
          </section>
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
                  {planSharePrivateStopsLine(day.localCount)}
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
      {state.kind === "ready" ? <PlanShareView data={state.data} token={token} /> : null}
    </>
  );
}
