/**
 * R3 U3 - the phone surface, board V22 v2.
 *
 * Days: the two pills, the strip card, a sideways-scrolling day strip (Ideas first, the open day scrolled into view), the
 * hint line, the open day's stops with a Move menu, then the Optimize card and the footer.
 * Map: the pills, the map's own chips in one scrolling row, the map sized to the first screen, the count line, the footer.
 *
 * Phone only (<1024). Tokens only - no hex in this file. Every string is listed as DRAFT in the PR body.
 */
import { GroupHeartsLine } from "@/components/interests/InterestSignal";
import { popularWithGroupItemIds } from "@shared/content-interests";
import { stopCoverPhoto } from "@/lib/r3-stop-source";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { LegLine, TightNote } from "@/components/r3/LegLine";
import { r3LegRows } from "@/lib/r3-logistics";
import { ArrowLeft, GripVertical, MoreHorizontal, Plus } from "lucide-react";
import { BreakableText } from "@/components/BreakableText";
import { BOARD_CELL, BOARD_CTA, BOARD_FILL, BOARD_INK, BOARD_LINE, BOARD_TEXT } from "@/components/r3/tokens";
import type { SlipData } from "@/components/plancard/SlipView";
import { r3Columns } from "@/lib/r3-surface";
import { r3StopIsBookable } from "@/lib/r3-no-dates";
import { bookLabel } from "@/lib/plan-actions";
import { MoveStopSheet } from "@/components/plan/MoveStopSheet";
import { StopMenu } from "@/components/r3/StopMenu";
import { weekdayOf } from "@/components/r3/DaysBoard";
import { stopStateFor, stopStateTagLabel } from "@/lib/r3-stop-state";
import { READINESS_COPY } from "@/lib/r3-readiness";
import { ToBookCta } from "@/components/r3/ToBookCta";

import { AI_PLANNER_COPY, daySlotChips, stopSourceBadge, type AddSlot, type AiPlannerPreview } from "@/lib/ai-planner";
import { orderDayColumns } from "@/lib/r3-landing";
export const PHONE_HINT = "Tap a day to see it. Hold a stop to drag it onto a day above.";
export const PHONE_ADD = "+ Add to this day";

export type PhoneTab = "days" | "map";

/** 44px hit area on every pill and control (board note 8). */
const HIT = "h-11 min-h-11";

export function PhoneTabs({ tab, onChange }: { tab: PhoneTab; onChange: (t: PhoneTab) => void }) {
  const pill = (key: PhoneTab, label: string) => (
    <button
      key={key}
      type="button"
      aria-pressed={tab === key}
      onClick={() => onChange(key)}
      className={`${HIT} rounded-full border px-4 text-[13px] font-medium`}
      style={tab === key ? { borderColor: BOARD_LINE, backgroundColor: BOARD_FILL, color: BOARD_TEXT } : { borderColor: BOARD_LINE, color: BOARD_INK }}
      data-testid={`r3-phone-tab-${key}`}
    >
      {label}
    </button>
  );
  return (
    <div className="mt-3 flex items-center gap-2" data-testid="r3-phone-tabs">
      {pill("days", "Days")}
      {pill("map", "Map")}
    </div>
  );
}

/**
 * One scrolling row. Cells are equal and fixed, sized so four fit at 390 and five only when the trip is short; a longer
 * trip scrolls, the last cell cut off at the edge, and the open day is scrolled into view.
 */
