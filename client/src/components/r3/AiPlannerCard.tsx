/**
 * The one adaptive AI button and its pre-pay preview card (Leon, Dec 11 2026; board section 2).
 *
 * It sits where the Optimize card sits. The button's words follow the plan's state; pressing it opens the preview in
 * place, and nothing is charged by opening it. Every number is the server's (the preview endpoint). The Pay action
 * starts the paid run (POST /api/trips/:tripId/ai-planner/run): a payment sheet when the server asks for one, then
 * "What changed" with a 10 second Undo. All four levels run here, Optimize included.
 *
 * Hidden for anyone but the owner, in waitlist mode, and on a bought ready-made plan (the server answers 409 and the
 * card draws nothing).
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiRequest } from "@/lib/queryClient";
import { aiTaskCheckoutHeading } from "@/lib/checkout-headings";
import { useSignupMode } from "@/lib/signup-mode";
import {
  AI_PLANNER_COPY,
  AI_PLANNER_QUERY,
  aiPlannerButtonLabel,
  aiPlannerCardModel,
  aiPlannerPayLabel,
  aiPlannerPaymentLine,
  aiPlannerShown,
  anchorChips,
  asksToOpenAiPlanner,
  undoBar,
  whatChangedModel,
  type AiPlannerPreview,
  type AiPlannerRunResult,
} from "@/lib/ai-planner";
import { BOARD_BORDER, BOARD_CTA, BOARD_FILL, BOARD_INK, BOARD_SLATE, BOARD_TEXT } from "@/components/r3/tokens";

export function AiPlannerCardView({
  preview,
  city,
  open,
  onOpen,
  onClose,
  onPay,
  expertHref = "/experts",
  busy = false,
  error = null,
  areas,
  onArea,
  areaBusy = false,
  headless = false,
}: {
  preview: AiPlannerPreview;
  city?: string | null;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  /** Starts the run. Absent: the Pay action is drawn switched off and charges nothing. */
  onPay?: (preview: AiPlannerPreview) => void;
  expertHref?: string;
  /** A run is in flight: the Pay action is off and says so. */
  busy?: boolean;
  /** Why the last press did not run, in the server's words. */
  error?: string | null;
  /** The plan's city's neighborhoods, for "An area". Absent or empty: the picker is not drawn. */
  areas?: ReadonlyArray<{ id: string; name: string }>;
  onArea?: (neighborhoodId: string | null) => void;
  areaBusy?: boolean;
  /** Another control opens this card (the occasion header's button): closed, it draws nothing. */
  headless?: boolean;
}) {
  const label = aiPlannerButtonLabel(preview);
  const model = aiPlannerCardModel(preview, city);
  const pay = aiPlannerPayLabel(preview);
  if (!label || !model) return null;
  if (headless && !open) return null;
  const payOff = !onPay || model.needsDates || !pay || busy;
  const chips = anchorChips(preview);
  const showAreas = !!onArea && !!areas && areas.length > 0 && preview.level !== "optimize";
  return (
    <section className="mt-4 rounded-xl border p-4" style={{ backgroundColor: BOARD_FILL, borderColor: BOARD_BORDER }} data-testid="r3-ai-planner" data-state={preview.state}>
      <div className="flex w-full flex-col items-stretch gap-2 md:flex-row md:items-center">
        <button
          type="button"
          onClick={open ? onClose : onOpen}
          aria-expanded={open}
          className="min-h-11 w-full rounded-lg px-4 py-2 text-center text-[13px] font-semibold text-white md:w-auto"
          style={{ backgroundColor: BOARD_CTA }}
          data-testid="r3-ai-planner-button"
        >
          {label}
        </button>
        <Link
          href={expertHref}
          className="h-11 w-full rounded-lg border bg-card px-4 text-center text-[13px] font-medium leading-[44px] md:w-auto"
          style={{ borderColor: BOARD_BORDER, color: BOARD_INK }}
          data-testid="r3-ai-planner-expert"
        >
          {AI_PLANNER_COPY.expert}
        </Link>
      </div>
      {open ? (
        <div className="mt-4 rounded-lg border bg-card p-4" style={{ borderColor: BOARD_BORDER }} data-testid="r3-ai-planner-preview">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: BOARD_TEXT }}>
            {AI_PLANNER_COPY.cardLabel}
          </p>
          <p className="mt-1 text-[14px] leading-snug" style={{ color: BOARD_INK }} data-testid="r3-ai-planner-summary">
            {model.summary}
          </p>
          <dl className="mt-3 space-y-2">
            {model.rows.map((row) => (
              <div key={row.key} className="md:flex md:gap-4" data-testid={`r3-ai-planner-row-${row.key}`}>
                <dt className="text-[12px] font-semibold md:w-40 md:shrink-0" style={{ color: BOARD_SLATE }}>
                  {row.label}
                </dt>
                <dd className="min-w-0 text-[13px] leading-snug" style={{ color: BOARD_INK }}>
                  {row.lines.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
          {chips.length > 0 || showAreas ? (
            <div className="mt-3 border-t pt-3" style={{ borderColor: BOARD_BORDER }} data-testid="r3-ai-planner-anchor">
              <p className="text-[12px] font-semibold" style={{ color: BOARD_SLATE }}>
                {AI_PLANNER_COPY.planAround}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {chips.map((a) => (
                  <span
                    key={`${a.kind}:${a.label}`}
                    className="inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-1 text-[12px]"
                    style={{ borderColor: BOARD_BORDER, color: BOARD_INK }}
                    data-testid={`r3-ai-planner-anchor-${a.kind}`}
                  >
                    <span className="shrink-0 font-semibold" style={{ color: BOARD_SLATE }}>{a.chip}</span>
                    <span className="min-w-0 break-words">{a.label}</span>
                  </span>
                ))}
                {showAreas ? (
                  <select
                    value={preview.areaAnchor?.id ?? ""}
                    onChange={(e) => onArea?.(e.target.value || null)}
                    disabled={areaBusy}
                    aria-label={AI_PLANNER_COPY.anArea}
                    className="h-11 min-w-0 max-w-full rounded-lg border bg-card px-2 text-[13px]"
                    style={{ borderColor: BOARD_BORDER, color: BOARD_INK }}
                    data-testid="r3-ai-planner-area"
                  >
                    <option value="">{preview.areaAnchor ? AI_PLANNER_COPY.noArea : AI_PLANNER_COPY.anArea}</option>
                    {areas!.map((n) => (
                      <option key={n.id} value={n.id}>{n.name}</option>
                    ))}
                  </select>
                ) : null}
              </div>
            </div>
          ) : null}
          <p className="mt-3 text-[12px]" style={{ color: BOARD_SLATE }} data-testid="r3-ai-planner-one-payment">
            {aiPlannerPaymentLine(preview)}
          </p>
          {error ? (
            <p className="mt-2 text-[12px] text-[color:var(--coral-text)]" role="alert" data-testid="r3-ai-planner-error">
              {error}
            </p>
          ) : null}
          <div className="mt-3 flex flex-col-reverse gap-2 md:flex-row md:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="h-11 rounded-lg border bg-card px-4 text-[13px] font-medium"
              style={{ borderColor: BOARD_BORDER, color: BOARD_INK }}
              data-testid="r3-ai-planner-not-now"
            >
              {AI_PLANNER_COPY.notNow}
            </button>
            {pay ? (
              <button
                type="button"
                onClick={() => {
                  if (!payOff) onPay?.(preview);
                }}
                disabled={payOff}
                aria-disabled={payOff}
                className="h-11 rounded-lg px-4 text-[13px] font-semibold text-white disabled:opacity-60"
                style={{ backgroundColor: BOARD_CTA }}
                data-testid="r3-ai-planner-pay"
              >
                {busy ? AI_PLANNER_COPY.working : pay}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}

/**
 * The plan's preview. `planKey` changes when the plan's stops or dates do, so the card never describes an older plan.
 * `shown` is false for a guest, in waitlist mode, on a bought ready-made plan (not asked, and 409 if it were), and
 * when the read failed. `loading` lets the caller draw nothing rather than the wrong card for a moment.
 */
export function useAiPlannerPreview(input: { tripId: string; isOwner: boolean; readyMade: boolean; planKey: string }): {
  preview: AiPlannerPreview | null;
  shown: boolean;
  loading: boolean;
} {
  const { mode, isLoading: modeLoading } = useSignupMode();
  const waitlist = mode === "waitlist";
  const enabled = input.isOwner && !waitlist && !input.readyMade && !!input.tripId;
  const url = `/api/trips/${input.tripId}/ai-planner/preview`;
  const q = useQuery<AiPlannerPreview | null>({
    queryKey: [url, input.planKey],
    queryFn: async () => {
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) return null;
      return (await res.json()) as AiPlannerPreview;
    },
    enabled,
    retry: false,
    placeholderData: (prev) => prev,
  });
  const preview = q.data ?? null;
  return {
    preview,
    shown: aiPlannerShown({ isOwner: input.isOwner, waitlist, readyMade: input.readyMade, preview }),
    loading: input.isOwner && !input.readyMade && (modeLoading || (enabled && q.isLoading)),
  };
}

// Loaded only when a payment is needed, so the card itself loads no Stripe code.
const StripeCheckout = lazy(() => import("@/components/booking/StripeCheckout"));

/** "What changed" after a run, with the 10 second Undo. `nowMs` is passed in so the countdown is the caller's clock. */
export function AiPlannerResultView({
  result,
  nowMs,
  undone,
  undoing,
  undoError = null,
  onUndo,
  onDone,
}: {
  result: AiPlannerRunResult;
  nowMs: number;
  undone: boolean;
  undoing: boolean;
  undoError?: string | null;
  onUndo: () => void;
  onDone: () => void;
}) {
  const model = whatChangedModel(result);
  const bar = undoBar({ expiresAt: result.undo.expiresAt, nowMs, undone, undoing });
  const c = AI_PLANNER_COPY;
  return (
    <section className="mt-4 rounded-xl border p-4" style={{ backgroundColor: BOARD_FILL, borderColor: BOARD_BORDER }} data-testid="r3-ai-planner-result" data-undone={undone ? "true" : "false"}>
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <p className="min-w-0 text-[14px] font-medium leading-snug" style={{ color: BOARD_INK }} role="status" data-testid="r3-ai-planner-change-line">
          {undone ? c.undone : model.line}
        </p>
        <div className="flex shrink-0 gap-2">
          {bar.label ? (
            <button
              type="button"
              onClick={onUndo}
              disabled={!bar.canUndo}
              className="h-11 rounded-lg border bg-card px-4 text-[13px] font-semibold tabular-nums disabled:opacity-60"
              style={{ borderColor: BOARD_BORDER, color: BOARD_INK }}
              data-testid="r3-ai-planner-undo"
            >
              {bar.label}
            </button>
          ) : null}
          <button type="button" onClick={onDone} className="h-11 rounded-lg px-4 text-[13px] font-semibold text-white" style={{ backgroundColor: BOARD_CTA }} data-testid="r3-ai-planner-done">
            {c.done}
          </button>
        </div>
      </div>
      {undoError ? (
        <p className="mt-2 text-[12px] text-[color:var(--coral-text)]" role="alert" data-testid="r3-ai-planner-undo-error">{undoError}</p>
      ) : null}
      {undone ? null : (
        <div className="mt-3 rounded-lg border bg-card p-4" style={{ borderColor: BOARD_BORDER }} data-testid="r3-ai-planner-what-changed">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: BOARD_TEXT }}>{c.whatChanged}</p>
          <dl className="mt-2 space-y-3">
            {model.added.length > 0 ? (
              <div className="md:flex md:gap-4" data-testid="r3-ai-planner-changed-added">
                <dt className="text-[12px] font-semibold md:w-40 md:shrink-0" style={{ color: BOARD_SLATE }}>{c.added}</dt>
                <dd className="min-w-0 flex-1 space-y-2">
                  {model.added.map((row) => (
                    <div key={row.key} className="min-w-0">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-medium leading-snug" style={{ color: BOARD_INK }}>
                        <span className="min-w-0 break-words">{row.title}</span>
                        {row.tags.map((t) => (
                          <span key={t} className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-normal leading-tight" style={{ backgroundColor: "rgba(0,0,0,0.05)", color: BOARD_TEXT }}>{t}</span>
                        ))}
                      </p>
                      <p className="text-[12px] leading-snug" style={{ color: BOARD_SLATE }}>{row.detail}</p>
                    </div>
                  ))}
                </dd>
              </div>
            ) : null}
            {model.moved.length > 0 ? (
              <div className="md:flex md:gap-4" data-testid="r3-ai-planner-changed-moved">
                <dt className="text-[12px] font-semibold md:w-40 md:shrink-0" style={{ color: BOARD_SLATE }}>{c.moved}</dt>
                <dd className="min-w-0 flex-1 space-y-2">
                  {model.moved.map((row) => (
                    <div key={row.key} className="min-w-0">
                      <p className="break-words text-[13px] font-medium leading-snug" style={{ color: BOARD_INK }}>{row.title}</p>
                      <p className="text-[12px] leading-snug" style={{ color: BOARD_SLATE }}>{row.detail}</p>
                    </div>
                  ))}
                </dd>
              </div>
            ) : null}
            {model.kept ? (
              <div className="md:flex md:gap-4" data-testid="r3-ai-planner-changed-kept">
                <dt className="text-[12px] font-semibold md:w-40 md:shrink-0" style={{ color: BOARD_SLATE }}>{c.kept}</dt>
                <dd className="min-w-0 flex-1 text-[13px] leading-snug" style={{ color: BOARD_INK }}>{model.kept}</dd>
              </div>
            ) : null}
          </dl>
          <p className="mt-3 text-[12px]" style={{ color: BOARD_SLATE }}>{model.footer}</p>
        </div>
      )}
    </section>
  );
}

type RunPhase = "idle" | "working" | "paying";

async function postJson(url: string, method: string, body: unknown): Promise<{ status: number; data: any }> {
  try {
    const res = await apiRequest(method, url, body);
    return { status: res.status, data: await res.json().catch(() => ({})) };
  } catch (err: any) {
    // `apiRequest` throws "<status>: <body>" on a refusal; the status and the server's own words are read back.
    const m = /^(\d{3}):\s*([\s\S]*)$/.exec(String(err?.message ?? ""));
    let data: any = {};
    try {
      data = m ? JSON.parse(m[2]) : {};
    } catch {
      data = {};
    }
    return { status: m ? Number(m[1]) : 0, data };
  }
}

/** The mounted card: the preview, the run, its payment sheet, what changed and Undo. */
export function AiPlannerCard({
  tripId,
  planName,
  preview,
  city,
  expertHref,
  headless = false,
  openSignal = 0,
}: {
  tripId: string;
  planName?: string | null;
  preview: AiPlannerPreview;
  city?: string | null;
  expertHref?: string;
  /** Drawn only once opened by `openSignal` (the occasion header owns the button). */
  headless?: boolean;
  /** Each new number above zero opens the preview and brings it into view. Opening charges nothing. */
  openSignal?: number;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<RunPhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ runId: string; clientSecret: string; paymentIntentId: string; amountCents: number } | null>(null);
  const [result, setResult] = useState<AiPlannerRunResult | null>(null);
  const [undone, setUndone] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [areaBusy, setAreaBusy] = useState(false);
  const inFlight = useRef(false);
  const base = `/api/trips/${tripId}/ai-planner`;

  // `?draft=ai` used to start the free draft. It now opens this preview and starts nothing.
  useEffect(() => {
    if (typeof window === "undefined" || !asksToOpenAiPlanner(window.location.search)) return;
    setOpen(true);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete(AI_PLANNER_QUERY);
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // The card is open; the parameter only stays in the address.
    }
  }, []);

  useEffect(() => {
    if (openSignal <= 0) return;
    setResult(null);
    setOpen(true);
    const t = setTimeout(() => {
      document.querySelector('[data-testid="r3-ai-planner"]')?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
    return () => clearTimeout(t);
  }, [openSignal]);

  const refreshPlan = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
    void queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/itinerary-items`] });
    void queryClient.invalidateQueries({ queryKey: [`${base}/preview`] });
  }, [queryClient, tripId, base]);

  const run = useCallback(
    async (runId?: string) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setPhase("working");
      setError(null);
      const out = await postJson(`${base}/run`, "POST", runId ? { runId } : {});
      inFlight.current = false;
      if (out.status === 200 && out.data?.diff) {
        setSheet(null);
        setResult(out.data as AiPlannerRunResult);
        setUndone(false);
        setUndoError(null);
        setNowMs(Date.now());
        setPhase("idle");
        setOpen(false);
        refreshPlan();
        return;
      }
      if (out.status === 402 && out.data?.clientSecret && out.data?.runId) {
        setSheet({ runId: out.data.runId, clientSecret: out.data.clientSecret, paymentIntentId: out.data.paymentIntentId, amountCents: Number(out.data.amountCents) });
        setPhase("paying");
        return;
      }
      setSheet(null);
      setPhase("idle");
      setError(typeof out.data?.message === "string" && out.data.message ? out.data.message : AI_PLANNER_COPY.runFailed);
    },
    [base, refreshPlan],
  );

  // The countdown ticks only while the Undo window is open.
  const windowOpen = !!result && !undone && undoBar({ expiresAt: result.undo.expiresAt, nowMs, undone, undoing }).secondsLeft > 0;
  useEffect(() => {
    if (!windowOpen) return;
    const t = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(t);
  }, [windowOpen]);

  const undo = async () => {
    if (!result || undoing) return;
    setUndoing(true);
    setUndoError(null);
    const out = await postJson(`${base}/undo`, "POST", { runId: result.runId });
    setUndoing(false);
    setNowMs(Date.now());
    if (out.status === 200) {
      setUndone(true);
      refreshPlan();
      return;
    }
    setUndoError(typeof out.data?.message === "string" && out.data.message ? out.data.message : AI_PLANNER_COPY.runFailed);
  };

  const cityName = String(city ?? "").split(",")[0].trim();
  const areasQuery = useQuery<{ data?: Array<{ id: string; name: string }> }>({
    queryKey: ["/api/city-neighborhoods", cityName],
    queryFn: async () => {
      const res = await fetch(`/api/city-neighborhoods?city=${encodeURIComponent(cityName)}`, { credentials: "include" });
      return res.ok ? res.json() : { data: [] };
    },
    enabled: open && !!cityName && preview.level !== "optimize",
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const setArea = async (neighborhoodId: string | null) => {
    setAreaBusy(true);
    setError(null);
    const out = await postJson(`${base}/area-anchor`, "PUT", { neighborhoodId });
    setAreaBusy(false);
    if (out.status === 200) void queryClient.invalidateQueries({ queryKey: [`${base}/preview`] });
    else setError(typeof out.data?.message === "string" && out.data.message ? out.data.message : AI_PLANNER_COPY.runFailed);
  };

  return (
    <>
      {result ? (
        <AiPlannerResultView
          result={result}
          nowMs={nowMs}
          undone={undone}
          undoing={undoing}
          undoError={undoError}
          onUndo={undo}
          onDone={() => {
            setResult(null);
            setUndone(false);
          }}
        />
      ) : (
        <AiPlannerCardView
          preview={preview}
          city={city}
          open={open}
          onOpen={() => setOpen(true)}
          onClose={() => {
            setOpen(false);
            setError(null);
          }}
          onPay={() => void run()}
          expertHref={expertHref}
          headless={headless}
          busy={phase !== "idle"}
          error={error}
          areas={(areasQuery.data?.data ?? []).map((n) => ({ id: String(n.id), name: String(n.name) }))}
          onArea={setArea}
          areaBusy={areaBusy}
        />
      )}
      <Dialog
        open={!!sheet}
        onOpenChange={(next) => {
          if (!next) {
            setSheet(null);
            setPhase("idle");
          }
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="sr-only">{aiTaskCheckoutHeading(planName)}</DialogTitle>
          </DialogHeader>
          {sheet ? (
            <Suspense fallback={null}>
            <StripeCheckout
              heading={aiTaskCheckoutHeading(planName)}
              paymentIntent={{ clientSecret: sheet.clientSecret, paymentIntentId: sheet.paymentIntentId, amount: sheet.amountCents }}
              bookingIds={[]}
              // Paid: the same run is asked for again by its id. The server checks the payment itself.
              onSuccess={() => void run(sheet.runId)}
              onError={(err) => {
                setError(err);
                setPhase("idle");
              }}
              onCancel={() => {
                setSheet(null);
                setPhase("idle");
              }}
            />
            </Suspense>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
