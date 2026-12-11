/**
 * "Interested" on an event (board-interested-popular, rulings Q1 to Q10).
 *
 * ONE heart is the only control. The count shows only when the server sends one (it sends null below the admin
 * threshold); the viewer's own mark always shows; "Popular on your plans" and the first-name line show only what
 * the server sent, which is opted-in people on the viewer's own plans. Nothing here is mounted on a place card.
 */
import React, { useEffect, useRef, useState } from "react";
import { Heart } from "lucide-react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { guestsWouldLikeLabel, type InterestRef, type InterestSummary } from "@shared/content-interests";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ToastAction } from "@/components/ui/toast";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import {
  INTEREST_SETTINGS_HREF,
  INTEREST_UI_COPY,
  hasPlanInCity,
  interestAnchorId,
  interestLines,
  takePendingInterest,
  writePendingInterest,
} from "@/lib/content-interests";
import { useInterestSummary, useToggleInterest } from "@/lib/use-content-interest";

/** The board column is narrow, so this tag may wrap: a soft corner reads better than a pill on two lines. */
const GROUP_TAG_CLASS =
  "inline-block max-w-full rounded-md border border-[color:var(--coral-accent)] px-1.5 py-0.5 text-[10.5px] font-semibold leading-tight text-[color:var(--coral-text)]";
const MUTED = "text-[var(--earn-muted,#6B7280)]";
const TAG_CLASS =
  "inline-block max-w-full rounded-full border border-[color:var(--coral-accent)] px-2 py-0.5 text-[10.5px] font-semibold leading-tight text-[color:var(--coral-text)]";

function HeartButton({
  mine,
  busy,
  onToggle,
  testId,
  size,
}: {
  mine: boolean;
  busy?: boolean;
  onToggle?: () => void;
  testId: string;
  size: "card" | "row";
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      data-interested={mine ? "true" : "false"}
      aria-pressed={mine}
      aria-label={mine ? INTEREST_UI_COPY.unmarkLabel : INTEREST_UI_COPY.interested}
      disabled={busy}
      onClick={onToggle}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full border bg-white transition-colors disabled:opacity-60",
        size === "card" ? "h-11 w-11 min-[1024px]:h-8 min-[1024px]:w-8" : "h-11 w-11 sm:h-9 sm:w-9",
        mine ? "border-[color:var(--coral-accent)] text-[color:var(--coral-text)]" : "border-[#DAD6CC] text-[color:var(--earn-navy,#1F2A44)] hover:bg-[var(--earn-chip,#F4F1E9)]",
      )}
    >
      <Heart className="h-4 w-4" fill={mine ? "currentColor" : "none"} aria-hidden="true" />
    </button>
  );
}

/** The card's one row: the heart, then whatever the server allows to be said. Pure. */
export function InterestSignalView({
  summary,
  busy,
  onToggle,
  testIdSuffix,
  size = "card",
}: {
  summary: InterestSummary | null | undefined;
  busy?: boolean;
  onToggle?: () => void;
  testIdSuffix: string;
  size?: "card" | "row";
}) {
  const lines = interestLines(summary);
  const said = lines.mine || lines.count !== null;
  return (
    <div className="mt-1 flex min-w-0 items-center gap-2" data-testid={`interest-signal-${testIdSuffix}`}>
      <HeartButton mine={lines.mine} busy={busy} onToggle={onToggle} testId={`interest-heart-${testIdSuffix}`} size={size} />
      <div className="min-w-0 flex-1 text-[11.5px] leading-snug">
        {lines.popular ? (
          <span className={TAG_CLASS} data-testid="interest-popular-tag">
            {INTEREST_UI_COPY.popularOnPlans}
          </span>
        ) : null}
        {said ? (
          <p className="break-words" data-testid="interest-line">
            {lines.mine ? <span className="font-semibold text-[color:var(--coral-text)]" data-testid="interest-mine">{INTEREST_UI_COPY.mine}</span> : null}
            {lines.mine && lines.count ? <span className={MUTED}> {"\u00B7"} </span> : null}
            {lines.count ? <span className={MUTED} data-testid="interest-count">{lines.count}</span> : null}
          </p>
        ) : !lines.names && !lines.popular ? (
          <p className={MUTED} data-testid="interest-label">{INTEREST_UI_COPY.interested}</p>
        ) : null}
        {lines.names ? (
          <p className={cn("break-words", MUTED)} data-testid="interest-names">{lines.names}</p>
        ) : null}
      </div>
    </div>
  );
}

