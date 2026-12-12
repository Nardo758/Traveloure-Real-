/**
 * Revision 3 planning surface - P0, board V1 (`board-V1-days-board-1280.png`) and V2 at 390.
 *
 * Board colours are the board's own hex values (Leon, Nov 22 2026): text #5B4B8A, fill #EEEAF6, border #D8CFEE -
 * no Tailwind purple shades. Buttons are rounded rectangles 44px tall; Skip is plain grey text.
 *
 * The stop list is `data.days[].activities`, exactly as `SlipView` reads it (`r3Stops`), and the footer counts, the stay
 * check and the flight check all read that one list. A chip with no answer is HIDDEN (board V23) - no placeholders.
 *
 * Reuses the plancard DTO the old page already fetches and the app's own theme tokens; it does NOT reuse SlipView's
 * layout. Every string is board text and stays DRAFT until Leon approves it.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useMinWidth } from "@/hooks/use-min-width";
import { useAuth } from "@/hooks/use-auth";
import { LAST_OPENED_PLAN_KEY } from "@/lib/traveler-home";
import { countOptimizableItems, slipOptimizeDisabledReason } from "@/lib/slip-plan-actions";
import type { SlipData } from "@/components/plancard/SlipView";
import { primaryAnchorItemId, useOptionSets } from "@/components/plancard/SlipOptionSets";
import { AddItemPicker, type AddItemTarget } from "@/components/r3/AddItemPicker";
import { Skeleton } from "@/components/ui/skeleton";
import { FixedDayControl, FixedPlanBar, useFixedPlan } from "@/components/plan/FixedPlanControls";
import { DayBusyBusLine } from "@/components/plan/DayBlock";
import { busyBusDayLine } from "@shared/busy-bus";
import { NEXT_QUESTION_COPY, NEXT_QUESTION_SKIP, type NextQuestionFacts, type NextQuestionKey } from "@/lib/next-question";
import {
  isOccasionLayout,
  occasionLayoutForGroup,
  r3LayoutFooter,
  R3_CHIP_LABEL,
  type R3ChipKey,
} from "@/lib/r3-occasion-layout";
import { experienceGroupFor, OCCASION_GROUP_LABELS } from "@shared/experience-group";
import type { ToolKey } from "@shared/group-manifest";
import { planEyebrowLabel } from "@shared/plan-dates";
import { DaysBoard } from "@/components/r3/DaysBoard";
import { EventBoard } from "@/components/r3/EventBoard";
import { HourBoard, R3_HOUR_BOARD_MAX } from "@/components/r3/HourBoard";
import { ToolChipBar } from "@/components/r3/ToolChipBar";
import { EstimateStrip } from "@/components/r3/EstimateStrip";
import { OccasionToolSheet } from "@/components/r3/OccasionToolSheet";
import { useOccasionSwitches } from "@/hooks/use-occasion-switches";
import { SharePopover } from "@/components/r3/SharePopover";
import { singlePlanEventId } from "@/lib/plan-events";
import {
  r3EstimateLine,
  r3FormatMoney,
  r3HeaderSubline,
  r3ListedPrices,
  r3PaidTotal,
  r3SpentAndBudget,
  r3ToolChips,
  type R3ChromeFacts,
  type R3ChromeItem,
} from "@/lib/r3-occasion-chrome";
import { r3EventColumns, r3FixedTimes, r3HourLines, type R3FixedTime } from "@/lib/r3-occasion-columns";
import {
  r3ChecklistDue,
  r3ChecklistModel,
  r3MomentFromAnchors,
  r3OwnerFactGate,
  r3PartyFacts,
  r3RosterFacts,
  r3SignedContracts,
  type PlanChecklistItemLike,
  type PlanGuestRosterLike,
  type TemporalAnchorLike,
  type TripParticipantLike,
  type VendorContractLike,
} from "@/lib/r3-occasion-facts";
import { ChecklistPanel } from "@/components/r3/ChecklistPanel";
import { r3BudgetByEvent } from "@/lib/r3-budget-by-event";
import { BudgetByEventPanel } from "@/components/r3/BudgetByEventPanel";
import { useOptimizerLeadData } from "@/components/plan/use-optimizer-lead-data";
import { optimizeCtaLabel } from "@/components/plan/OptimizerLead";
import { Link, useLocation, useSearch } from "wouter";
import { OptimizeCard } from "@/components/r3/OptimizeCard";
import { OptimizePayPanel, type PayPanelWindow, type PayState } from "@/components/r3/OptimizePayPanel";
import { VersionsControl } from "@/components/r3/VersionsPanel";
import { VersionsRestoreStrip } from "@/components/plancard/VersionsRestoreStrip";
import { PaymentBand } from "@/components/r3/PaymentBand";
import { useFinalizeMutation } from "@/components/plancard/SlipRail";
import { FinalizeBookingModal } from "@/components/plancard/FinalizeBookingModal";
import { PhoneDayBody, PhoneNextCard, PhoneDayStrip, PhoneHint, PhoneTabs, type PhoneTab } from "@/components/r3/PhoneDays";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { clockIn, machineDayIn, planTodayDay, timeZoneForDestination } from "@/lib/r3-today";
import { StopSheet } from "@/components/r3/StopSheet";
import { BOARD_CELL, BOARD_INK, BOARD_LINE } from "@/components/r3/tokens";
import { stopStateFor } from "@/lib/r3-stop-state";
import { apiRequest, buildHeaders } from "@/lib/queryClient";
import { ReadinessLine } from "@/components/r3/ReadinessLine";
import { MoveStopSheet, useMoveStop } from "@/components/plan/MoveStopSheet";
import {
  boardMoveVariables,
  r3FinalizeGate,
  r3Readiness,
  r3ReadinessShown,
  stopRemovalCloseRequest,
  type ReadinessCount,
} from "@/lib/r3-readiness";
import { DaysMapPanel } from "@/components/plan/DaysMapPanel";
import { r3Columns, r3IdeaCount, r3Ideas, r3MapCounts, r3Stops } from "@/lib/r3-surface";
import { daysMapCountLine } from "@/lib/days-map";
import { AddDatesSheet } from "@/components/r3/AddDatesSheet";
import { DatePollSheet } from "@/components/r3/DatePollSheet";
import { WhereSheet, WhoSheet } from "@/components/r3/FactSheets";
import { FlightsSheet } from "@/components/r3/FlightsSheet";
import { Pencil } from "lucide-react";
import { dayOfTotalLine, firstStopLineShown, firstStopSeenKey, mapCaptionFor, planningPromptsShown } from "@/lib/r3-landing";
import { factChangeLabel, factEditable, boardNextLine, partyLine, R3_LANDING_COPY, type FactKey } from "@/lib/r3-facts";
import { movedToIdeasSentence, restoreStopsBody } from "@shared/dates-shrink";
import { AiPlannerCard, useAiPlannerPreview } from "@/components/r3/AiPlannerCard";
import { aiPlannerButtonLabel, headerUsesAdaptiveRun, legacyOptimizeShown, slotAddTarget, type AddSlot } from "@/lib/ai-planner";
import { R3_NO_DATES_ACTION, R3_NO_DATES_SENTENCE, R3_NO_DATES_SKIP, r3NoDatesSubline } from "@/lib/r3-no-dates";

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// The board's palette, as hex, in one place.
// The board's palette, as tokens: the hex values live in `index.css` as `--r3-board-*`, because the page-hex guard
// refuses literals in `client/src/pages`.
const BOARD = {
  text: "var(--r3-board-text)",
  fill: "var(--r3-board-fill)",
  border: "var(--r3-board-border)",
  line: "var(--r3-board-line)",
  column: "var(--r3-board-col)",
  ink: "var(--r3-board-ink)",
  /** The Optimize purple — the same token `OptimizeCard`'s CTA uses (`BOARD_CTA`). */
  cta: "var(--r3-optimize-cta)",
} as const;
const boardOutline = { borderColor: BOARD.border, backgroundColor: BOARD.fill, color: BOARD.text } as const;

/** "Tue 8 \u2013 Thu 10 Dec" from the plan's own dates; "" when the plan has none (the chip is then hidden). */
function whenLine(start?: string | null, end?: string | null): string {
  const s = start ? new Date(`${start}T00:00:00`) : null;
  const e = end ? new Date(`${end}T00:00:00`) : null;
  if (!s || Number.isNaN(s.getTime())) return "";
  const left = `${WEEKDAY[s.getDay()]} ${s.getDate()}`;
  if (!e || Number.isNaN(e.getTime())) return left;
  return `${left} \u2013 ${WEEKDAY[e.getDay()]} ${e.getDate()} ${MONTH[e.getMonth()]}`;
}

/** "Thu 1 Apr, 15:00" for an Arriving or Leaving chip; the hour alone when the fixed time carries no day. */
function fixedTimeChipValue(dayKey: unknown, hour: string): string {
  const d = typeof dayKey === "string" && /^\d{4}-\d{2}-\d{2}/.test(dayKey) ? new Date(`${dayKey.slice(0, 10)}T00:00:00`) : null;
  if (!d || Number.isNaN(d.getTime())) return hour;
  return `${WEEKDAY[d.getDay()]} ${d.getDate()} ${MONTH[d.getMonth()]}, ${hour}`;
}

/**
 * One fact on "What you've told us". With `onEdit` it is a BUTTON with a pencil (the editor's, F1); without one it is
 * the plain chip a guest sees (ruling D: chips with no pencil).
 */
function Chip({
  label,
  value,
  testId,
  onEdit,
  ariaLabel,
}: {
  label: string;
  value: string;
  testId: string;
  onEdit?: () => void;
  ariaLabel?: string;
}) {
  const body = (
    <>
      <span className="text-[12px] text-muted-foreground">{label}</span>
      <span className="text-[13px] font-semibold" style={{ color: BOARD.ink }}>{value}</span>
    </>
  );
  if (!onEdit) {
    return (
      <span
        className="inline-flex shrink-0 items-baseline gap-1 whitespace-nowrap rounded-full border px-3 py-1.5"
        style={{ borderColor: BOARD.line }}
        data-testid={testId}
      >
        {body}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onEdit}
      aria-label={ariaLabel}
      className="inline-flex min-h-9 shrink-0 items-baseline gap-1 whitespace-nowrap rounded-full border px-3 py-1.5 hover:underline"
      style={{ borderColor: BOARD.line }}
      data-testid={testId}
    >
      {body}
      <Pencil className="h-3 w-3 shrink-0" style={{ color: BOARD.ink }} aria-hidden="true" data-testid={`${testId}-pencil`} />
    </button>
  );
}