export function PhoneDayStrip({
  data,
  openDay,
  onOpen,
  ideas,
  todayDay = null,
}: {
  data: SlipData;
  openDay: number;
  onOpen: (day: number) => void;
  ideas: number;
  /** The day the calendar is on, when the plan has dates: it is labelled Today, as the board draws it. */
  todayDay?: number | null;
}) {
  const columns = r3Columns(data);
  const total = columns.length + 1;
  // <= 5 cells: they share the width (the row fills the screen). Longer trips: fixed cells that scroll, Ideas pinned.
  const fill = total <= 5;
  const cell = fill ? undefined : "70px";
  const openRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    openRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [openDay]);

  const chip = (day: number, label: string, count: number, sub?: string) => {
    const active = openDay === day;
    // "Today · Mon 30" needs more room than "Mon 30": the ruling keeps the weekday and date on the live chip.
    const width = label.startsWith("Today") ? 132 : 84;
    return (
      <button
        key={day}
        ref={day === openDay ? openRef : undefined}
        type="button"
        aria-pressed={active}
        onClick={() => onOpen(day)}
        className={`${HIT} shrink-0 rounded-xl border px-2 text-center`}
        style={{
      flex: fill ? (label.startsWith("Today") ? "1.6 1 0" : "1 1 0") : `0 0 ${width}px`,
      width: fill ? undefined : width,
      minWidth: fill ? 0 : width,
          flexShrink: 0,
          borderColor: active ? BOARD_INK : BOARD_LINE,
          backgroundColor: active ? BOARD_INK : day === 0 ? BOARD_CELL : undefined,
          color: active ? "var(--r3-pin-text)" : BOARD_INK,
          ...(day === 0 ? { position: "sticky", left: 0, zIndex: 30 } : {}),
        }}
        data-testid="r3-phone-day-chip"
        data-day={day}
      >
        <span className="block whitespace-nowrap text-[12px] font-semibold">{label}</span>
        <span className="block text-[11px] opacity-80">{sub ?? `${count}`}</span>
      </button>
    );
  };

  return (
    <div className={fill ? "mt-3 flex items-stretch gap-2 pb-1" : "mt-3 flex items-stretch gap-2 overflow-x-auto pb-1"} data-testid="r3-phone-day-strip">
      {chip(0, "Ideas", ideas)}
        {orderDayColumns(columns, todayDay).map((c) =>
          c.day === todayDay
            ? chip(c.day, `Today · ${c.shortLabel}`, c.stops.length)
            : chip(c.day, c.shortLabel, c.stops.length),
        )}
    </div>
  );
}

