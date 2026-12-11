/**
 * The one adaptive AI button and its pre-pay preview card (Leon, Dec 11 2026; board section 2).
 *
 * It sits where the Optimize card sits. The button's words follow the plan's state; pressing it opens the preview in
 * place, and nothing is charged by opening it. Every number is the server's (the preview endpoint). The Pay action
 * calls `onPay` when one is given; with none it is drawn switched off, since the paid run arrives in part 3.
 *
 * Hidden for anyone but the owner, in waitlist mode, and on a bought ready-made plan (the server answers 409 and the
 * card draws nothing).
 */
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useSignupMode } from "@/lib/signup-mode";
import {
  AI_PLANNER_COPY,
  AI_PLANNER_QUERY,
  aiPlannerButtonLabel,
  aiPlannerCardModel,
  aiPlannerPayLabel,
  aiPlannerShown,
  asksToOpenAiPlanner,
  type AiPlannerPreview,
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
}: {
  preview: AiPlannerPreview;
  city?: string | null;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  /** The paid run. Absent until part 3: the Pay action is then drawn switched off and charges nothing. */
  onPay?: (preview: AiPlannerPreview) => void;
  expertHref?: string;
}) {
  const label = aiPlannerButtonLabel(preview);
  const model = aiPlannerCardModel(preview, city);
  const pay = aiPlannerPayLabel(preview);
  if (!label || !model) return null;
  const payOff = !onPay || model.needsDates || !pay;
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
          <p className="mt-3 text-[12px]" style={{ color: BOARD_SLATE }} data-testid="r3-ai-planner-one-payment">
            {AI_PLANNER_COPY.onePayment}
          </p>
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
                {pay}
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

/** The mounted card: owns whether the preview is open. */
export function AiPlannerCard({
  preview,
  city,
  onPay,
  expertHref,
}: {
  preview: AiPlannerPreview;
  city?: string | null;
  onPay?: (preview: AiPlannerPreview) => void;
  expertHref?: string;
}) {
  const [open, setOpen] = useState(false);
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
  return (
    <AiPlannerCardView
      preview={preview}
      city={city}
      open={open}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
      onPay={onPay}
      expertHref={expertHref}
    />
  );
}
