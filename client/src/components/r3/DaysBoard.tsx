/**
 * R3 P1 - the V1 days board (`board-V1-days-board-1280.png`).
 *
 * Ideas FIRST, then one 180px column per day, each stop a card with its handle and menu, and a dashed Add at every
 * column's foot. The grouping is `r3Columns` (the `r3Stops` source), so the board and the footer count one list.
 *
 * U9: the menu is `StopMenu` (owner: Details, Move, Remove; expert: Details only), a stop can carry one "asked for"
 * tag, and a removed stop is filtered out while its 10 seconds run. Board text only, all DRAFT.
 */
import { GroupHeartsLine } from "@/components/interests/InterestSignal";
import { popularWithGroupItemIds } from "@shared/content-interests";
import { stopCoverPhoto } from "@/lib/r3-stop-source";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { LegLine, TightNote } from "@/components/r3/LegLine";
import { r3LegRows } from "@/lib/r3-logistics";
import { GripVertical, Lock, Plus } from "lucide-react";
import { BreakableText } from "@/components/BreakableText";
import { BOARD_FILL, BOARD_INK, BOARD_LINE, BOARD_TEXT } from "@/components/r3/tokens";
import { FixedDayControl } from "@/components/plan/FixedPlanControls";
import { DayBusyBusLine } from "@/components/plan/DayBlock";
import { busyBusDayLine } from "@shared/busy-bus";
import { r3FixedStopNote, type R3FixedTime } from "@/lib/r3-occasion-columns";
import { itemTypeIcon } from "@/lib/item-type-icon";
import type { FixedPlanView } from "@/lib/fixed-plan";
import type { SlipData } from "@/components/plancard/SlipView";
import { r3Columns, r3Ideas } from "@/lib/r3-surface";
import { r3StopIsBookable } from "@/lib/r3-no-dates";
import { bookLabel } from "@/lib/plan-actions";
import { r3WhoBadge } from "@/lib/r3-occasion-chrome";
import { StopMenu, type StopMenuEntry } from "@/components/r3/StopMenu";
import { MoveStopSheet } from "@/components/plan/MoveStopSheet";
import { stopStateFor, stopStateTagLabel, type StopState, type QuoteForState } from "@/lib/r3-stop-state";
import { READINESS_COPY } from "@/lib/r3-readiness";
import { R3_LANDING_COPY } from "@/lib/r3-facts";
import { orderDayColumns } from "@/lib/r3-landing";
import { ToBookCta } from "@/components/r3/ToBookCta";

function stopTime(stop: any): string {
  const raw = stop?.startTime ?? stop?.time ?? null;
  if (typeof raw !== "string" || !raw) return "";
  return raw.slice(0, 5);
}

/** A one-day plan is the day view: one wide card, so a leg line fits on one line between two stops. */
const DAY_VIEW_COLUMN = { width: 360, minWidth: 360 } as const;
const COLUMN = { width: 180 } as const;

/** V5 names the day by its weekday ("Pinned to Tue"), so both boards pass the same word. */
import { AI_PLANNER_COPY, daySlotChips, stopSourceBadge, type AddSlot, type AiPlannerPreview } from "@/lib/ai-planner";
export function weekdayOf(column: { shortLabel?: string; label?: string }): string {
  const short = String(column?.shortLabel ?? "").trim();
  if (short) return short.split(/\s+/)[0];
  return String(column?.label ?? "").split(/\s+/)[0] ?? "";
}