/** The open day's stops (or the ideas list), each with the approved Move entry in its menu. */
export function PhoneDayBody({
  data,
  openDay,
  role,
  quotes,
  hiddenIds,
  groupHearts = null,
  onDetails,
  onRemove,
  onMoveRequested,
  hasDates = true,
  isOwner = false,
  onBookStop,
  onAdd,
  daySlots = null,
}: {
  /** Only the owner has quotes to read, so only the owner is told a stop is still to book. */
  isOwner?: boolean;
  /** Opens the booking step for one stop. Absent when the viewer cannot book from here. */
  onBookStop?: (stop: any) => void;
  /** Opens the add picker for the open day (0 is Ideas). Absent when the viewer cannot edit: no Add is drawn. */
  onAdd?: (day: number, slot?: AddSlot) => void;
  /** Each day's open slots, from the AI planner preview. Absent: no slot chips are drawn. */
  daySlots?: AiPlannerPreview["slots"] | null;
  data: SlipData;
  openDay: number;
  onMoveRequested: (stop: any) => void;
  hasDates?: boolean;
  role?: string | null;
  quotes?: readonly { itineraryItemId?: string | null; lifecycle?: string | null }[];
  hiddenIds?: ReadonlySet<string>;
  /** Anonymous share-link hearts per stop (owner only). Null draws nothing. */
  groupHearts?: Readonly<Record<string, number>> | null;
  onDetails?: (stop: any, dayLabel: string, trigger?: HTMLElement | null) => void;
  onRemove?: (stop: any, dayLabel: string) => void;
}) {
  const columns = r3Columns(data);
  const ideas = ((data as any)?.ideas ?? []) as any[];
  const stops = (openDay === 0 ? ideas : columns.find((c) => c.day === openDay)?.stops ?? []).filter((s: any) => !hiddenIds?.has(String(s?.id ?? "")));
  const [sheetFor, setSheetFor] = useState<any | null>(null);
  const days = columns.map((c) => ({ dayNumber: c.day, label: c.label, count: c.stops.length }));
  // The phone shows one day at a time, so it is always the day view: a leg line sits between two stops.
  const legRows = useMemo(() => r3LegRows(data, columns), [data]);
  const popularStops = useMemo(() => new Set(popularWithGroupItemIds(groupHearts)), [groupHearts]);

  return (
    <div className="mt-2 space-y-2" data-testid="r3-phone-day-body" data-day={openDay}>
      {stops.map((stop: any, i: number) => {
        const id = String(stop?.id ?? `${openDay}-${i}`);
        const legRow = openDay >= 1 ? legRows.get(String(stop?.id ?? "")) : undefined;
        return (
          <Fragment key={id}>
          {legRow ? <LegLine row={legRow} /> : null}
          <article className="relative rounded-xl border bg-card p-3" style={{ borderColor: BOARD_LINE }} data-testid="r3-phone-stop-card" data-stop-id={String(stop?.id ?? "")}>
            <div className="flex items-start gap-2">
              <GripVertical className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              {(() => {
                const cover = stopCoverPhoto(stop);
                // Licensed photos only; a stop with none keeps the row it had.
                return cover ? (
                        // The thumbnail opens the stop's sheet, where the photo, its credit and the full-size view live.
                        <button type="button" aria-label={String(stop?.name ?? stop?.title ?? "")} className="h-11 w-11 shrink-0 overflow-hidden rounded-lg" onClick={(e) => onDetails?.(stop, weekdayOf(columns.find((c) => c.day === openDay) ?? {}), e.currentTarget)} data-testid="r3-phone-stop-thumb">
                          <img src={cover.url} alt="" loading="lazy" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
                        </button>
                      ) : null;
              })()}
              <div className="min-w-0 flex-1">
                <p className="text-[12px] text-muted-foreground" data-testid="r3-phone-stop-time">{String(stop?.startTime ?? "").slice(0, 5)}</p>
                <div className="flex flex-wrap items-start gap-x-2 gap-y-1">
                  <p className="min-w-0 flex-1 text-[15px] font-medium leading-snug text-foreground" data-testid="r3-phone-stop-name"><BreakableText text={String(stop?.name ?? stop?.title ?? "")} /></p>
                  {stopStateFor(stop, quotes) ? (
                    <span className="mt-0.5 max-w-full shrink-0 whitespace-normal break-normal rounded-full px-1.5 py-0.5 text-left text-[10px] leading-tight" style={{ backgroundColor: "rgba(0,0,0,0.05)", color: BOARD_TEXT }} data-testid="r3-stop-state" data-state={stopStateFor(stop, quotes) ?? undefined}>
                      {stopStateTagLabel(stopStateFor(stop, quotes)!)}
                    </span>
                  ) : null}
                </div>
                {stopSourceBadge(stop) ? (
                  <p className="mt-0.5 text-[12px] text-muted-foreground" data-testid="r3-stop-source-badge" data-source-kind={String(stop?.sourceKind ?? "")}>{stopSourceBadge(stop)}</p>
                ) : null}
                <GroupHeartsLine hearts={groupHearts?.[String(stop?.id ?? "")]} popular={popularStops.has(String(stop?.id ?? ""))} />
                <TightNote row={legRow} />
              </div>
                <StopMenu
                  role={role}
                  variant="phone"
                  stopId={String(stop?.id ?? "")}
                  onSelect={(entry, trigger) => {
                    if (entry === "details") onDetails?.(stop, weekdayOf(columns.find((c) => c.day === openDay) ?? {}), trigger);
                    else if (entry === "move") setSheetFor(stop);
                    else if (entry === "remove") onRemove?.(stop, `Day ${openDay}`);
                  }}
                />
              </div>
              {openDay === 0 && role === "owner" ? (
                <button type="button" className="mt-1 min-h-11 text-[13px] font-semibold underline underline-offset-2" style={{ color: BOARD_INK }} onClick={() => setSheetFor(stop)} data-testid="r3-phone-idea-move">
                  {READINESS_COPY.moveToDay}
                </button>
              ) : null}
              {openDay !== 0 ? (
                <ToBookCta stop={stop} quotes={quotes} isOwner={isOwner} hasDates={hasDates} onBookStop={onBookStop} variant="phone" testId="r3-phone-stop" />
              ) : null}
              {!hasDates && r3StopIsBookable(stop) ? (
                <div className="mt-2">
                  <button
                    type="button"
                    disabled
                    className="min-h-9 rounded-lg border px-2.5 py-1 text-[12px] font-medium opacity-60"
                    style={{ borderColor: BOARD_LINE, color: BOARD_TEXT }}
                    data-testid="r3-phone-stop-book"
                    data-book-blocked="dates"
                  >
                    {bookLabel("instant")}
                  </button>
                  <p className="mt-0.5 text-[11px] text-muted-foreground" data-testid="r3-phone-stop-book-reason">
                    Add dates to book.
                  </p>
                </div>
              ) : null}
            </article>
          </Fragment>
        );
      })}
      {sheetFor ? (
        <MoveStopSheet
          itemId={String(sheetFor.id)}
          stopName={String(sheetFor.name ?? sheetFor.title ?? "")}
          currentDay={Number(sheetFor.dayNumber ?? openDay)}
          time={String(sheetFor.startTime ?? "") || null}
          timeEditable={false}
          booked={!!sheetFor.booking}
          days={days as any}
          pending={false}
          onMove={(body) => {
            onMoveRequested({ ...sheetFor, dayNumber: body.dayNumber, pickedStartTime: body.startTime });
            setSheetFor(null);
          }}
          onClose={() => setSheetFor(null)}
        />
      ) : null}
      {onAdd && openDay >= 1 && daySlotChips(daySlots, openDay).length > 0 ? (
        <div data-testid="r3-day-slots">
          <p className="text-[12px] text-muted-foreground">{AI_PLANNER_COPY.openSlot}</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {daySlotChips(daySlots, openDay).map((chip) => (
              <button
                key={chip.slot}
                type="button"
                className="min-h-11 rounded-lg border border-dashed px-3 text-[13px] text-muted-foreground"
                style={{ borderColor: BOARD_LINE }}
                onClick={() => onAdd(openDay, chip.slot)}
                data-testid={`r3-day-slot-${chip.slot}`}
              >
                {chip.meal ? chip.label : `+ ${chip.label}`}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {onAdd ? (
      <button
        type="button"
        className="flex w-full items-center justify-center rounded-xl border border-dashed py-3 text-[13px] font-medium"
        style={{ borderColor: BOARD_LINE }}
        onClick={() => onAdd(openDay)}
        data-testid="r3-phone-add"
      >
        {openDay === 0 || !hasDates ? "+ Add" : PHONE_ADD}
      </button>
      ) : null}
    </div>
  );
}

/** The hint line under the strip; gone after the first successful move. */
export function PhoneHint({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <p className="mt-2 text-[12px] text-muted-foreground" data-testid="r3-phone-hint">
      {PHONE_HINT}
    </p>
  );
}

/** Board V25 panel 1: the day's next stop, at the top of Today. Nothing renders when the day has none left. */
/** `idPrefix` names the mount: the phone's card keeps `r3-phone-next`, the desktop board's is `r3-next`. */
export function PhoneNextCard({ stops, nowClock, idPrefix = "r3-phone-next", className = "mt-3" }: { stops: readonly any[]; nowClock?: string; idPrefix?: string; className?: string }) {
  const now = nowClock ?? `${String(new Date().getHours()).padStart(2, "0")}:${String(new Date().getMinutes()).padStart(2, "0")}`;
  const upcoming = (stops ?? [])
    .filter((s: any) => typeof s?.startTime === "string" && s.startTime.length >= 5)
    .map((s: any) => ({ stop: s, time: s.startTime as string }))
    .filter(({ time }) => time.slice(0, 5) >= now)
    .sort((a, b) => a.time.localeCompare(b.time))[0];
  if (!upcoming) return null;
  return (
    <section className={`${className} rounded-xl p-4 text-white`} style={{ backgroundColor: BOARD_CTA }} data-testid={idPrefix}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] opacity-80" data-testid={`${idPrefix}-label`}>
        NEXT
      </p>
      <p className="mt-1 text-[16px] font-semibold" data-testid={`${idPrefix}-name`}>
        <BreakableText text={String(upcoming.stop?.name ?? upcoming.stop?.title ?? "")} /> · {upcoming.time.slice(0, 5)}
      </p>
    </section>
  );
}

export function PhoneBack({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" aria-label="Back" onClick={onClick} className={`${HIT} w-11 rounded-lg text-foreground`} data-testid="r3-phone-back">
      <ArrowLeft className="mx-auto h-5 w-5" />
    </button>
  );
}