export function R3PlanningSurface({ data, tripId }: { data: SlipData; tripId: string }) {
  const desktop = useMinWidth(1024);
  const search = useSearch();
  const versionsRequested = new URLSearchParams(search).get("versions") === "1";
  const versionsBuilding = versionsRequested && new URLSearchParams(search).get("building") === "1";
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const { data: accountPlans } = useQuery<Array<{ id: string }>>({
    queryKey: ["/api/trips"],
    enabled: !!user,
  });
  // The one write: the R3 board is open on this plan and the plan belongs to the signed-in account.
  useEffect(() => {
    if (!user || !tripId || !Array.isArray(accountPlans) || !accountPlans.some((p) => p.id === tripId)) return;
    try {
      window.localStorage.setItem(LAST_OPENED_PLAN_KEY, tripId);
    } catch {
      /* blocked storage: travelerHome falls back to updated time */
    }
  }, [user, tripId, accountPlans]);
  const trip: any = (data as any)?.trip ?? {};
  const stops = r3Stops(data);
  // RULING (Nov 29 2026): the pre-pay refusal counts the items the OPTIMIZER would read, through the rail's own helper.
  const rawItems = ((data as any)?.days ?? []).flatMap((d: any) => (Array.isArray(d?.activities) ? d.activities : []));
  const optimizableCount = countOptimizableItems(rawItems as any);
  const columns = r3Columns(data);
  const mapCounts = r3MapCounts(data);
  const countLine = daysMapCountLine(mapCounts.located, mapCounts.total);
  // U1: the plan's own lodging item is the map's anchor, so the stay ring draws when the plan has one (null otherwise).
  // The stay is the RING, never a numbered pin: the map's day rows drop the accommodation item, and the anchor below
  // draws it. (Board V1 numbers the stops only.)
  const mapDays = (((data as any)?.days ?? []) as any[]).map((d: any) => ({
    ...d,
    activities: (Array.isArray(d?.activities) ? d.activities : []).filter((a: any) => a?.type !== "accommodation" && a?.itemType !== "accommodation"),
  }));
  const mapAnchor = (() => {
    // The stay is the `accommodation` row; the day columns drop it (it is the ring), so it is found in the raw DTO.
    const rawStops = ((data as any)?.days ?? []).flatMap((d: any) => (Array.isArray(d?.activities) ? d.activities : []));
    const stay = rawStops.find((s: any) => s?.type === "accommodation" || s?.itemType === "accommodation");
    if (!stay) return null;
    const lat = Number((stay as any)?.lat ?? (stay as any)?.latitude);
    const lng = Number((stay as any)?.lng ?? (stay as any)?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { kind: "stay" as const, name: String((stay as any)?.name ?? (stay as any)?.title ?? "Your stay"), lat, lng, coordSource: (stay as any)?.coordSource ?? null };
  })();
  const ideas = r3IdeaCount(data);
  const ideaItems = r3Ideas(data);
  const lodging = stops.find((s) => /lodging|hotel|stay/i.test(String(s?.type ?? ""))) ??
    stops.find((s) => /lodging|hotel|stay/i.test(String(s?.kind ?? "")));
  const dayCount = Math.max(0, ((data as any)?.days ?? []).length);
  // U12 (V34): "no dates yet" is the confirmed-date predicate, never the placeholder window on the row. A plan with
  // no dates draws Day 1..N, no WHEN chip, no Today/NEXT, no Optimize, and Book/Finalize off with one line each.
  const datesConfirmed = trip?.datesConfirmed === true;
  // The free AI draft is retired on this surface (Leon, Dec 11 2026): `?draft=ai` now opens the adaptive AI button's
  // pre-pay preview (`AiPlannerCard`) and starts nothing.
  const noDates = !datesConfirmed;
  const readyMade = !!data.readyMadeSource;
  // V34 draws the ready-made plan's Optimize card away until dates are saved. Scoped to that clone deliberately: an
  // ordinary undated plan keeps the card's own dates gate (U8b's money-path flow), which asks before it charges.
  // A bought ready-made comes complete (Leon, Dec 11 2026): no Optimize card, no AI planner and no Optimize
  // control, with or without dates. The server refuses the run too.
  const hideOptimize = readyMade;

  const facts: NextQuestionFacts = {
    datesConfirmed: trip?.datesConfirmed === true,
    travelers: Number(trip?.numberOfTravelers ?? trip?.travelers ?? 0) || null,
    stayChosen: !!lodging,
    flightKnown: stops.some((s) => /flight/i.test(String(s?.type ?? "")) || /flight/i.test(String(s?.name ?? ""))),
  };
  // ── THE PAGE'S OCCASION GROUP (ledger `2026-12-02-r3-occasion-layouts-shell`) ────────────────
  // The layout is resolved from the plan's occasion ROW, exactly as the slip resolves it, and then
  // through `experienceGroupFor` — NEVER `occasionLayoutForSlug`, which only sees a group's default
  // slug and would leave a proposal on the trip board. `plain_plan` / null fall back to trips.
  const { occasion, isHidden: occasionHidden, isResolved } = useOccasionSwitches(tripId, (data as any)?.events ?? null);
  const layout = occasionLayoutForGroup(experienceGroupFor(occasion));
  const occasionMode = isOccasionLayout(layout);
  const planEvents = Array.isArray((data as any)?.events) ? ((data as any).events as any[]) : [];
  // The day's own stops and Ideas are DIFFERENT rows. The hour list reads only the day stops;
  // Ideas is its own block, never a second render of an idea inside the evening.
  const dayItems: any[] = (((data as any)?.days ?? []) as any[]).flatMap((d: any) =>
    Array.isArray(d?.activities) ? d.activities : [],
  );
  const planItems: any[] = [
    ...dayItems,
    ...(((data as any)?.ideas ?? []) as any[]),
  ];
  // A plan with ANY occasion/event signal must not draw the trip board while its occasion row is
  // still resolving (REVIEW 1). A plain trip (no events, no occasion slug, no non-trip event type)
  // skips the wait, so trips keep their timing.
  const planEventType = String(trip?.eventType ?? "").toLowerCase();
  const occasionSignal =
    planEvents.length > 0 ||
    !!(trip as any)?.occasionSlug ||
    (planEventType !== "" && planEventType !== "vacation" && planEventType !== "other");
  const travelerCount = Number(trip?.numberOfTravelers ?? trip?.travelers ?? 0) || null;
  // Role/waitlist are read BEFORE the fact queries so each one can be owner-gated; the previous
  // declaration sits later with the quote/expert-help hooks.
  const role = (data as any)?.tripRole as string | null | undefined;
  const waitlist = (data as any)?.optimizerWaitlist === true;
  // Owner fact reads gate on ownership ALONE (RULING 1 on #2175): a waitlist market must still show
  // the owner their own roster/party/contracts/anchors. `waitlist` still gates the quote/expert-help
  // money rails below.
  const isOwner = r3OwnerFactGate(role);
  // The adaptive AI button's preview, re-read when the plan's stops or dates change.
  const aiPlanner = useAiPlannerPreview({
    tripId,
    isOwner,
    readyMade,
    planKey: [trip?.startDate, trip?.endDate, datesConfirmed, ...rawItems.map((i: any) => `${i?.id}:${i?.dayNumber ?? ""}:${i?.startTime ?? ""}:${i?.locked ? 1 : 0}`)].join("|"),
  });
  const finalized = !!trip?.finalizedAt;
  const canEditBoard = isOwner && !finalized;
  const [finalizeOpen, setFinalizeOpen] = useState(false);
  const finalizePlanMutation = useFinalizeMutation(tripId);
  // The Book link on one stop opens the same chooser for that stop alone; null means the whole plan.
  const [finalizeScope, setFinalizeScope] = useState<any[] | null>(null);
  const finalizeGate = r3FinalizeGate({
    owner: isOwner,
    finalized,
    noDates: !datesConfirmed,
    pending: finalizePlanMutation.isPending,
  });
  // board idea 12 (approved Dec 10): Finalize OPENS THE CHOOSER. Nothing is stamped by the press; the version is
  // written only when the traveler picks a path, and closing the chooser changes nothing.
  const runFinalize = () => {
    if (!finalizeGate.shown || finalizeGate.disabled) return;
    setFinalizeScope(null);
    setFinalizeOpen(true);
  };
  const bookStop =
    canEditBoard && !waitlist
      ? (stop: any) => {
          setFinalizeScope([stop]);
          setFinalizeOpen(true);
        }
      : undefined;
  const fixedPlan = useFixedPlan(tripId, canEditBoard);
  const optionSetsQuery = useOptionSets(tripId, isOwner);
  const primaryAnchorId = primaryAnchorItemId(optionSetsQuery.data?.sets);
  const primaryAnchorItem = primaryAnchorId
    ? planItems.find((item) => String(item?.id) === String(primaryAnchorId))
    : null;
  const builtAroundName =
    (typeof primaryAnchorItem?.location === "string" && primaryAnchorItem.location.trim()) ||
    primaryAnchorItem?.name ||
    null;
  // Share is the owner's, and a hidden occasion hides it exactly as it hides Guests (LD 28).
  const canShare = isOwner && !!tripId && !occasionHidden;
  // Dietary notes are owner-only and only meaningful on the two guest-list boards.
  const shareShowsDietary = layout.group === "hosted_events" || layout.group === "celebrations";
  const shareTrigger = (testId: string) => (
    <button
      type="button"
      className="h-11 whitespace-nowrap rounded-lg border px-3 text-[13px] font-medium"
      style={{ borderColor: BOARD.line, color: BOARD.ink }}
      data-testid={testId}
    >
      Share
    </button>
  );
  // PR B reads only facts that already exist, through each endpoint's OWN query key (so the sheets
  // that already read them share the cache and their invalidations refresh the board). A
  // non-owner, a hidden occasion, a loading query or an error all leave the slice null.
  const rosterEnabled =
    occasionMode && isOwner && (layout.group === "hosted_events" || layout.group === "celebrations") && !occasionHidden;
  const partyEnabled = occasionMode && isOwner && layout.group === "group_travel" && !occasionHidden;
  const contractsEnabled = occasionMode && isOwner && layout.group === "hosted_events";
  const anchorsEnabled = !!tripId;
  // The checklist is owner-only and never shared, e-mailed or shown to guests, so a hidden
  // occasion (the proposal) still shows it to its owner. The hidden-occasion gate stays on the
  // guest roster, travel party, contracts and invites above.
  const checklistEnabled =
    occasionMode &&
    isOwner &&
    (layout.group === "hosted_events" ||
      layout.group === "moments" ||
      layout.group === "celebrations" ||
      layout.group === "group_travel");
  const { data: guestRoster } = useQuery<PlanGuestRosterLike>({
    queryKey: [`/api/trips/${tripId}/guests`],
    enabled: rosterEnabled,
  });
  const { data: participants } = useQuery<TripParticipantLike[]>({
    queryKey: [`/api/trips/${tripId}/participants`],
    enabled: partyEnabled,
  });
  const { data: contracts } = useQuery<VendorContractLike[]>({
    queryKey: [`/api/trips/${tripId}/contracts`],
    enabled: contractsEnabled,
  });
  const { data: anchors } = useQuery<TemporalAnchorLike[]>({
    queryKey: [`/api/trips/${tripId}/anchors`],
    enabled: anchorsEnabled,
  });
  const fixedTimes: R3FixedTime[] = r3FixedTimes(anchors, trip?.destination ?? null);
  const { data: checklistData } = useQuery<{ items?: PlanChecklistItemLike[] }>({
    queryKey: [`/api/trips/${tripId}/checklist`],
    enabled: checklistEnabled,
  });
  // D14: on group travel the Who's-coming chip reads the link headcount, but only while the link is
  // on and at least one reply exists. The two populations are never added together.
  const linkRsvpEnabled = isOwner && !occasionHidden && layout.group === "group_travel";
  const { data: linkShareState } = useQuery<{ active?: boolean }>({
    queryKey: [`/api/trips/${tripId}/share-link`],
    enabled: linkRsvpEnabled,
  });
  const { data: linkRsvpSummary } = useQuery<{ summary?: { goingHeadcount?: number } }>({
    queryKey: [`/api/trips/${tripId}/share-rsvps`],
    enabled: linkRsvpEnabled,
  });
  // "Popular with your group": the anonymous hearts guests leave on the share link, for the owner only.
  const { data: groupHeartsData } = useQuery<{ heartCounts?: Record<string, number> }>({
    queryKey: [`/api/trips/${tripId}/share-rsvps`],
    enabled: canShare,
  });
  const groupHearts = canShare ? groupHeartsData?.heartCounts ?? null : null;
  const checklistItems = checklistData?.items ?? null;
  const checklistDue = r3ChecklistDue(checklistItems);
  const rosterFacts =
    layout.group === "hosted_events" || layout.group === "celebrations" ? r3RosterFacts(guestRoster) : null;
  const partyFacts = layout.group === "group_travel" ? r3PartyFacts(participants) : null;
  const chromeFacts: R3ChromeFacts = {
    startDate: trip?.startDate ?? null,
    endDate: trip?.endDate ?? null,
    travelers: travelerCount,
    events: planEvents as R3ChromeFacts["events"],
    items: planItems as R3ChromeItem[],
    guests:
      layout.group === "group_travel"
        ? partyFacts
          ? {
              coming: partyFacts.coming,
              total: partyFacts.total,
              notReplied: partyFacts.notReplied,
              ...(linkShareState?.active && (linkRsvpSummary?.summary?.goingHeadcount ?? 0) > 0
                ? { linkGoingHeadcount: linkRsvpSummary?.summary?.goingHeadcount ?? 0 }
                : {}),
            }
          : null
        : rosterFacts
          ? {
              replied: rosterFacts.replied,
              total: rosterFacts.total,
              coming: rosterFacts.coming,
              linkReplies: rosterFacts.linkReplies,
              linkGoingHeadcount: rosterFacts.linkGoingHeadcount,
            }
          : null,
    vendors:
      layout.group === "hosted_events"
        ? { signed: r3SignedContracts(contracts) }
        : null,
    checklistDue,
    budget: ((data as any)?.budget ?? null) as R3ChromeFacts["budget"],
  };
  const eventColumns = layout.columns === "events" ? r3EventColumns(planEvents, planItems) : [];
  const planLegs = (((data as any)?.days ?? []) as any[]).flatMap((d: any) => (Array.isArray(d?.transports) ? d.transports : []));
  const hourDayKey = columns[0]?.dateKey ?? "";
  const hourFixedTimes = fixedTimes.filter((f) => !hourDayKey || f.dayKey === hourDayKey);
  const hourLines =
    layout.columns === "hours"
      ? // The moment comes ONLY from the plan's own `proposal_moment` anchor (PR B). A reservation's
        // venue is still never promoted (RULING 2 on #2174); without the anchor no moment is drawn.
        r3HourLines({
          items: dayItems,
          legs: planLegs,
          moment: layout.group === "moments" ? r3MomentFromAnchors(anchors) : null,
          fixedTimes: hourFixedTimes,
          dayKey: hourDayKey,
        })
      : [];
  const lastEndTime = dayItems
    .map((i: any) => (typeof i?.endTime === "string" ? i.endTime.slice(0, 5) : ""))
    .filter((t: string) => /^\d{2}:\d{2}$/.test(t))
    .sort()
    .pop();
  const singleLines =
    layout.columns === "single"
      ? r3HourLines({
          items: dayItems,
          legs: planLegs,
          endTime: lastEndTime ?? null,
          fixedTimes: hourFixedTimes,
          dayKey: hourDayKey,
        })
      : [];
  const planCurrency = ((data as any)?.budget?.currency as string | null | undefined) ?? null;
  const listedPrices = r3ListedPrices(planItems as R3ChromeItem[]);
  const estimateAmount = listedPrices ? r3FormatMoney(listedPrices.total, planCurrency) : null;
  const spentBudget = r3SpentAndBudget({ budget: ((data as any)?.budget ?? null) as R3ChromeFacts["budget"] });
  const estimate = occasionMode
    ? r3EstimateLine(layout.group, {
        pricedStops: listedPrices?.priced ?? 0,
        totalStops: planItems.length,
        paid: r3PaidTotal(planItems as R3ChromeItem[]),
        spent: spentBudget.spent,
        budget: spentBudget.budget,
      })
    : null;
  const budgetModel = layout.panels.includes("budget")
    ? r3BudgetByEvent(planEvents, planItems as R3ChromeItem[], planCurrency)
    : null;
  const checklistModel =
    checklistEnabled && checklistItems
      ? r3ChecklistModel(checklistItems, machineDayIn(timeZoneForDestination(trip?.destination)))
      : null;
  // A checklist chip is openable ONLY once its model exists. While the owner's fetch is loading,
  // a non-owner, or an error, the chip stays inert (PR #2177 follow-up).
  const panelKeys = (["budget", ...(checklistModel ? ["checklist"] : [])] as ToolKey[]).filter((key) =>
    layout.panels.includes(key as any),
  );
  const toolChips = occasionMode
    ? r3ToolChips(layout.tools, chromeFacts, { panelKeys })
    : [];
  const [openTool, setOpenTool] = useState<ToolKey | null>(null);
  const [openToolAnchorId, setOpenToolAnchorId] = useState<string | null>(null);
  const [addTarget, setAddTarget] = useState<AddItemTarget | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const openAddFor = (dayNumber: number | null, label: string, slot?: AddSlot) => {
    if (!canEditBoard) return;
    // A slot press carries the day, the slot's hour and, for lunch or dinner, that the stop is a meal.
    setAddTarget(slot && dayNumber != null ? slotAddTarget(dayNumber, label, slot) : { dayNumber, label });
    setAddOpen(true);
  };
  const openFixedTime = (line: { anchorId?: string }) => {
    if (!canEditBoard || !line.anchorId) return;
    setOpenToolAnchorId(line.anchorId);
    setOpenTool("the_reservation");
  };
  // D1: an on-board panel chip scrolls to and focuses the panel. Every other live chip opens its
  // existing sheet; a coming-soon chip never reaches here.
  const openToolChip = (key: ToolKey) => {
    if ((key === "budget" || key === "checklist") && layout.panels.includes(key as any)) {
      const testId = key === "budget" ? "r3-panel-budget" : "r3-panel-checklist";
      const panel = document.querySelector(`[data-testid="${testId}"]`);
      panel?.scrollIntoView({ behavior: "smooth", block: "start" });
      (document.getElementById(key === "budget" ? "r3-budget-heading" : "r3-checklist-heading") as HTMLElement | null)
        ?.focus({ preventScroll: true });
      return;
    }
    setOpenTool(key);
  };
  // The occasion header's button is the adaptive AI button wherever that button exists for this viewer: its press
  // opens the same pre-pay preview (nothing is charged by opening) and the run goes through the adaptive run.
  // Without a preview (not the owner, a waitlist) it keeps the older pay panel below.
  const headerAdaptive = headerUsesAdaptiveRun({ occasionMode, plannerShown: aiPlanner.shown, hasPreview: !!aiPlanner.preview });
  const [headerAiSignal, setHeaderAiSignal] = useState(0);
  // ── THE HEADER'S OPTIMIZE (REVIEW 2) ─────────────────────────────────────────────────────────
  // The occasion header owns the only Optimize control (the OptimizeCard is not drawn on these
  // boards), so its press opens the SAME `OptimizePayPanel` the card opens, with the same server
  // fee and the same state cells. No price-labelled dead button.
  const {
    findings: headerFindings,
    fee: headerFee,
    feeFetching: headerFeeFetching,
    refetchFee: refetchHeaderFee,
  } = useOptimizerLeadData(tripId, occasionMode && !headerAdaptive && !aiPlanner.loading);
  const [headerPayOpen, setHeaderPayOpen] = useState(false);
  const [headerPayWindow, setHeaderPayWindow] = useState<PayPanelWindow | null>(null);
  const [headerPayBusy, setHeaderPayBusy] = useState(false);
  const [headerFeeError, setHeaderFeeError] = useState(false);
  const headerOpenSeq = useRef(0);
  const headerOptimizeDisabled = slipOptimizeDisabledReason({
    optimizableCount,
    destination: trip?.destination,
    startDate: trip?.startDate,
    endDate: trip?.endDate,
  });
  const headerPayState: PayState = headerFeeError
    ? "fee_error"
    : headerFeeFetching
      ? "price_pending"
      : !headerFee
        ? "price_pending"
        : headerFee.aiDisabled
          ? "disabled"
          : headerFee.coveredByTripPass
            ? "covered"
            : "paid";
  const openHeaderOptimize = () => {
    if (!canEditBoard || headerPayBusy || noDates || headerOptimizeDisabled || versionsBuilding) return;
    setHeaderFeeError(false);
    setHeaderPayWindow(
      trip?.startDate && trip?.endDate ? { startDate: trip.startDate, endDate: trip.endDate } : null,
    );
    setHeaderPayOpen(true);
    const seq = ++headerOpenSeq.current;
    void refetchHeaderFee().then((ok) => {
      if (seq === headerOpenSeq.current) setHeaderFeeError(!ok);
    });
  };
  const headerOptimize = optimizeCtaLabel(headerFee);
  const order: readonly NextQuestionKey[] = layout.next.filter((key): key is NextQuestionKey => key !== "where");
  const answered: Record<NextQuestionKey, boolean> = {
    dates: facts.datesConfirmed,
    party: (facts.travelers ?? 0) > 0,
    stay: facts.stayChosen,
    flight: facts.flightKnown,
  };
  const [mapDay, setMapDay] = useState<"all" | number>("all");
  // U3 (board V22): the phone's two tabs and the one open day.
  const [phoneTab, setPhoneTab] = useState<PhoneTab>("days");
  const [openDay, setOpenDay] = useState(1);
  const openedLiveDay = useRef(false);
  const [hintShown, setHintShown] = useState(true);
  const queryClient = useQueryClient();
  // The approved Move: the same PATCH the old page's move sheet sends. On success the hint goes (first move only).
  // Every move goes through the move sheet's own write (`useMoveStop`): the shared request headers, the plan re-read
  // and the failure message are its, not this page's. With no day chosen there is nothing to send.
  const moveMutation = useMoveStop({ tripId, itemId: "", onDone: () => setHintShown(false) });
  const handleMove = (stop: any) => {
    const variables = boardMoveVariables(stop);
    if (variables) moveMutation.mutate(variables);
  };
  const [ideaMove, setIdeaMove] = useState<any | null>(null);
  const [deskView, setDeskView] = useState<"days-map" | "days" | "map">("days-map");
  const [skipped, setSkipped] = useState<NextQuestionKey[]>([]);
  // U12: the Add dates sheet. "Skip for now" stores nothing, so the plan asks again on every visit (V34).
  const [datesOpen, setDatesOpen] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  // board-planning-facts section 2: the flights question writes the fixed times the reservation sheet already
  // writes, through the existing anchors rail. Times only; nothing is booked.
  const [flightsOpen, setFlightsOpen] = useState(false);
  // board-planning-facts: ONE chip, ONE editor. Where and Who open their sheets; When opens the dates sheet.
  const [factSheet, setFactSheet] = useState<FactKey | null>(null);
  // The lilac line above the strip, and its 10 second undo (the stop removal's own pattern).
  const [factsChange, setFactsChange] = useState<{
    moved: Array<{ id: string; title: string; dayNumber: number | null }>;
    prevStart: string | null;
    prevEnd: string | null;
  } | null>(null);
  const factsChangeTimer = useRef<number | null>(null);
  const raiseFactsChange = (
    moved: Array<{ id: string; title: string; dayNumber: number | null }>,
    prevStart: string | null,
    prevEnd: string | null,
  ) => {
    if (factsChangeTimer.current) window.clearTimeout(factsChangeTimer.current);
    setFactsChange({ moved, prevStart, prevEnd });
    factsChangeTimer.current = window.setTimeout(() => setFactsChange(null), 10_000);
  };
  const undoFactsChange = () => {
    const change = factsChange;
    if (!change) return;
    if (factsChangeTimer.current) window.clearTimeout(factsChangeTimer.current);
    factsChangeTimer.current = null;
    setFactsChange(null);
    void (async () => {
      try {
        // ONE request: the dates come back and every moved stop returns to the day it came from.
        await apiRequest("PATCH", `/api/trips/${tripId}`, {
          startDate: change.prevStart,
          endDate: change.prevEnd,
          restoreStops: restoreStopsBody(change.moved),
        });
        queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
      } catch {
        /* leaving the undo best-effort: the line is already gone and the plan re-reads on the next visit */
      }
    })();
  };
  const openFactEditor = (key: FactKey) => {
    if (key === "when") setDatesOpen(true);
    else if (key === "where" || key === "who") setFactSheet(key);
  };
  // board-landing (3): the "Next:" line offers its own action. Party opens the party sheet; stay and flight have no
  // sheet on this board yet (the stay picker is the travel-time lane), so those two keep Skip only.
  const nextActionFor = (key: NextQuestionKey): (() => void) | undefined => {
    if (key === "dates") return () => setDatesOpen(true);
    if (key === "party") return () => setFactSheet("who");
    if (key === "flight") return () => setFlightsOpen(true);
    // Stay keeps Skip only until the picker's one stored value exists: `trips.stay_pick` holds a SCORED hotel
    // (hotelId required), not a traveler's typed answer, so the stay question needs a column first (SQL with Leon).
    return undefined;
  };

  // R3 U9: role and the one "asked for" source. Quotes are read once per page, owners only, never in waitlist mode.
  // `role` / `waitlist` are read above, before the fact queries that gate on them.
  const quotesEnabled = role === "owner" && !waitlist;
  const { data: quotesData, isFetched: quotesFetched } = useQuery<{ quotes?: Array<{ itineraryItemId?: string | null; lifecycle?: string | null }> }>({
    queryKey: ["/api/me/quotes"],
    enabled: quotesEnabled,
  });
  const quotes = quotesData?.quotes ?? [];
  const [sheetFor, setSheetFor] = useState<{ stop: any; dayLabel: string } | null>(null);
  const sheetTrigger = useRef<{ id: string; phone: boolean; el: HTMLElement | null } | null>(null);
  // The ask row needs a plan owner AND a city with an expert the door can reach.
  const { data: expertHelp } = useQuery<{ levels?: Array<{ expertCount?: number }> }>({
    queryKey: [`/api/trips/${tripId}/expert-help`],
    enabled: role === "owner" && !waitlist,
  });
  const expertCount = (expertHelp?.levels ?? []).reduce((n, l) => n + Number(l?.expertCount ?? 0), 0);
  const canAsk = role === "owner" && !waitlist && expertCount > 0;
  const [askOpen, setAskOpen] = useState(false);
  const [pendingRemoval, setPendingRemoval] = useState<{ stop: any; dayLabel: string } | null>(null);
  const [removalFailed, setRemovalFailed] = useState(false);
  const [hiddenIds, setHiddenIds] = useState<ReadonlySet<string>>(new Set());
  const removalTimer = useRef<number | null>(null);
  const removalRef = useRef<{ stop: any; dayLabel: string } | null>(null);

  const commitRemoval = (target?: { stop: any; dayLabel: string } | null) => {
    const item = target ?? removalRef.current;
    if (!item) return;
    if (removalTimer.current) window.clearTimeout(removalTimer.current);
    removalTimer.current = null;
    removalRef.current = null;
    setPendingRemoval(null);
    void (async () => {
      try {
        await apiRequest("DELETE", `/api/trips/${tripId}/itinerary-items/${String(item.stop.id)}`);
        queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] });
        setHiddenIds((prev) => {
          const next = new Set(prev);
          next.delete(String(item.stop.id));
          return next;
        });
      } catch (err: any) {
        // The stop comes back and the old slip's sentence shows.
        setHiddenIds((prev) => {
          const next = new Set(prev);
          next.delete(String(item.stop.id));
          return next;
        });
        // The stamped sentence only; the raw error goes to the console.
        console.error("[r3-stop-remove]", err);
        setRemovalFailed(true);
        window.setTimeout(() => setRemovalFailed(false), 6000);
      }
    })();
  };

  const requestRemoval = (stop: any, dayLabel: string) => {
    if (removalRef.current) commitRemoval(removalRef.current);
    const item = { stop, dayLabel };
    removalRef.current = item;
    setPendingRemoval(item);
    setHiddenIds((prev) => new Set(prev).add(String(stop.id)));
    removalTimer.current = window.setTimeout(() => commitRemoval(item), 10_000);
  };

  const undoRemoval = () => {
    if (!removalRef.current) return;
    if (removalTimer.current) window.clearTimeout(removalTimer.current);
    removalTimer.current = null;
    const item = removalRef.current;
    removalRef.current = null;
    setPendingRemoval(null);
    setHiddenIds((prev) => {
      const next = new Set(prev);
      next.delete(String(item.stop.id));
      return next;
    });
  };

  useEffect(() => {
    // Closing the tab and leaving the board both settle a removal that is still waiting on its Undo. The request
    // carries the headers every other write carries.
    const flush = () => {
      const item = removalRef.current;
      if (!item) return;
      if (removalTimer.current) window.clearTimeout(removalTimer.current);
      removalTimer.current = null;
      removalRef.current = null;
      const request = stopRemovalCloseRequest(tripId, String(item.stop.id), buildHeaders());
      void fetch(request.url, request.init)
        .then(() => queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] }))
        .catch(() => {
          /* leaving the page is best-effort */
        });
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [tripId, queryClient]);

  // The facts change line's timer clears with the board, so a stale line never outlives its page.
  useEffect(() => {
    return () => {
      if (factsChangeTimer.current) window.clearTimeout(factsChangeTimer.current);
      factsChangeTimer.current = null;
    };
  }, []);

  // The counts read the SAME rows the board draws. The hour, single and event boards all render `dayItems`, which is
  // every day's activities, so every column is counted here too — a one-evening plan with a second day still shows
  // that day's rows, and its "to book" must be counted with them.
  const readinessShown = r3ReadinessShown({
    canEdit: canEditBoard,
    datesConfirmed,
    stopCount: stops.length,
  });
  // board-landing (1, 8): the readiness line is ALWAYS the last row before the columns, on every layout, so it is
  // rendered once, below, immediately above the days section. No per-layout placement.
  const readiness = r3Readiness({
    columns,
    quotes,
    quotesReady: !quotesEnabled || quotesFetched,
    fixedTimes,
    hiddenIds,
  });
  const jumpToStop = (target: ReadinessCount) => {
    if (!target.firstId) return;
    if (!desktop && target.firstDay != null) {
      setPhoneTab("days");
      setOpenDay(target.firstDay);
    }
    const id = target.firstId;
    // Two frames: the phone has to draw the day before its stop can be found.
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        const el = document.querySelector(`[data-stop-id="${CSS.escape(id)}"]`) as HTMLElement | null;
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
      }),
    );
  };
  const expertHref = `/experts?tripId=${encodeURIComponent(tripId)}`;
  const openSheet = (stop: any, dayLabel: string, trigger?: HTMLElement | null) => {
    setAskOpen(false);
    const el = trigger ?? (document.activeElement as HTMLElement | null);
    sheetTrigger.current = {
      id: String(stop?.id ?? ""),
      phone: el?.getAttribute("data-testid") === "r3-phone-stop-menu",
      el,
    };
    setSheetFor({ stop, dayLabel });
  };
  const question = order.find((k) => !answered[k] && !skipped.includes(k)) ?? null;
  const copy = question ? NEXT_QUESTION_COPY[question] : null;

  // A trip keeps the app's own label (shared/plan-dates.ts:222), never `trip.occasionLabel` and never a hard-coded
  // "Your plan": a plan whose occasion did not resolve reads as the board's "YOUR PLAN · TRIP". An occasion board
  // reads its own stamped eyebrow instead (V16–V18), uppercased in this frame exactly as the trip's already is.
  const eyebrowLabel = planEyebrowLabel({
    datesConfirmed: trip?.datesConfirmed,
    occasionName: trip?.occasionName ?? null,
    occasionSlug: trip?.occasionSlug ?? null,
  });
  // The suffix is the catalog's own word, never a literal: the last word of the trips label, so the guard that forbids
  // spelling a group label outside the catalog still passes and no new string is added.
  const tripWord = OCCASION_GROUP_LABELS.trips.split(/\s+/).pop() ?? "";
  const tripEyebrow = (eyebrowLabel === "Your plan" ? `${eyebrowLabel} \u00b7 ${tripWord}` : eyebrowLabel).toUpperCase();
  const eyebrow = occasionMode ? layout.eyebrow.toUpperCase() : tripEyebrow;
  // The stamped subline under an occasion board's title; a trip draws none (its own no-dates line stays).
  const headerSubline = occasionMode ? r3HeaderSubline(layout.group, chromeFacts) : null;

  const stayingArea = String(lodging?.neighbourhood ?? lodging?.area ?? lodging?.city ?? "");
  const when = datesConfirmed ? whenLine(trip?.startDate, trip?.endDate) : "";
  const where = String(trip?.destination ?? "");
  // Board V25: on the trip's dates the calendar's day is the live day - it is labelled Today and opened first.
  // Board V25 ruling: "Today" is the PLAN CITY's today (Asia/Tokyo for Kyoto), not the device's clock.
  const planZone = timeZoneForDestination(trip?.destination);
  // Board V34: a plan with no dates has no "today" - its placeholder window is not a trip.
  const todayDay = datesConfirmed ? planTodayDay(trip?.startDate ?? null, columns.length, planZone) : null;

  // board-landing (4): on the trip's dates the page is for the day in hand. Facts, "Next:", readiness and the
  // first-stop line are planning prompts and are not drawn; today's column is first and past days go last.
  const promptsShown = planningPromptsShown(todayDay);
  const dayOfTotal = dayOfTotalLine(todayDay, columns.length);
  // board-landing (h): the first-stop line goes with the first stop, for good. The fact that this plan has had a
  // stop is kept in the browser, so removing that stop does not bring the line back.
  const [everHadStop, setEverHadStop] = useState(false);
  useEffect(() => {
    if (!tripId) return;
    try {
      if (stops.length > 0) window.localStorage.setItem(firstStopSeenKey(tripId), "1");
      setEverHadStop(stops.length > 0 || window.localStorage.getItem(firstStopSeenKey(tripId)) === "1");
    } catch {
      setEverHadStop(stops.length > 0);
    }
  }, [tripId, stops.length]);

  useEffect(() => {
    if (!openedLiveDay.current && todayDay != null && openDay === 1) {
      openedLiveDay.current = true;
      setOpenDay(todayDay);
    }
  }, [todayDay, openDay]);


  // F2/F3: "2 adults, 1 child" when the plan states its adults; a plan that only holds a head count keeps it.
  const who =
    partyLine({
      adults: (trip as any)?.adults ?? null,
      kids: (trip as any)?.kids ?? null,
      petCount: (trip as any)?.petCount ?? null,
      petKind: (trip as any)?.petKind ?? null,
    }) ||
    (facts.travelers ? `${facts.travelers} ${facts.travelers === 1 ? "traveler" : "travelers"}` : "");
  const pace = String(trip?.energyProfile ?? trip?.pace ?? "");

  const pill = (label: string, active: boolean, testId: string, onSelect: () => void) => (
    <button
      key={label}
      type="button"
      data-testid={testId}
      data-active={active ? "true" : "false"}
      aria-pressed={active}
      onClick={onSelect}
      className="h-11 rounded-full border px-3 text-[13px] font-medium"
      style={active ? boardOutline : { borderColor: BOARD.line, color: BOARD.ink }}
    >
      {label}
    </button>
  );

  // REVIEW 1: never flash the trip board while a plan with an occasion/event signal resolves. The
  // frame still mounts (`r3-surface`) so the page does not jump; only the board's chrome waits.
  if (occasionSignal && !isResolved) {
    return (
      <div
        className="mx-auto max-w-[1152px] px-3 py-6 pb-24"
        data-testid="r3-surface"
        data-r3-part="p0"
        data-occasion-pending="true"
        data-occasion-resolved="false"
        data-board-loading="true"
      >
        <Skeleton className="h-3 w-36" />
        <Skeleton className="mt-3 h-9 w-2/3" />
        <Skeleton className="mt-2 h-4 w-48" />
        <div className="mt-4 flex gap-2">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-11 w-28 rounded-full" />)}
        </div>
        {layout.columns === "hours" || layout.columns === "single" ? (
          <div className="mt-6 space-y-2">
            {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-14 w-full rounded-lg" />)}
          </div>
        ) : (
          <div className="mt-6 flex gap-3">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-56 w-[180px] shrink-0 rounded-xl" />)}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="mx-auto max-w-[1152px] px-3 py-6 pb-24"
      data-testid="r3-surface"
      data-removing={pendingRemoval ? "true" : undefined}
      data-r3-part="p0"
      data-occasion-group={layout.group}
      data-occasion-resolved={isResolved ? "true" : "false"}
    >
      {occasionMode ? (
        <header className="space-y-2" data-testid="r3-occasion-header">
          {desktop ? null : (
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: BOARD.text }} data-testid="r3-eyebrow">{eyebrow}</p>
              <div className="flex items-center gap-1">
                {canShare ? <SharePopover tripId={tripId} trigger={shareTrigger("r3-share-phone")} align="end" showDietary={shareShowsDietary} onStartDatePoll={() => setPollOpen(true)} /> : null}
              </div>
            </div>
          )}
          {desktop ? (
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: BOARD.text }} data-testid="r3-eyebrow">
              {eyebrow}
            </p>
          ) : null}
          <div className={desktop ? "flex items-end justify-between gap-4" : ""}>
            <div className="min-w-0">
              <h1 className={desktop ? "mt-1 text-[34px] font-bold leading-[1.1] text-foreground" : "text-[26px] font-bold leading-[1.15] text-foreground"} data-testid="r3-title">
                {trip?.title ?? "Your plan"}
              </h1>
              {headerSubline ? (
                <p className="mt-0.5 text-[13px] text-muted-foreground" data-testid="r3-header-subline">
                  {headerSubline}
                </p>
              ) : null}
              {builtAroundName ? (
                isOwner ? (
                  <button
                    type="button"
                    className="mt-1 text-left text-[13px] text-muted-foreground underline-offset-2 hover:underline"
                    data-testid="r3-built-around"
                    onClick={() => setOpenTool("the_reservation")}
                  >
                    Built around {builtAroundName}
                  </button>
                ) : (
                  <p className="mt-1 text-[13px] text-muted-foreground" data-testid="r3-built-around">Built around {builtAroundName}</p>
                )
              ) : null}
              {layout.columns === "hours" && columns[0] ? (
                <div className="mt-1 space-y-1">
                  <DayBusyBusLine
                    dayKey={String(columns[0].day)}
                    text={columns[0].busyBus ? busyBusDayLine(columns[0].busyBus as any) : null}
                    className="text-[12px] text-muted-foreground"
                  />
                  <FixedDayControl tripId={tripId} view={fixedPlan} day={columns[0].day} />
                </div>
              ) : null}
            </div>
            <div className={desktop ? "flex shrink-0 items-center gap-2" : "mt-3 flex flex-wrap items-center gap-2"}>
              <VersionsControl tripId={tripId} canEdit={canEditBoard} autoOpen={versionsRequested} building={versionsBuilding} onBuildingSettled={() => navigate(`/plans/${tripId}?versions=1`, { replace: true })} />
              {desktop && canShare ? <SharePopover tripId={tripId} trigger={shareTrigger("r3-share-occasion")} align="end" showDietary={shareShowsDietary} onStartDatePoll={() => setPollOpen(true)} /> : null}
              {/* hideOptimize is readyMade: a bought ready-made draws no Optimize control at all. */}
              {hideOptimize ? null : <button
                type="button"
                className="h-11 whitespace-nowrap rounded-lg px-4 text-[13px] font-semibold text-white disabled:opacity-50"
                style={{ backgroundColor: BOARD.cta }}
                data-testid="r3-header-optimize"
                data-adaptive={headerAdaptive ? "true" : "false"}
                onClick={headerAdaptive ? () => setHeaderAiSignal((n) => n + 1) : openHeaderOptimize}
                disabled={headerAdaptive ? !canEditBoard || versionsBuilding : !canEditBoard || noDates || !!headerOptimizeDisabled || versionsBuilding}
                title={headerAdaptive ? undefined : headerOptimizeDisabled ?? undefined}
              >
                {headerAdaptive ? aiPlannerButtonLabel(aiPlanner.preview!) ?? headerOptimize : headerOptimize}
              </button>}
              {/* The expert handoff is the owner's action: a guest sees no owner controls on an occasion layout. The
                  href carries the plan, so the storefront request has the trip LD 32 requires. */}
              {isOwner ? (
                <Link
                  href={expertHref}
                  className="col-span-2 h-11 w-full whitespace-nowrap rounded-lg border bg-card px-4 text-center text-[13px] font-medium leading-[44px] sm:col-span-1 sm:w-auto"
                  style={{ borderColor: BOARD.line, color: BOARD.ink }}
                  data-testid="r3-header-expert"
                >
                  Get help from a local expert
                </Link>
              ) : null}
              <button
                type="button"
                className="col-span-2 h-11 w-full whitespace-nowrap rounded-lg px-4 text-[13px] font-semibold text-white disabled:opacity-50 sm:col-span-1 sm:w-auto"
                style={{ backgroundColor: BOARD.ink }}
                data-testid="r3-header-finalize"
                onClick={runFinalize}
                hidden={!finalizeGate.shown}
                disabled={finalizeGate.disabled}
              >
                Finalize plan
              </button>
            </div>
          </div>
        </header>
      ) : (
      <header className={desktop ? "flex items-start justify-between gap-4" : "space-y-2"}>
        {desktop ? (
          <>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: BOARD.text }} data-testid="r3-eyebrow">
                {eyebrow}
              </p>
              <h1 className="mt-1 text-[34px] font-bold leading-[1.1] text-foreground" data-testid="r3-title">{trip?.title ?? "Your plan"}</h1>
              {noDates ? (
                <p className="mt-0.5 text-[13px] text-muted-foreground" data-testid="r3-nodates-subline">
                  {r3NoDatesSubline({ readyMade, dayCount })}
                </p>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <VersionsControl tripId={tripId} canEdit={canEditBoard} autoOpen={versionsRequested} building={versionsBuilding} onBuildingSettled={() => navigate(`/plans/${tripId}?versions=1`, { replace: true })} />
              {layout.views
                .filter((view) => view.id === "days-map" || view.id === "days" || view.id === "map")
                .map((view) => pill(view.label, deskView === view.id, view.testId, () => setDeskView(view.id as "days-map" | "days" | "map")))}
              {canShare ? <SharePopover tripId={tripId} trigger={shareTrigger("r3-share")} align="end" showDietary={shareShowsDietary} onStartDatePoll={() => setPollOpen(true)} /> : null}
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: BOARD.text }} data-testid="r3-eyebrow">{eyebrow}</p>
              <div className="flex items-center gap-1">
                {canShare ? <SharePopover tripId={tripId} trigger={shareTrigger("r3-share-phone")} align="end" showDietary={shareShowsDietary} onStartDatePoll={() => setPollOpen(true)} /> : null}
              </div>
            </div>
            <h1 className="text-[26px] font-bold leading-[1.15] text-foreground" data-testid="r3-title">{trip?.title ?? "Your plan"}</h1>
            <div className="mt-2"><VersionsControl tripId={tripId} canEdit={canEditBoard} autoOpen={versionsRequested} building={versionsBuilding} onBuildingSettled={() => navigate(`/plans/${tripId}?versions=1`, { replace: true })} /></div>
            {noDates ? (
              <p className="mt-0.5 text-[12px] text-muted-foreground" data-testid="r3-nodates-subline">
                {r3NoDatesSubline({ readyMade, dayCount })}
              </p>
            ) : null}
          </>
        )}
      </header>
      )}
      {/* board-landing item 2: the payment band is NOT on the plan's first screen; it is the first row of the step
          that takes money (the Optimize purchase panel and the Finalize chooser draw it themselves). */}
      <div className="mt-3">
        <VersionsRestoreStrip tripId={tripId} tripRole={role ?? null} />
      </div>

      {occasionMode ? (
        <div className="flex items-start justify-between gap-3">
          <ToolChipBar chips={toolChips} onOpen={openToolChip} />
          <FixedPlanBar tripId={tripId} view={fixedPlan} />
        </div>
      ) : null}
      {/* ONE ORDER on every layout: the estimate strip first, then the readiness line directly above the board.
          RULING on #2174 keeps V17's estimate UNDER the hour list, so the hours layout draws it in its column. */}
      {occasionMode && layout.columns !== "hours" ? <EstimateStrip line={estimate} amount={estimateAmount} /> : null}

      {desktop || occasionMode ? null : <PhoneTabs tab={phoneTab} onChange={setPhoneTab} />}

      {!occasionMode && isOwner && factsChange ? (
        <div
          className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2"
          style={{ borderColor: BOARD.line, backgroundColor: BOARD.fill }}
          data-testid="r3-facts-change"
          data-count={factsChange.moved.length}
        >
          <p className="text-[13px] font-medium" style={{ color: BOARD.ink }} data-testid="r3-facts-change-sentence">
            {movedToIdeasSentence(factsChange.moved.length)}
          </p>
          <div className="ml-auto flex items-center gap-3">
            <button
              type="button"
              className="text-[13px] font-semibold underline underline-offset-2"
              style={{ color: BOARD.ink }}
              data-testid="r3-facts-change-see"
              onClick={() => {
                if (!desktop) {
                  setPhoneTab("days");
                  setOpenDay(0);
                }
                window.requestAnimationFrame(() =>
                  document.querySelector('[data-testid="r3-ideas-column"]')?.scrollIntoView({ behavior: "smooth", block: "center" }),
                );
              }}
            >
              See them
            </button>
            <button
              type="button"
              className="text-[13px] font-semibold underline underline-offset-2"
              style={{ color: BOARD.ink }}
              data-testid="r3-facts-change-undo"
              onClick={undoFactsChange}
            >
              Undo
            </button>
          </div>
        </div>
      ) : null}
      {/* board-planning-facts section A: the facts are ONE white card. The small uppercase label, the chips, then
          (for the editor only) a rule and the "Next:" row. A guest gets the same card with plain chips and no row. */}
      {!occasionMode && dayOfTotal ? (
        <p className="mt-3 text-[14px] font-semibold" style={{ color: BOARD.ink }} data-testid="r3-day-of-total">{dayOfTotal}</p>
      ) : null}
      {/* Today mode (idea 6, decision i): the desktop board draws the phone's NEXT card, same content, on the trip's
          dates only. Nothing renders when today has no stop left. */}
      {!occasionMode && desktop && todayDay != null ? (
        <PhoneNextCard stops={columns.find((c) => c.day === todayDay)?.stops ?? []} nowClock={clockIn(planZone)} idPrefix="r3-next" className="mt-3 max-w-md" />
      ) : null}
      {!occasionMode && promptsShown && (desktop || phoneTab === "days") ? (
        <div className="mt-4 rounded-xl border border-border bg-card p-4" data-testid="r3-strip">
        <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-muted-foreground" data-testid="r3-strip-title">What you've told us</p>
        <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="r3-strip-chips">
          {layout.chips.map((key) => {
            const value = ({ where, when, who, staying: stayingArea, pace } as Record<R3ChipKey, string>)[key];
            if (!value) return null;
            const editable = factEditable({ key: key as FactKey, isOwner, stopCount: stops.length });
            return (
              <Chip
                key={key}
                label={R3_CHIP_LABEL[key]}
                value={value}
                testId={`r3-chip-${key}`}
                onEdit={editable ? () => openFactEditor(key as FactKey) : undefined}
                ariaLabel={editable ? factChangeLabel(R3_CHIP_LABEL[key]) : undefined}
              />
            );
          })}
          {/* D1 left these open: the fixed times the flights question writes get their own chips (F16, F17), and a
              chip opens the same sheet that wrote it. A guest gets the plain chip. */}
          {fixedTimes
            .filter((f) => f.fixedKind === "arrival" || f.fixedKind === "departure")
            .map((f) => (
              <Chip
                key={`fixed-${f.anchorId}`}
                label={f.fixedKind === "arrival" ? "Arriving" : "Leaving"}
                value={fixedTimeChipValue(f.dayKey, f.hour)}
                testId={`r3-chip-${f.fixedKind}`}
                onEdit={isOwner ? () => setFlightsOpen(true) : undefined}
                ariaLabel={isOwner ? factChangeLabel(f.fixedKind === "arrival" ? "Arriving" : "Leaving") : undefined}
              />
            ))}
        </div>
        {/* A guest never sees the "Next:" row (board-planning-facts D): the questions are the editor's. */}
        {!canEditBoard ? null : noDates ? (
          skipped.includes("dates") ? null : (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4" data-testid="r3-question" data-question="dates">
              <p className="text-[13px] text-foreground">
                <span className="font-semibold">Next:</span> {R3_NO_DATES_SENTENCE}
              </p>
              <div className="flex items-center gap-2 sm:ml-auto">
                <button
                  type="button"
                  className="h-11 rounded-lg border bg-card px-4 text-[13px] font-semibold"
                  style={{ borderColor: BOARD.text, color: BOARD.text }}
                  data-testid="r3-question-action"
                  onClick={() => setDatesOpen(true)}
                >
                  {R3_NO_DATES_ACTION}
                </button>
                <button
                  type="button"
                  className="h-11 px-2 text-[13px] font-medium text-muted-foreground"
                  data-testid="r3-question-skip"
                  onClick={() => setSkipped((s) => [...s, "dates"])}
                >
                  {R3_NO_DATES_SKIP}
                </button>
              </div>
            </div>
          )
        ) : copy ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4" data-testid="r3-question" data-question={question ?? undefined}>
            <p className="text-[13px] text-foreground">
              <span className="font-semibold">Next:</span> {boardNextLine(copy.sentence.replace(/^Next:\s*/, ""))}
            </p>
            <div className="flex items-center gap-2 sm:ml-auto">
              {question && nextActionFor(question) ? (
                <button
                  type="button"
                  className="h-11 rounded-lg border bg-card px-4 text-[13px] font-semibold"
                  style={{ borderColor: BOARD.text, color: BOARD.text }}
                  data-testid="r3-question-action"
                  onClick={nextActionFor(question)!}
                >
                  {copy.action}
                </button>
              ) : null}
              <button type="button" className="h-11 px-2 text-[13px] font-medium text-muted-foreground" data-testid="r3-question-skip" onClick={() => setSkipped((s) => [...s, question!])}>
                {NEXT_QUESTION_SKIP}
              </button>
            </div>
          </div>
        ) : null}
        </div>
      ) : null}

      {readinessShown && (occasionMode || promptsShown) ? <ReadinessLine readiness={readiness} onJump={jumpToStop} /> : null}
      {/* board-landing (5): until the first stop, one line says where to start, with the one filled button. */}
      {firstStopLineShown({ stopCount: stops.length, everHadStop, todayDay, occasionMode }) ? (
        <div className="mt-4 flex flex-wrap items-center gap-3" data-testid="r3-empty-plan">
          <p className="text-[13px]" style={{ color: BOARD.text }} data-testid="r3-empty-plan-line">
            {R3_LANDING_COPY.start}
          </p>
          <div className="ml-auto flex items-center gap-2">
            {canEditBoard ? (
              <button
                type="button"
                className="h-9 rounded-lg px-3 text-[12px] font-semibold text-white"
                style={{ backgroundColor: BOARD.cta }}
                data-testid="r3-empty-plan-add"
                onClick={() => openAddFor(columns[0]?.day ?? 1, columns[0]?.label ?? "Day 1")}
              >
                {R3_LANDING_COPY.addStop}
              </button>
            ) : null}
            <Link
              href="/discover"
              className="h-9 rounded-lg border px-3 text-[12px] font-semibold leading-9"
              style={{ borderColor: BOARD.line, color: BOARD.ink }}
              data-testid="r3-empty-plan-explore"
            >
              {`Explore ${String(trip?.destination ?? "Kyoto").split(",")[0].trim()}`}
            </Link>
          </div>
        </div>
      ) : null}

      <section className="mt-4" data-testid="r3-days" data-day-count={dayCount} data-stop-count={stops.length} data-column-model={layout.columns}>
        {desktop || occasionMode ? null : phoneTab === "days" ? (
          <>
            <PhoneDayStrip data={data} openDay={openDay} onOpen={setOpenDay} ideas={ideas} todayDay={todayDay} />
            {/* NEXT belongs to TODAY only (board V25): a plan off its dates draws no NEXT card at all. */}
      {todayDay != null && openDay === todayDay ? (
        <PhoneNextCard stops={columns.find((c) => c.day === openDay)?.stops ?? []} nowClock={clockIn(planZone)} />
      ) : null}
      <PhoneHint show={hintShown && openDay >= 1 && (columns.find((c) => c.day === openDay)?.stops.length ?? 0) > 0} />
            <PhoneDayBody
          data={data}
          openDay={openDay}
          onMoveRequested={handleMove}
          isOwner={isOwner}
          onBookStop={bookStop}
          onAdd={canEditBoard ? (day, slot) => {
            const col = columns.find((c) => c.day === day);
            openAddFor(day === 0 ? null : day, day === 0 ? "Ideas" : (col?.label ?? `Day ${day}`).replace(" \u00b7 ", " "), day === 0 ? undefined : slot);
          } : undefined}
          daySlots={canEditBoard && aiPlanner.shown ? aiPlanner.preview?.slots ?? null : null}
          hasDates={datesConfirmed}
          role={role}
          quotes={quotes}
          hiddenIds={hiddenIds}
          groupHearts={groupHearts}
          onDetails={openSheet}
          onRemove={requestRemoval}
        />
          </>
        ) : null}
        <div className={occasionMode ? "mt-0" : desktop ? "flex items-start gap-3" : "mt-3 flex flex-col gap-3"}>
          {layout.columns === "events" ? (
            <div className={desktop ? "flex w-full items-start gap-3" : "flex w-full flex-col gap-3"}>
              <div className="min-w-0 flex-1">
                <EventBoard columns={eventColumns} quotes={quotes} isOwner={isOwner} hasDates={datesConfirmed} onBookStop={bookStop} />
              </div>
              {checklistModel || budgetModel ? (
                <div className="flex w-[280px] shrink-0 flex-col gap-3 max-lg:w-full">
                  {checklistModel ? (
                    <ChecklistPanel tripId={tripId} items={checklistModel.items} countdown={checklistModel.countdown} />
                  ) : null}
                  {budgetModel ? <BudgetByEventPanel model={budgetModel} /> : null}
                </div>
              ) : null}
            </div>
          ) : null}
          {layout.columns === "hours" ? (
            <div className={desktop ? "flex w-full items-start gap-3" : "flex w-full flex-col gap-3"}>
              <div className={`min-w-0 flex-1 ${R3_HOUR_BOARD_MAX}`}>
                <HourBoard
                  lines={hourLines}
                  mode="hours"
                  onFixedTime={canEditBoard ? openFixedTime : undefined}
                  hasStops={stops.length > 0}
                  ideas={ideaItems}
                  onMoveIdea={canEditBoard ? setIdeaMove : undefined}
                  onAdd={canEditBoard && columns[0] ? () => openAddFor(columns[0].day, columns[0].label.replace(" \u00B7 ", " ")) : undefined}
                  onAddIdea={canEditBoard ? () => openAddFor(null, "Ideas") : undefined}
                  quotes={quotes}
                  isOwner={isOwner}
                  hasDates={datesConfirmed}
                  onBookStop={bookStop}
                />
                <EstimateStrip line={estimate} amount={estimateAmount} />
              </div>
              {checklistModel ? (
                <ChecklistPanel tripId={tripId} items={checklistModel.items} countdown={checklistModel.countdown} />
              ) : null}
            </div>
          ) : null}
          {layout.columns === "single" ? (
            <div className={desktop ? "flex w-full items-start gap-3" : "flex w-full flex-col gap-3"}>
              <div className="min-w-0 flex-1">
                <HourBoard
                  lines={singleLines}
                  mode="single"
                  onFixedTime={canEditBoard ? openFixedTime : undefined}
                  quotes={quotes}
                  isOwner={isOwner}
                  hasDates={datesConfirmed}
                  onBookStop={bookStop}
                  onAdd={canEditBoard && columns[0] ? () => openAddFor(columns[0].day, columns[0].label.replace(" \u00B7 ", " ")) : undefined}
                />
              </div>
              {checklistModel ? (
                <ChecklistPanel tripId={tripId} items={checklistModel.items} countdown={checklistModel.countdown} />
              ) : null}
            </div>
          ) : null}
          {layout.columns === "days" && (occasionMode || (desktop && deskView !== "map")) ? (
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="min-w-0 flex-1">
            {!desktop && occasionMode ? (
              <PhoneDayStrip data={data} openDay={openDay} onOpen={setOpenDay} ideas={ideas} todayDay={todayDay} />
            ) : null}
            <DaysBoard
              data={data}
              isOwner={isOwner}
              onBookStop={bookStop}
              onMoveIdea={canEditBoard ? setIdeaMove : undefined}
              onlyDay={!desktop && occasionMode ? openDay : null}
              todayDay={occasionMode ? null : todayDay}
              role={role}
              quotes={quotes}
              hiddenIds={hiddenIds}
              groupHearts={groupHearts}
              onDetails={openSheet}
              onRemove={requestRemoval}
              onMoveRequested={handleMove}
              noDates={noDates}
              whoBadges={layout.group === "group_travel"}
              partySize={travelerCount}
              tripId={tripId}
              fixedTimes={fixedTimes}
              fixedPlan={fixedPlan}
              onFixedTime={canEditBoard ? openFixedTime : undefined}
              onAddDay={canEditBoard ? (day, slot) => {
                const col = columns.find((c) => c.day === day);
                openAddFor(day, (col?.label ?? `Day ${day}`).replace(" \u00b7 ", " "), slot);
              } : undefined}
              daySlots={canEditBoard && aiPlanner.shown ? aiPlanner.preview?.slots ?? null : null}
              onAddIdea={canEditBoard ? () => openAddFor(null, "Ideas") : undefined}
            />
          </div>
          {layout.group === "group_travel" && checklistModel ? (
            <ChecklistPanel tripId={tripId} items={checklistModel.items} countdown={checklistModel.countdown} />
          ) : null}
        </div>
      ) : null}
          {!occasionMode && layout.panels.includes("map") && (desktop ? deskView !== "days" : phoneTab === "map") ? (
          <div className="min-w-0 flex-1" data-testid="r3-map">
            {/* ONE chrome row (board V1): All days, the weekdays, then Browse nearby. */}
            <div className="mb-2 flex flex-wrap items-center gap-1.5" data-testid="r3-map-chips">
              <button
                type="button"
                aria-pressed={mapDay === "all"}
                onClick={() => setMapDay("all")}
                className="min-h-11 rounded-full border px-3 py-1 text-[12px] font-medium"
                style={mapDay === "all" ? { borderColor: BOARD.border, backgroundColor: BOARD.fill, color: BOARD.text } : { borderColor: BOARD.line, color: BOARD.ink }}
                data-testid="r3-map-chip-all"
              >
                All days
              </button>
              {columns.map((c) => (
                <button
                  key={c.day}
                  type="button"
                  aria-pressed={mapDay === c.day}
                  onClick={() => setMapDay(c.day)}
                  className="min-h-11 rounded-full border px-3 py-1 text-[12px] font-medium"
                  style={mapDay === c.day ? { borderColor: BOARD.border, backgroundColor: BOARD.fill, color: BOARD.text } : { borderColor: BOARD.line, color: BOARD.ink }}
                  data-testid="r3-map-chip-day"
                  data-day={c.day}
                >
                  {/^Day \d+$/.test(c.label) ? c.label : c.label.split(" ")[0]}
                </button>
              ))}
            </div>
            {/* the chart itself: beige panel, pins and the stay ring, with the caption bottom-left and the ONE count line bottom-right */}
            <div className="relative isolate overflow-hidden rounded-xl border border-border bg-card" data-testid="r3-map-canvas-wrap" data-r3-map>
              <DaysMapPanel tripId={tripId} days={mapDays as any} anchor={mapAnchor as any} emptyNote={null} chrome="bare" r3 dayKey={mapDay === "all" ? ("all" as any) : (mapDay as any)} />
              <p className="pointer-events-none absolute bottom-8 left-3 z-[600] rounded bg-white/85 px-2 py-0.5 text-[11px] text-muted-foreground" data-testid="r3-map-caption">
                {/* board-landing-v2 (V4): before any stop has coordinates the map says what it will draw, not what
                    it cannot: the city is already centred, pins arrive with the stops. The test is the map's own located
                    count (the one the count line reads), so a pin from a catalog place counts too. */}
                {mapCaptionFor(mapCounts.located)}
              </p>
            </div>
            <p className="mt-2 text-[12px] text-muted-foreground" data-testid="r3-map-count">
              {`${countLine ?? ""}${countLine ? " \u00b7 " : ""}the ring is where you're staying${ideas > 0 ? " \u00b7 Ideas aren't shown until they have a day" : ""}`}
            </p>
            {/* board-landing-v2: with the map alone on screen, an empty plan's way forward is here, not in a column
                that is not drawn. */}
            {!occasionMode && stops.length === 0 && canEditBoard && (desktop ? deskView === "map" : phoneTab === "map") ? (
              <button
                type="button"
                className="mt-2 h-9 rounded-lg px-3 text-[12px] font-semibold text-white"
                style={{ backgroundColor: BOARD.cta }}
                data-testid="r3-map-add-stop"
                onClick={() => openAddFor(columns[0]?.day ?? 1, columns[0]?.label ?? "Day 1")}
              >
                {R3_LANDING_COPY.addStop}
              </button>
            ) : null}
          </div>
          ) : null}
        </div>
      </section>


      {pendingRemoval ? (
        <div
          className="fixed inset-x-0 bottom-0 z-50 flex items-center justify-between gap-3 px-4 py-3 text-[13px]"
          style={{ backgroundColor: BOARD_INK }}
          data-testid="r3-stop-removed"
        >
          <span className="text-white">{`Removed ${String(pendingRemoval.stop?.name ?? pendingRemoval.stop?.title ?? "stop")}`}</span>
          <button
            type="button"
            className="min-h-[44px] rounded-lg px-3 text-[13px] font-semibold text-white underline underline-offset-2"
            onClick={undoRemoval}
            data-testid="r3-stop-undo"
          >
            Undo
          </button>
        </div>
      ) : null}
      {removalFailed && !pendingRemoval ? (
        <div
          className="fixed inset-x-0 bottom-0 z-50 px-4 py-3 text-[13px] text-white"
          style={{ backgroundColor: BOARD_INK }}
          role="status"
          data-testid="r3-stop-remove-failed"
        >
          Couldn't remove that
        </div>
      ) : null}
      {/* V34: the ready-made plan's Optimize card is hidden until dates are saved (its own dates gate stays for
          ordinary undated plans - see `hideOptimize`). */}
      {/* The adaptive AI button sits where the Optimize card sits. The Optimize card is drawn when the owner chose
          Optimize from the preview (the existing payment gate), and when there is no preview to show. */}
      {headerAdaptive && aiPlanner.preview ? (
        <AiPlannerCard
          tripId={tripId}
          planName={trip?.title || trip?.destination || null}
          preview={aiPlanner.preview}
          city={trip?.destination ?? null}
          expertHref={expertHref}
          headless
          openSignal={headerAiSignal}
        />
      ) : null}
      {!occasionMode && aiPlanner.shown && aiPlanner.preview && (desktop || (phoneTab === "days" && openDay >= 1)) ? (
        <AiPlannerCard
          tripId={tripId}
          planName={trip?.title || trip?.destination || null}
          preview={aiPlanner.preview}
          city={trip?.destination ?? null}
          expertHref={expertHref}
        />
      ) : null}
      {!occasionMode && legacyOptimizeShown({ readyMade: hideOptimize, plannerLoading: aiPlanner.loading, plannerShown: aiPlanner.shown }) && (desktop || (phoneTab === "days" && openDay >= 1)) ? (
        <OptimizeCard
                trip={{
                  id: tripId,
                  title: trip?.title ?? null,
                  destination: trip?.destination ?? null,
                  startDate: trip?.startDate ?? null,
                  endDate: trip?.endDate ?? null,
                  travelers: (trip as any)?.numberOfTravelers ?? (trip as any)?.travelers ?? null,
                  datesConfirmed: (trip as any)?.datesConfirmed === true,
                }}
                optimizableCount={optimizableCount}
                enabled
                isOwner={(data as any)?.tripRole === "owner"}
                builtAroundName={builtAroundName}
                fixedTimes={fixedTimes}
                onOpenReservation={canEditBoard ? () => setOpenTool("the_reservation") : undefined}
              />
      ) : null}

      <AddItemPicker
        open={addOpen}
        onOpenChange={setAddOpen}
        tripId={tripId}
        destination={trip?.destination ?? null}
        target={addTarget}
        userExperienceId={singlePlanEventId(planEvents)}
        planStartDate={datesConfirmed ? trip?.startDate ?? null : null}
      />

      {occasionMode ? null : (
      <footer
        className={desktop ? "mt-6 flex items-center justify-between rounded-xl border border-border bg-card p-4" : "mt-6 flex items-center justify-between gap-2 rounded-xl border border-border bg-card p-3"}
        data-testid="r3-footer"
      >
        <div className="min-w-0">
          <span className={desktop ? "block text-[13px] text-muted-foreground" : "block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[12px] text-muted-foreground"} data-testid="r3-footer-counts">
            {r3LayoutFooter(layout, { days: dayCount, stops: stops.length, ideas })}
          </span>
          {noDates ? (
            <span className="mt-0.5 block text-[11px] text-muted-foreground" data-testid="r3-finalize-blocked">
              Add dates to finalize.
            </span>
          ) : null}
        </div>
        <button
          type="button"
          className="shrink-0 whitespace-nowrap rounded-lg px-4 text-[13px] font-semibold text-white disabled:opacity-50"
          style={{ backgroundColor: BOARD.ink, height: 44 }}
          data-testid="r3-finalize"
          onClick={runFinalize}
          hidden={!finalizeGate.shown}
                disabled={finalizeGate.disabled}
        >
          Finalize plan
        </button>
      </footer>
      )}
      {occasionMode ? (
        <OccasionToolSheet
          tool={openTool}
          onClose={() => {
            setOpenTool(null);
            setOpenToolAnchorId(null);
          }}
          tripId={tripId}
          group={layout.group}
          occasionSlug={occasion?.slug ?? null}
          planEvents={planEvents}
          trip={{
            title: trip?.title ?? null,
            destination: trip?.destination ?? null,
            startDate: trip?.startDate ?? null,
            endDate: trip?.endDate ?? null,
            datesConfirmed: trip?.datesConfirmed === true,
            finalizedAt: trip?.finalizedAt ?? null,
          }}
          isHidden={occasionHidden}
          isOwner={isOwner}
          builtAroundName={builtAroundName}
          initialAnchorId={openToolAnchorId}
          width={openTool === "the_reservation" ? 480 : 512}
        />
      ) : null}
      {/* The header's Optimize press opens the SAME panel OptimizeCard opens (REVIEW 2). */}
      {occasionMode && !headerAdaptive ? (
        <OptimizePayPanel
          open={headerPayOpen}
          onClose={() => setHeaderPayOpen(false)}
          trip={{
            id: tripId,
            title: trip?.title ?? null,
            destination: trip?.destination ?? null,
            startDate: trip?.startDate ?? null,
            endDate: trip?.endDate ?? null,
            travelers: travelerCount,
          }}
          window={headerPayWindow}
          findings={headerFindings}
          fee={headerFee}
          state={headerPayState}
          onBusyChange={setHeaderPayBusy}
          builtAroundName={builtAroundName}
          fixedTimes={fixedTimes}
          onOpenReservation={canEditBoard ? () => setOpenTool("the_reservation") : undefined}
        />
      ) : null}
      {sheetFor ? (
        <StopSheet
          open
          tripId={tripId}
          stop={{ ...sheetFor.stop, tripId }}
          state={stopStateFor(sheetFor.stop, quotes)}
          dayLabel={sheetFor.dayLabel}
          timeZone={(data as any)?.timeZone ?? null}
          role={role}
          placeFacts={(data as any)?.placeFacts?.[String(sheetFor.stop.id)]}
          askOpen={askOpen}
          canAsk={canAsk}
          returnFocusTo={sheetTrigger.current?.el ?? null}
          onAskOpen={() => setAskOpen(true)}
          onAskClose={() => setAskOpen(false)}
          onClose={() => {
            setAskOpen(false);
            setSheetFor(null);
            // Back to the very control that opened it (Step 2 item 5), at both widths. The boards re-render while the
            // sheet is open, so the button is found again by its test id and stop id rather than by the stale node.
            const trigger = sheetTrigger.current;
            if (!trigger) return;
            // The boards re-render as the sheet unmounts, so keep trying for a few frames until the button holds focus.
            let tries = 0;
            const refocus = () => {
              const sel = trigger.phone ? "r3-phone-stop-menu" : "r3-stop-menu";
              const live = document.querySelector(
                `[data-testid="${sel}"][data-stop-id="${trigger.id}"]`,
              ) as HTMLElement | null;
              (live ?? trigger.el)?.focus();
              tries += 1;
              if (document.activeElement !== (live ?? trigger.el) && tries < 30) {
                requestAnimationFrame(refocus);
              }
            };
            requestAnimationFrame(refocus);
          }}
          onLockedChange={() => queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/plancard`] })}
        />
      ) : null}
      {ideaMove ? (
        <MoveStopSheet
          itemId={String(ideaMove.id)}
          stopName={String(ideaMove.name ?? ideaMove.title ?? "")}
          currentDay={0}
          time={null}
          timeEditable={false}
          booked={false}
          days={columns.map((c) => ({ dayNumber: c.day, dateIso: c.dateKey ?? null, stops: c.stops.length }))}
          pending={moveMutation.isPending}
          onMove={(body) => {
            handleMove({ ...ideaMove, dayNumber: body.dayNumber, pickedStartTime: body.startTime });
            setIdeaMove(null);
          }}
          onClose={() => setIdeaMove(null)}
        />
      ) : null}
      {datesOpen ? (
        <AddDatesSheet
          tripId={tripId}
          startDate={trip?.startDate ?? null}
          endDate={trip?.endDate ?? null}
          dayCount={dayCount}
          stops={columns.flatMap((col) =>
            col.stops.map((s: any) => ({
              id: String(s?.id ?? ""),
              title: String(s?.name ?? s?.title ?? ""),
              // The DAY is the column's, not the row's: a plancard activity does not carry its own day number.
              dayNumber: col.day,
              booked: !!s?.booking,
            })),
          )}
          onMoved={(moved) => raiseFactsChange(moved, trip?.startDate ?? null, trip?.endDate ?? null)}
          onClose={() => setDatesOpen(false)}
          onStartDatePoll={
            isOwner
              ? () => {
                  setDatesOpen(false);
                  setPollOpen(true);
                }
              : undefined
          }
        />
      ) : null}
      {pollOpen && isOwner && tripId ? (
        <DatePollSheet
          tripId={tripId}
          // A one-day occasion votes on a date and a time; every other plan votes on date ranges.
          oneDay={occasionMode && dayCount <= 1}
          onMoved={(moved) => raiseFactsChange(moved, trip?.startDate ?? null, trip?.endDate ?? null)}
          onClose={() => setPollOpen(false)}
        />
      ) : null}
      {flightsOpen ? (
        <FlightsSheet
          tripId={tripId}
          arriving={
            fixedTimes.find((f) => f.fixedKind === "arrival")?.hour
              ? {
                  date: String(fixedTimes.find((f) => f.fixedKind === "arrival")?.dayKey ?? ""),
                  time: String(fixedTimes.find((f) => f.fixedKind === "arrival")?.hour ?? ""),
                  place: String(fixedTimes.find((f) => f.fixedKind === "arrival")?.where ?? ""),
                }
              : undefined
          }
          leaving={
            fixedTimes.find((f) => f.fixedKind === "departure")?.hour
              ? {
                  date: String(fixedTimes.find((f) => f.fixedKind === "departure")?.dayKey ?? ""),
                  time: String(fixedTimes.find((f) => f.fixedKind === "departure")?.hour ?? ""),
                  place: String(fixedTimes.find((f) => f.fixedKind === "departure")?.where ?? ""),
                }
              : undefined
          }
          onClose={() => setFlightsOpen(false)}
        />
      ) : null}
      {factSheet === "where" ? (
        <WhereSheet
          tripId={tripId}
          destination={String(trip?.destination ?? "")}
          onClose={() => setFactSheet(null)}
        />
      ) : null}
      {factSheet === "who" ? (
        <WhoSheet
          tripId={tripId}
          current={{
            adults: (trip as any)?.adults ?? null,
            kids: (trip as any)?.kids ?? null,
            petCount: (trip as any)?.petCount ?? null,
            petKind: (trip as any)?.petKind ?? null,
          }}
          onClose={() => setFactSheet(null)}
        />
      ) : null}
      <FinalizeBookingModal
        open={finalizeOpen}
        onOpenChange={(open) => {
          setFinalizeOpen(open);
          if (!open) setFinalizeScope(null);
        }}
        trip={{ id: tripId, destination: trip?.destination ?? null, travelers: (trip as any)?.numberOfTravelers ?? (trip as any)?.travelers ?? null }}
        activities={(finalizeScope ?? planItems) as any}
        // Idea 12: the plan is finalized at the CHOICE, with the path; opening or closing the chooser stamps nothing.
        onPick={async (lane) => {
          await finalizePlanMutation.mutateAsync({ path: lane });
        }}
        stopName={
          finalizeScope?.length === 1
            ? (finalizeScope[0]?.name ?? finalizeScope[0]?.title ?? null)
            : null
        }
      />

    </div>
  );
}