export function DaysBoard({
  data,
  role,
  quotes,
  hiddenIds,
  groupHearts = null,
  onDetails,
  onRemove,
  onMoveRequested,
  noDates = false,
  whoBadges = false,
  partySize = null,
  tripId,
  fixedTimes = [],
  fixedPlan = null,
  onFixedTime,
  onAddDay,
  daySlots = null,
  onAddIdea,
  isOwner = false,
  onBookStop,
  onMoveIdea,
  onlyDay = null,
  todayDay = null,
}: {
  /** On the trip's dates: today's column is drawn first and outlined, and past days go last. */
  todayDay?: number | null;
  data: SlipData;
  /** Only the owner has quotes to read, so only the owner is told a stop is still to book. */
  isOwner?: boolean;
  /** Opens the booking step for one stop. Absent when the viewer cannot book from here. */
  onBookStop?: (stop: any) => void;
  /** Opens the move sheet for an idea. Absent when the viewer cannot edit. */
  onMoveIdea?: (idea: any) => void;
  /** A phone shows one section at a time: a day number, 0 for Ideas, null for every column. */
  onlyDay?: number | null;
  tripId?: string;
  onAddDay?: (day: number, slot?: AddSlot) => void;
  /** Each day's open slots, from the AI planner preview. Absent: no slot chips are drawn. */
  daySlots?: AiPlannerPreview["slots"] | null;
  onAddIdea?: () => void;
  fixedTimes?: readonly R3FixedTime[];
  fixedPlan?: FixedPlanView | null;
  onFixedTime?: (line: R3FixedTime) => void;
  role?: string | null;
  quotes?: readonly QuoteForState[];
  hiddenIds?: ReadonlySet<string>;
  /** Anonymous share-link hearts per stop (owner only). Null draws nothing. */
  groupHearts?: Readonly<Record<string, number>> | null;
  onDetails?: (stop: any, dayLabel: string, trigger?: HTMLElement | null) => void;
  onRemove?: (stop: any, dayLabel: string) => void;
  onMoveRequested?: (stop: any) => void;
  /** U12 (V34): with no dates a bookable stop draws Book OFF, with the one line that says why. */
  noDates?: boolean;
  /** V18 group getaway: each stop says who is going (`everyone` / `{n} of {n}`). */
  whoBadges?: boolean;
  /** The plan's stated party, the badge's denominator. Unstated ⇒ every badge says `everyone`. */
  partySize?: number | null;
}) {
  const columns = r3Columns(data);
  // The legs between stops and the too-tight notes, from the shared getting-there rule.
  const legRows = useMemo(() => r3LegRows(data, columns), [data]);
  const popularStops = useMemo(() => new Set(popularWithGroupItemIds(groupHearts)), [groupHearts]);
  const ideas = r3Ideas(data);
  const [moveStop, setMoveStop] = useState<any | null>(null);
  // REVIEW FIX (Days and map at 1280): the columns scroll sideways, and a fade on the right edge is the sign that a
  // day is off-screen. It shows only while there is more to the right, so a board that fits is left unshaded.
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [fadeRight, setFadeRight] = useState(false);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const sync = () => setFadeRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 8);
    sync();
    el.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync);
    return () => {
      el.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
    };
  }, [columns.length, ideas.length]);

  return (
    <div className="relative min-w-0" data-testid="r3-days-board-wrap">
    <div ref={scrollRef} className={onlyDay != null ? "mt-3 flex flex-col gap-3" : "mt-4 flex items-start gap-3 overflow-x-auto pb-1"} data-testid="r3-days-board">
      {/* Ideas first (board V1): heading, "{n} · no day yet", its cards, and a dashed Add. Empty = heading + Add only. */}
      {onlyDay == null || onlyDay === 0 ? (
      <section
        className="shrink-0 rounded-xl border border-border bg-card p-3"
        style={onlyDay != null ? undefined : COLUMN}
        data-testid="r3-ideas-column"
      >
        <header className="flex items-baseline justify-between gap-1">
          <p className="text-[12px] font-semibold" style={{ color: BOARD_INK }} data-testid="r3-ideas-title">Ideas</p>
          <span className="text-[11px] text-muted-foreground" data-testid="r3-ideas-count">{`${ideas.length} · no day yet`}</span>
        </header>
        <div className="mt-2 space-y-2">
          {ideas.map((idea: any, i: number) => (
            <article key={idea?.id ?? `idea-${i}`} className="rounded-lg border bg-card p-2" style={{ borderColor: BOARD_LINE }} data-testid="r3-idea-card">
              <div className="flex items-start gap-1">
                <GripVertical className="mt-0.5 h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                {(() => { const Icon = itemTypeIcon(idea); return <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: BOARD_INK }} aria-hidden="true" />; })()}
                <p className="min-w-0 flex-1 text-[13px] font-medium leading-snug text-foreground">{String(idea?.name ?? idea?.title ?? "")}</p>
              </div>
              {onMoveIdea ? (
                <button type="button" className="mt-1 min-h-9 text-[12px] font-semibold underline underline-offset-2" style={{ color: BOARD_INK }} onClick={() => onMoveIdea(idea)} data-testid="r3-idea-move">
                  {READINESS_COPY.moveToDay}
                </button>
              ) : null}
            </article>
          ))}
          {onAddIdea ? (
            <button type="button" className="flex min-h-11 w-full items-center justify-center gap-1 rounded-lg border border-dashed text-[12px] text-muted-foreground" style={{ borderColor: BOARD_LINE }} onClick={onAddIdea} data-testid="r3-ideas-add">
              <Plus className="h-3 w-3" /> Add
            </button>
          ) : null}
        </div>
      </section>
      ) : null}

      {orderDayColumns(columns, todayDay).filter((c) => onlyDay == null || c.day === onlyDay).map((col) => {
        // Ruling 7 (Dec 9): leg lines belong to the day view. Side-by-side day columns carry only the too-tight note.
        const dayView = onlyDay != null || columns.length === 1;
        const isToday = todayDay != null && col.day === todayDay;
        const stops = col.stops.filter((s: any) => !hiddenIds?.has(String(s?.id ?? "")));
        const fixed = fixedTimes.filter((f) => f.dayKey === col.dateKey);
        const rows = [
          ...fixed.map((f) => ({ fixed: f as R3FixedTime | null, stop: null as any, i: 0, time: f.hour })),
          ...stops.map((stop: any, i: number) => ({ fixed: null as R3FixedTime | null, stop, i, time: stopTime(stop) })),
        ].sort((a, b) => {
          const at = a.time ? a.time.slice(0, 5) : "";
          const bt = b.time ? b.time.slice(0, 5) : "";
          if (at && bt && at !== bt) return at.localeCompare(bt);
          if (!!a.fixed !== !!b.fixed) return a.fixed ? -1 : 1;
          return a.i - b.i;
        });
        return (
        <section
          key={col.day}
          className="shrink-0 rounded-xl border border-border bg-card p-3"
          style={{ ...(onlyDay != null ? {} : columns.length === 1 ? DAY_VIEW_COLUMN : COLUMN), ...(isToday ? { borderColor: BOARD_INK, boxShadow: `inset 0 0 0 1px ${BOARD_INK}` } : {}) }}
          data-testid="r3-day-column"
          data-day={col.day}
          data-today={isToday ? "true" : undefined}
          data-past={todayDay != null && col.day < todayDay ? "true" : undefined}
        >
          <header className="flex items-baseline justify-between gap-1">
            <p className="text-[12px] font-semibold" style={{ color: BOARD_INK }} data-testid="r3-day-label">{isToday ? `${R3_LANDING_COPY.today} \u00B7 ${col.label}` : col.label}</p>
            <span className="text-[11px] text-muted-foreground" data-testid="r3-day-count">{`${col.stops.length} ${col.stops.length === 1 ? "stop" : "stops"}`}</span>
          </header>
          <DayBusyBusLine
            dayKey={String(col.day)}
            text={col.busyBus ? busyBusDayLine(col.busyBus as any) : null}
            className="mt-0.5 text-[12px] text-muted-foreground"
          />
          {tripId ? <FixedDayControl tripId={tripId} view={fixedPlan} day={col.day} /> : null}
          <div className="mt-2 space-y-2">
            {rows.map((row) => {
              if (row.fixed) {
                const fixedLine = row.fixed;
                const inner = (
                  <>
                    <Lock className="h-3.5 w-3.5 shrink-0" style={{ color: BOARD_INK }} aria-label="Fixed time" />
                    <span className="shrink-0 text-[12px] font-bold tabular-nums" style={{ fontFamily: "'Geist Mono', ui-monospace, monospace", color: BOARD_INK }}>{fixedLine.hour}</span>
                    <span className="min-w-0 flex-1 truncate text-[13px] font-semibold" style={{ color: BOARD_INK }}>{fixedLine.label}</span>
                  </>
                );
                const shared = {
                  className: "flex min-h-10 w-full items-center gap-2 rounded-md border-l-[3px] px-2 text-left",
                  style: { backgroundColor: BOARD_FILL, borderLeftColor: BOARD_INK },
                  "data-testid": "r3-hour-fixed",
                  "data-compact": "true",
                  "data-fixed-kind": fixedLine.fixedKind,
                  "data-fixed-anchor": fixedLine.anchorId,
                } as const;
                return onFixedTime ? (
                  <button key={`fixed-${fixedLine.anchorId}`} type="button" {...shared} onClick={() => onFixedTime(fixedLine)}>{inner}</button>
                ) : (
                  <div key={`fixed-${fixedLine.anchorId}`} {...shared}>{inner}</div>
                );
              }
              const stop = row.stop;
              const i = row.i;
              const state: StopState | null = stopStateFor(stop, quotes);
              const clash = r3FixedStopNote(stop, fixedTimes, col.dateKey);
              const legRow = legRows.get(String(stop?.id ?? ""));
              return (
                <Fragment key={stop?.id ?? `${col.day}-${i}`}>
                {dayView && legRow ? <LegLine row={legRow} /> : null}
                <article className="rounded-lg border bg-card p-2" style={{ borderColor: BOARD_LINE }} data-testid="r3-stop-card" data-stop-id={String(stop?.id ?? "")}>
                  {(() => {
                    const cover = stopCoverPhoto(stop);
                    const timeRow = (
                      <div className="flex items-center gap-1">
                        {(() => { const Icon = itemTypeIcon(stop); return <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: BOARD_INK }} aria-hidden="true" />; })()}
                        <p className="text-[11px] text-muted-foreground" data-testid="r3-stop-time">{stopTime(stop)}</p>
                      </div>
                    );
                    const details = (
                      <>
                      <div className="flex flex-wrap items-start gap-x-1 gap-y-1">
                        {/* The name keeps at least 70% of the column: a tag that cannot fit beside it drops underneath,
                            and the name never yields width to it (so it never sets one letter per line). */}
                        <p className="min-w-[70%] flex-1 text-[13px] font-medium leading-snug text-foreground" data-testid="r3-stop-name"><BreakableText text={String(stop?.name ?? stop?.title ?? "")} /></p>
                        {state ? (
                          <span className="mt-0.5 max-w-full shrink-0 whitespace-normal break-normal rounded-full px-1.5 py-0.5 text-left text-[10px] leading-tight" style={{ backgroundColor: "rgba(0,0,0,0.05)", color: BOARD_TEXT }} data-testid="r3-stop-state" data-state={state}>
                            {stopStateTagLabel(state)}
                          </span>
                        ) : null}
                      </div>
                      {stopSourceBadge(stop) ? (
                        <p className="mt-0.5 text-[11px] text-muted-foreground" data-testid="r3-stop-source-badge" data-source-kind={String(stop?.sourceKind ?? "")}>{stopSourceBadge(stop)}</p>
                      ) : null}
                      <GroupHeartsLine hearts={groupHearts?.[String(stop?.id ?? "")]} popular={popularStops.has(String(stop?.id ?? ""))} />
                      {/* The overlap note reads before the booking line: it explains why the time needs a look. */}
                      {clash ? <p className="mt-1 text-[12px] text-[color:var(--coral-text)]" data-testid="r3-stop-fixed-note">{clash}</p> : <TightNote row={legRow} />}
                      <ToBookCta stop={stop} quotes={quotes} isOwner={isOwner} hasDates={!noDates} onBookStop={onBookStop} testId="r3-stop" />
                      {whoBadges ? (
                        <p className="mt-1 w-fit rounded-full px-1.5 py-0.5 text-[10px] leading-tight" style={{ backgroundColor: "rgba(0,0,0,0.05)", color: BOARD_TEXT }} data-testid="r3-who-badge">
                          {r3WhoBadge(stop, partySize)}
                        </p>
                      ) : null}
                      {/* A stop that is already booked is not waiting on dates: it showed a disabled Book and
                          "Add dates to book." beside its own Booked tag. `state` is `stopStateFor`, which
                          `ToBookCta`'s `bookingStateFor` also delegates to, so both controls read one booked
                          fact and the prompt is left to a stop that still needs booking. */}
                      {noDates && r3StopIsBookable(stop) && state !== "booked" ? (
                        <div className="mt-1.5">
                          <button
                            type="button"
                            disabled
                            className="min-h-9 rounded-lg border px-2.5 py-1 text-[11px] font-medium opacity-60"
                            style={{ borderColor: BOARD_LINE, color: BOARD_TEXT }}
                            data-testid="r3-stop-book"
                            data-book-blocked="dates"
                          >
                            {bookLabel("instant")}
                          </button>
                          <p className="mt-0.5 text-[11px] text-muted-foreground" data-testid="r3-stop-book-reason">
                            Add dates to book.
                          </p>
                        </div>
                      ) : null}
                      </>
                    );
                    const menu = (
                    <StopMenu
                      role={role}
                      variant="desktop"
                      stopId={String(stop?.id ?? "")}
                      onSelect={(entry: StopMenuEntry, trigger) => {
                        if (entry === "details") onDetails?.(stop, weekdayOf(col), trigger);
                        else if (entry === "move") setMoveStop(stop);
                        else if (entry === "remove") onRemove?.(stop, col.label);
                      }}
                    />
                    );
                    // Licensed photos only. With a photo, the thumbnail shares the top row with the time and the
                    // menu, and the name gets the card's full width underneath, so a narrow column never squeezes
                    // it to a word or two. A stop with no photo keeps the row it had.
                    return cover ? (
                      <div data-testid="r3-stop-row" data-layout="stacked">
                        <div className="flex items-center gap-1.5">
                          <GripVertical className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                          {/* The thumbnail opens the stop's sheet, where the photo, its credit and the full-size view live. */}
                          <button type="button" aria-label={String(stop?.name ?? stop?.title ?? "")} className="h-11 w-11 shrink-0 overflow-hidden rounded-lg" onClick={(e) => onDetails?.(stop, weekdayOf(col), e.currentTarget)} data-testid="r3-stop-thumb">
                            <img src={cover.url} alt="" loading="lazy" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
                          </button>
                          <div className="min-w-0 flex-1">{timeRow}</div>
                          {menu}
                        </div>
                        <div className="mt-1.5 min-w-0">{details}</div>
                      </div>
                    ) : (
                      <div className="flex items-start gap-1" data-testid="r3-stop-row" data-layout="inline">
                        <GripVertical className="mt-0.5 h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          {timeRow}
                          {details}
                        </div>
                        {menu}
                      </div>
                    );
                  })()}
                </article>
                </Fragment>
              );
            })}
            {col.stops.length === 0 && fixed.length === 0 ? <p className="text-[12px] text-muted-foreground" data-testid="r3-day-empty">Nothing here yet</p> : null}
            {onAddDay && daySlotChips(daySlots, col.day).length > 0 ? (
              <div data-testid="r3-day-slots">
                <p className="text-[11px] text-muted-foreground">{AI_PLANNER_COPY.openSlot}</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {daySlotChips(daySlots, col.day).map((chip) => (
                    <button
                      key={chip.slot}
                      type="button"
                      className="min-h-11 rounded-lg border border-dashed px-2.5 text-[12px] text-muted-foreground"
                      style={{ borderColor: BOARD_LINE }}
                      onClick={() => onAddDay(col.day, chip.slot)}
                      data-testid={`r3-day-slot-${chip.slot}`}
                    >
                      {chip.meal ? chip.label : `+ ${chip.label}`}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {onAddDay ? (
              <button type="button" className="flex min-h-11 w-full items-center justify-center gap-1 rounded-lg border border-dashed text-[12px] text-muted-foreground" style={{ borderColor: BOARD_LINE }} onClick={() => onAddDay(col.day)} data-testid="r3-day-add">
                <Plus className="h-3 w-3" /> Add
              </button>
            ) : null}
            {/* Board-landing (7): an empty day offers the ideas the plan already holds, so they stop waiting unseen. */}
            {col.stops.length === 0 && fixed.length === 0 && ideas.length > 0 ? (
              <button
                type="button"
                className="mt-1 w-full text-left text-[12px] font-medium underline underline-offset-2"
                style={{ color: BOARD_INK }}
                data-testid="r3-day-ideas"
                data-count={ideas.length}
                onClick={() => document.querySelector('[data-testid="r3-ideas-column"]')?.scrollIntoView({ behavior: "smooth", block: "center" })}
              >
                {R3_LANDING_COPY.pickFromIdeas(ideas.length)}
              </button>
            ) : null}
          </div>
        </section>
        );
      })}

      {moveStop ? (
        <MoveStopSheet
          itemId={String(moveStop.id)}
          stopName={String(moveStop.name ?? moveStop.title ?? "")}
          currentDay={Number(moveStop.dayNumber ?? 1)}
          time={String(moveStop.startTime ?? "") || null}
          timeEditable={false}
          booked={!!moveStop.booking}
          days={columns.map((c) => ({ dayNumber: c.day, label: c.label })) as any}
          pending={false}
          onMove={(body: any) => {
            onMoveRequested?.({ ...moveStop, dayNumber: body.dayNumber, pickedStartTime: body.startTime });
            setMoveStop(null);
          }}
          onClose={() => setMoveStop(null)}
        />
      ) : null}
    </div>
    {fadeRight && onlyDay == null ? (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 w-12"
        style={{ background: "linear-gradient(to right, transparent, hsl(var(--background)))" }}
        data-testid="r3-days-fade"
      />
    ) : null}
    </div>
  );
}