/** The Details sheet's block: the same facts, the control with its label spelled out, and what is shown. Pure. */
export function InterestDetailsView({
  summary,
  busy,
  onToggle,
}: {
  summary: InterestSummary | null | undefined;
  busy?: boolean;
  onToggle?: () => void;
}) {
  const lines = interestLines(summary);
  return (
    <div className="space-y-2 border-t pt-3" data-testid="interest-details">
      {lines.mine || lines.count ? (
        <p className="text-[13px]" data-testid="interest-line">
          {lines.mine ? <span className="font-semibold text-[color:var(--coral-text)]" data-testid="interest-mine">{INTEREST_UI_COPY.mine}</span> : null}
          {lines.mine && lines.count ? <span className={MUTED}> {"\u00B7"} </span> : null}
          {lines.count ? <span className={MUTED} data-testid="interest-count">{lines.count}</span> : null}
        </p>
      ) : null}
      {lines.popular ? (
        <span className={TAG_CLASS} data-testid="interest-popular-tag">{INTEREST_UI_COPY.popularOnPlans}</span>
      ) : null}
      {lines.names ? <p className={cn("text-[13px]", MUTED)} data-testid="interest-names">{lines.names}</p> : null}
      <button
        type="button"
        data-testid="interest-heart-details"
        data-interested={lines.mine ? "true" : "false"}
        aria-pressed={lines.mine}
        aria-label={lines.mine ? INTEREST_UI_COPY.unmarkLabel : INTEREST_UI_COPY.interested}
        disabled={busy}
        onClick={onToggle}
        className={cn(
          "inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-lg border px-4 text-[13px] font-semibold disabled:opacity-60 sm:h-9",
          lines.mine ? "border-[color:var(--coral-accent)] text-[color:var(--coral-text)]" : "border-[#DAD6CC]",
        )}
      >
        <Heart className="h-4 w-4" fill={lines.mine ? "currentColor" : "none"} aria-hidden="true" />
        {lines.mine ? INTEREST_UI_COPY.mine : INTEREST_UI_COPY.interested}
      </button>
      <p className={cn("text-[12px] leading-snug", MUTED)} data-testid="interest-privacy">
        {INTEREST_UI_COPY.privacy}{" "}
        <a href={INTEREST_SETTINGS_HREF} className="underline" data-testid="interest-settings-link">
          {INTEREST_UI_COPY.settingsTitle}
        </a>
      </p>
    </div>
  );
}

/** The signed-out prompt's words and two buttons. Pure. */
export function InterestSignInPromptBody({ onSignIn, onNotNow }: { onSignIn?: () => void; onNotNow?: () => void }) {
  return (
    <>
      <DialogHeader>
        <DialogTitle data-testid="interest-signin-title">{INTEREST_UI_COPY.signInTitle}</DialogTitle>
        <DialogDescription data-testid="interest-signin-body">{INTEREST_UI_COPY.signInBody}</DialogDescription>
      </DialogHeader>
      <DialogFooter className="gap-2">
        <button type="button" className="h-11 rounded-lg border px-4 text-[13px] font-semibold sm:h-9" onClick={onNotNow} data-testid="interest-signin-notnow">
          {INTEREST_UI_COPY.notNow}
        </button>
        <button
          type="button"
          className="h-11 rounded-lg bg-[var(--coral-fill)] px-4 text-[13px] font-semibold text-white sm:h-9"
          onClick={onSignIn}
          data-testid="interest-signin-go"
        >
          {INTEREST_UI_COPY.signIn}
        </button>
      </DialogFooter>
    </>
  );
}

/**
 * The live control for one event. `eventRef` null draws nothing at all, which is how a place card stays untouched.
 * `onAddToPlan` is the card's own Add; the toast offers it only when the traveler has a plan in this city.
 */
export function EventInterest({
  eventRef,
  city,
  variant = "card",
  onAddToPlan,
}: {
  eventRef: InterestRef | null;
  city?: string | null;
  variant?: "card" | "row" | "details";
  onAddToPlan?: () => void;
}) {
  const { user } = useAuth();
  const viewer = user ? String((user as any).id ?? "me") : null;
  const [, navigate] = useLocation();
  const [askSignIn, setAskSignIn] = useState(false);
  const anchor = useRef<HTMLDivElement | null>(null);
  const { data: summary } = useInterestSummary(eventRef, viewer);
  const toggle = useToggleInterest(eventRef, viewer, city ?? null);
  const { data: plans } = useQuery<Array<{ destination?: string | null }>>({ queryKey: ["/api/trips"], enabled: !!viewer && !!eventRef && !!onAddToPlan });

  const run = (on: boolean, quiet = false) => {
    toggle.mutate(on, {
      onSuccess: () => {
        if (quiet) return;
        const offerAdd = on && !!onAddToPlan && !!city && hasPlanInCity(city, plans);
        toast({
          title: on ? INTEREST_UI_COPY.marked : INTEREST_UI_COPY.unmarked,
          action: (
            <>
              {offerAdd ? (
                <ToastAction altText={INTEREST_UI_COPY.addToCityPlan(city!)} onClick={onAddToPlan} data-testid="interest-toast-add">
                  {INTEREST_UI_COPY.addToCityPlan(city!)}
                </ToastAction>
              ) : null}
              <ToastAction altText={INTEREST_UI_COPY.undo} onClick={() => run(!on, true)} data-testid="interest-toast-undo">
                {INTEREST_UI_COPY.undo}
              </ToastAction>
            </>
          ) as any,
        });
      },
      onError: () => toast({ title: INTEREST_UI_COPY.failed, variant: "destructive" }),
    });
  };

  // Back from sign-in: the one remembered mark is applied to its own card, and the card is brought into view.
  const replayed = useRef(false);
  useEffect(() => {
    if (!viewer || !eventRef || replayed.current) return;
    const pending = takePendingInterest(eventRef);
    if (!pending) return;
    replayed.current = true;
    anchor.current?.scrollIntoView?.({ block: "center" });
    run(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer, eventRef?.contentType, eventRef?.contentId]);

  if (!eventRef) return null;

  const onToggle = () => {
    if (!viewer) {
      setAskSignIn(true);
      return;
    }
    run(!(summary?.mine === true));
  };
  const signIn = () => {
    writePendingInterest(eventRef, city ?? null);
    const here = typeof window !== "undefined" ? `${window.location.pathname}${window.location.search}` : "/";
    setAskSignIn(false);
    navigate(`/login?returnTo=${encodeURIComponent(here)}`);
  };
  const suffix = `${eventRef.contentType}-${eventRef.contentId}`;

  return (
    <div ref={anchor} id={interestAnchorId(eventRef)} className="min-w-0">
      {variant === "details" ? (
        <InterestDetailsView summary={summary} busy={toggle.isPending} onToggle={onToggle} />
      ) : (
        <InterestSignalView summary={summary} busy={toggle.isPending} onToggle={onToggle} testIdSuffix={suffix} size={variant === "row" ? "row" : "card"} />
      )}
      <Dialog open={askSignIn} onOpenChange={setAskSignIn}>
        <DialogContent className="max-w-[360px]" data-testid="interest-signin-prompt">
          <InterestSignInPromptBody onSignIn={signIn} onNotNow={() => setAskSignIn(false)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * Occasion board: how many guests liked a stop on the share link, and the tag on the most-liked one.
 * Hearts are anonymous, so there is never a name here. No hearts draws nothing. Pure.
 */
export function GroupHeartsLine({ hearts, popular }: { hearts: number | null | undefined; popular: boolean }) {
  const label = guestsWouldLikeLabel(Number(hearts ?? 0));
  if (!label) return null;
  return (
    <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1" data-testid="group-hearts">
      {popular ? (
        <span className={GROUP_TAG_CLASS} data-testid="group-popular-tag">{INTEREST_UI_COPY.popularWithGroup}</span>
      ) : null}
      <span className="inline-flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground" data-testid="group-hearts-count">
        <Heart className="h-3 w-3 shrink-0" aria-hidden="true" />
        {label}
      </span>
    </div>
  );
}
