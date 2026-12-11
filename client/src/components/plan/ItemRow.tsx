/**
 * `ItemRow` — the ONE item renderer (surface spec v1.2 §3 / §10, R-c; step 1, ledger
 * `2026-10-03-surface-step1-item-row`). Replaces the slip's `SlipItemRow` now; the Trip Card's
 * `ActivitiesSection` rows and the Workstation's `ItemsEditorPanel` rows move onto it in steps 6–7.
 *
 * THE CONTRACT IS DECLARED IN FULL; ONLY WHAT THE SLIP NEEDS TODAY IS DRAWN. `routing` and `suggestion`
 * are accepted and not rendered yet (step 7 draws them); `upsell` draws its one line (row 179); `mode: "read"` draws the
 * row without its ⋯ menu — its booking chip and "Message host" arrive with the Trip Card in step 6.
 *
 * WHAT A ROW SAYS, top to bottom (edit mode):
 *   time · title                                   ⋯ (Swap · Move · Remove · Ask a local about this
 *   place line — a Google-located ward/area, or       · Find a host · Build my days around this)
 *     the words a person typed; NEVER AI text
 *   facts line — "<Wkd> · <hours> · <source> · checked <d Mon>" (or "Hours not checked yet", GH-1)
 *   booking line — only when a real booking says something
 *   expert note — `ExpertNote`, with the follow-up thread under it
 * No routing pill, no kind chip, no origin chip, and no per-item checkout control (R-l): the draft is
 * a plan, not a basket.
 */
import { SET_AS_STAY_LABEL } from "@shared/where-to-stay";
import { ASK_EXPERT_COPY } from "@/lib/ask-expert-copy";
import { MOVE_STOP_COPY } from "@/lib/move-stop";
import type { UpsellLine as UpsellLineDto } from "@shared/upsell-line";
import { UpsellLine } from "./UpsellLine";
import type { ReactNode } from "react";
import { AlertTriangle, BadgeCheck, CheckCircle2, Circle, Clock, Lock, MoreHorizontal, Navigation } from "lucide-react";
import { Link } from "wouter";
import { isInAppHref, stopDetailHref } from "@/lib/plan-stop-links";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { FactView } from "@shared/content-facts";
import type { PlanCardActivity } from "@/components/plancard/plancard-types";
import { factsLineParts, itemClosingWarning, itemFactsLine, itemPlaceLine, itemTimedEntryWarning, sourcedLineSuffix } from "@/lib/place-facts";
import { HOURS_NOT_CHECKED_YET_LABEL } from "@/lib/plancard-refetch";
import type { WaitingLine } from "@shared/fact-review";

/** CS-1 item 2: the hours line's words — the server's expired-hours line with its link, else GH-1's plain label. */
function WaitingText({ line }: { line?: WaitingLine | null }) {
  if (!line) return <>{HOURS_NOT_CHECKED_YET_LABEL}</>;
  if (!line.url || !line.linkText) return <>{line.text}</>;
  const [before, after] = line.text.split(line.linkText);
  return (
    <>
      {before}
      <a href={line.url} target="_blank" rel="noopener noreferrer" className="underline">
        {line.linkText}
      </a>
      {after}
    </>
  );
}

/** CS-1 item 3: the stop's last entry waits for review. The link is the source's top-level page, or none. */
function LastEntryWaiting({ id, line }: { id: string; line: WaitingLine }) {
  const [before, after] = line.text.split(line.linkText);
  return (
    <p className="mt-0.5 text-xs text-muted-foreground" data-testid={`slip-item-last-entry-waiting-${id}`}>
      {before}
      {line.url ? (
        <a href={line.url} target="_blank" rel="noopener noreferrer" className="underline">
          {line.linkText}
        </a>
      ) : (
        line.linkText
      )}
      {after}
    </p>
  );
}
import { AnchorRow, anchorLabel } from "./AnchorRow";
import { ExpertNote } from "./ExpertNote";
import { PlacePhoto } from "./PlacePhoto";
import type { PhotoView } from "@shared/place-photos";
import { planItemDomId } from "@shared/plan-jump-targets";
import { usePlanRowLook } from "./row-look";
import { BoardRowFrame, boardDotFor } from "./BoardRowFrame";
import { placeholderStopReason } from "@/lib/plan-placeholder";
import { slipRsvpByLine } from "@/lib/guest-landing";

export type ItemRowMode = "edit" | "read";
export type ItemRowRole = "traveler" | "expert";
export type ItemRowRouting = "own" | "with_expert";

/** The ⋯ menu's actions. An absent handler is an absent entry — never a greyed one (§13). */
export interface ItemRowMenu {
  /** R322 (Workstation, role expert): open this stop's edit panel (day, location, expert note, …). */
  onEdit?: () => void;
  /** R322: add a stop of the expert's own after this one (the folded-in `InlineAddItemForm`). */
  onAddAfter?: () => void;
  /** Smoke 7 item 4: a question is already saved on this row ⇒ the entry reads "See your question". */
  askLocalSaved?: boolean;
  onSwap?: () => void;
  /** A2 (Leon, Nov 20): open the Move sheet - another day, keeping the time or picking one. */
  onMove?: () => void;
  onMoveUp?: (() => void) | null;
  onMoveDown?: (() => void) | null;
  onRemove?: () => void;
  onAskLocal?: () => void;
  /** Step 7b (R323, §12 step 1): "Book this for me" — the ONE handoff chooser, this stop ticked. */
  onBookForMe?: () => void;
  /** Generic items only: the existing search, with the category preset. */
  findHostHref?: string | null;
  /** Step 5: on the slip, "Find a host" opens the map's Browse layer filtered to the item's category. */
  onFindHost?: () => void;
  onBuildAround?: () => void;
  /** Smoke 9 S9-2 amendment: a hand-added lodging item becomes the plan's stay. */
  onSetAsStay?: () => void;
  /** R-ah: "Keep this" (unlocked) / "Unlock" (locked) — the owner's own lock. */
  onToggleLock?: () => void;
  /** Step 6 R-ap: ⋯ → Details opens the `ItemSheet`. */
  onDetails?: () => void;
}

export interface ItemRowProps {
  item: PlanCardActivity;
  /** The item's facts, each with its `checkedAt`. */
  facts?: readonly FactView[];
  /** The plan day's date — the facts line reads THAT day's weekday, and none without it (§13). */
  dateIso?: string | null;
  /** S9-6: the plan's zone (`trips.timezone`) — the facts line's "checked" day is read in it. */
  timeZone?: string | null;
  mode: ItemRowMode;
  role: ItemRowRole;
  /** The line a booking note says ("Payment didn't go through", "Under review — …"); null ⇒ nothing. */
  bookingState?: string | null;
  /**
   * Row PS-6 (Leon, Nov 2 §3): the slip's booked tick — an icon after the title, labelled "Booked", with no reference
   * and no partner name. Distinct from the Trip Card's visited tick (a button before the title).
   */
  booked?: boolean;
  /** Row PS-6: the Trip Card's booking copy for this stop. When present it is drawn in place of the booking line. */
  bookingCopy?: ReactNode;
  /** Declared for step 7 (handoff); not drawn in step 1. */
  routing?: ItemRowRouting;
  expertNote?: { note: string; author: string | null; neighbourhood?: string | null; followUp?: ReactNode } | null;
  /** Declared for step 7 (suggestions); not drawn in step 1. */
  suggestion?: unknown;
  /**
   * Row 179: the item's "Add X for this leg" line from the on-trip upsell read, with the browse link the caller built.
   * Absent ⇒ nothing is drawn.
   */
  upsell?: { line: UpsellLineDto; href: string; onClick?: () => void } | null;
  /**
   * This row is a fixed point; `fromTool` names where it was fixed. Anchors carry no Move. A null
   * `fromTool` is a TRAVEL row nothing has fixed yet (step 2 addendum: an AI arrival/departure item
   * standing in for the placeholder) — glyph and `action`, no "fixed" label. `time` overrides the
   * item's own (a flight's time); `detail` is one line under the title (what the flight is).
   */
  anchor?: {
    fromTool: string | null;
    time?: string | null;
    action?: { label: string; onClick: () => void } | null;
    detail?: string | null;
    /** S10-4: a travel row's title is the anchor's ("Arrival in Kyoto"), never the model's. */
    title?: string | null;
  } | null;
  /** The place-facts run is still checking this stop. */
  /** GH-1: draw "Hours not checked yet" where the hours line would go (`showsHoursNotChecked`). */
  hoursNotChecked?: boolean;
  /** CS-1 item 3: "Last entry not checked yet. See <Place>'s official site before you go." — the server's line. */
  lastEntryWaiting?: WaitingLine | null;
  /** CS-1 item 2: "Hours not checked yet. See the official site for <Place> before you go." — the server's line, drawn in
   *  place of the plain "Hours not checked yet" once the stop's stored official hours have expired. */
  hoursWaiting?: WaitingLine | null;
  menu?: ItemRowMenu | null;
  highlighted?: boolean;
  rowRef?: (el: HTMLDivElement | null) => void;
  /** Under the booking line: the owner's one booking action ("View booking" / "Try again"). */
  bookingAction?: ReactNode;
  /** Inline panels the menu opens (the edit form, the remove confirmation). */
  children?: ReactNode;
  /** Step 6 R-ap: tapping the title (or the photo) opens the stop's `ItemSheet`. */
  onOpenDetails?: () => void;
  /** Step 6 R-aq: a thumbnail — Trip Card today rows only (none on slip rows, versions or the map). */
  photo?: PhotoView | null;
  /** Step 6 R-ay: read mode's Navigate — a Google Maps directions deep link, no API call. */
  navigateHref?: string | null;
  /** Handoff board: an expert holds this stop's pen ("with Ana"). Board look only; null otherwise. */
  pen?: { who: string } | null;
  /** Handoff board: the owner's other stops while an expert holds the pen ("yours to edit"). */
  yoursToEdit?: boolean;
  /** R297: the Trip Card's today rows — the traveler's own "visited" tick (device-local, no write). */
  visited?: { checked: boolean; onToggle: () => void } | null;
  /**
   * ST-1 (ledger `2026-10-12-st1-stop-time-edit`): the owner's time editor on the slip — `cell` replaces the
   * time text (a button, at least 44px tall), `panel` sits under the title. Absent ⇒ the row is unchanged.
   */
  timeEdit?: { cell: ReactNode; panel: ReactNode } | null;
}

export function ItemRow(props: ItemRowProps) {
  const { item: a, facts, dateIso = null, timeZone = null, mode, anchor = null, menu = null, highlighted = false } = props;
  const place = itemPlaceLine(facts, a, timeZone);
  const factsLine = itemFactsLine(facts, dateIso, timeZone);
  // P0-e addition 7: the planned time against the shown hours fact's closing time, named with its source.
  const closing = itemClosingWarning(facts, dateIso, { time: a.time, endTime: (a as any).endTime, durationMinutes: (a as any).durationMinutes }, timeZone);
  // FB-1 step 5c: entry needs a timed slot, linked to the official site.
  const timedEntry = itemTimedEntryWarning(facts, timeZone);
  const showMenu = mode === "edit" && menu && hasAnyEntry(menu, !!anchor);
  const rsvpByLine = slipRsvpByLine(a.rsvpBy);
  const look = usePlanRowLook();
  if (look === "board") return <BoardItemRow {...props} place={place} factsLine={factsLine} closing={closing} timedEntry={timedEntry} showMenu={!!showMenu} />;

  const titleLine = (
    <p className={`font-medium flex items-start gap-1.5 ${props.visited?.checked ? "text-muted-foreground line-through" : "text-foreground"}`}>
      {props.visited ? (
        <button
          type="button"
          onClick={props.visited.onToggle}
          className={`flex-shrink-0 -my-1 p-1 ${props.visited.checked ? "text-green-600" : "text-muted-foreground/50 hover:text-muted-foreground"}`}
          title={props.visited.checked ? "Mark as not visited" : "Mark as visited"}
          aria-pressed={props.visited.checked}
          data-testid={`button-visited-${a.id}`}
        >
          {props.visited.checked ? <CheckCircle2 className="w-4 h-4" /> : <Circle className="w-4 h-4" />}
        </button>
      ) : null}
      {props.timeEdit && !anchor ? (
        <span className="text-muted-foreground font-normal">{props.timeEdit.cell}</span>
      ) : a.time ? (
        <span className="text-muted-foreground font-normal tabular-nums" data-testid={`slip-item-time-${a.id}`}>
          {a.time}
        </span>
      ) : null}
      {props.onOpenDetails ? (
        <button
          type="button"
          onClick={props.onOpenDetails}
          className="min-w-0 break-words text-left hover:underline underline-offset-2"
          data-testid={`slip-item-name-${a.id}`}
        >
          {a.name}
        </button>
      ) : (
        <span className="min-w-0 break-words" data-testid={`slip-item-name-${a.id}`}>{a.name}</span>
      )}
      {props.booked ? (
        <span role="img" aria-label="Booked" title="Booked" className="flex-shrink-0 mt-0.5 text-primary" data-testid={`slip-item-booked-${a.id}`}>
          <BadgeCheck className="h-4 w-4" aria-hidden="true" />
        </span>
      ) : null}
    </p>
  );

  const below = (
    <>
      {props.timeEdit && !anchor ? props.timeEdit.panel : null}
      {a.locked ? (
        <p className="inline-flex items-center gap-1 text-[11px] text-muted-foreground" data-testid={`slip-item-locked-${a.id}`}>
          <Lock className="w-3 h-3" aria-hidden="true" />
          {ITEM_LOCKED_LABEL}
        </p>
      ) : null}
      {rsvpByLine ? (
        <p className="text-xs text-muted-foreground" data-testid={`slip-item-rsvp-by-${a.id}`}>{rsvpByLine}</p>
      ) : null}
      {place ? (
        // S10-9: the same format and the same link as the facts line below — one sourced-line style.
        <p className="mt-0.5 text-xs text-muted-foreground" data-testid={`slip-item-place-${a.id}`}>
          {place.provenance && place.sourceUrl ? (
            <a href={place.sourceUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
              <span data-testid={`slip-item-address-${a.id}`}>{place.text}</span>
              {sourcedLineSuffix(place)}
            </a>
          ) : (
            <>
              <span data-testid={`slip-item-address-${a.id}`}>{place.text}</span>
              {sourcedLineSuffix(place)}
            </>
          )}
        </p>
      ) : null}
      {factsLine ? (
        <p className="mt-0.5 text-xs text-muted-foreground" data-testid={`slip-item-facts-${a.id}`}>
          {factsLine.sourceUrl ? (
            <a href={factsLine.sourceUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
              {factsLine.text}
            </a>
          ) : (
            factsLine.text
          )}
        </p>
      ) : props.hoursNotChecked ? (
        <p className="mt-0.5 text-xs text-muted-foreground italic" data-testid={`slip-item-hours-not-checked-${a.id}`}>
          <WaitingText line={props.hoursWaiting} />
        </p>
      ) : null}
      {closing ? <ClosingWarning id={a.id} closing={closing} /> : null}
      {timedEntry ? <ClosingWarning id={a.id} closing={timedEntry} testId={`slip-item-timed-entry-${a.id}`} /> : null}
      {props.lastEntryWaiting ? <LastEntryWaiting id={a.id} line={props.lastEntryWaiting} /> : null}
      {props.bookingCopy ? (
        props.bookingCopy
      ) : props.bookingState ? (
        <p className="mt-0.5 text-xs text-muted-foreground" data-testid={`slip-item-booking-${a.id}`}>
          {props.bookingState}
        </p>
      ) : null}
      {props.bookingAction ? <div className="mt-1.5">{props.bookingAction}</div> : null}
      {mode === "read" && props.navigateHref ? (
        <a
          href={props.navigateHref}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline"
          data-testid={`slip-item-navigate-${a.id}`}
        >
          <Navigation className="w-3 h-3" aria-hidden="true" />
          Navigate
        </a>
      ) : null}
      {props.expertNote ? (
        <ExpertNote
          note={props.expertNote.note}
          author={props.expertNote.author}
          neighbourhood={props.expertNote.neighbourhood ?? null}
          followUp={props.expertNote.followUp}
        />
      ) : null}
      {props.upsell ? <UpsellLine line={props.upsell.line} href={props.upsell.href} onClick={props.upsell.onClick} /> : null}
      {props.children}
    </>
  );

  return (
    <div
      ref={props.rowRef}
      id={planItemDomId(a.id)}
      className={`py-3 px-3 rounded-lg transition-shadow ${highlighted ? "ring-2 ring-primary/60 bg-primary/5" : ""}`}
      data-testid={`slip-item-${a.id}`}
      data-item-mode={mode}
    >
      <div className="flex items-start justify-between gap-2">
        {props.photo ? <PlacePhoto photo={props.photo} size="thumb" testId={`slip-item-photo-${a.id}`} onClick={props.onOpenDetails} /> : null}
        <div className="min-w-0 flex-1">
          {anchor ? (
            <AnchorRow
              id={a.id}
              time={anchor.time !== undefined ? anchor.time : a.time || null}
              title={anchor.title || a.name}
              fromTool={anchor.fromTool}
              action={anchor.action ?? null}
            >
              {anchor.detail ? (
                <p className="text-xs text-muted-foreground" data-testid={`slip-anchor-detail-${a.id}`}>
                  {anchor.detail}
                </p>
              ) : null}
              {below}
            </AnchorRow>
          ) : (
            <>
              {titleLine}
              {below}
            </>
          )}
        </div>
        {showMenu ? <ItemRowMenuButton id={a.id} menu={menu!} isAnchor={!!anchor} locked={!!a.locked} detailsHref={inAppDetailsHref(a)} /> : null}
      </div>
    </div>
  );
}


/**
 * LL-1 (Leon, Nov 13): the stop's OWN in-app page, or null. `stopDetailHref` names the row's page and
 * `isInAppHref` refuses anything outside the app, so a plan row can never become an external link; the
 * caller keeps today's sheet when this is null.
 */
function inAppDetailsHref(item: PlanCardActivity | null | undefined): string | null {
  const href = stopDetailHref(item as any);
  return href && isInAppHref(href) ? href : null;
}

function hasAnyEntry(m: ItemRowMenu, isAnchor: boolean): boolean {
  return !!(m.onEdit || m.onAddAfter || m.onDetails || m.onSwap || (!isAnchor && (m.onMove || m.onMoveUp || m.onMoveDown)) || m.onRemove || m.onToggleLock || m.onAskLocal || m.onBookForMe || m.findHostHref || m.onBuildAround || m.onSetAsStay);
}

/** The labels, ONCE (spec §3's order). */
export const ITEM_MENU_LABELS = {
  details: "Details",
  swap: "Swap",
  // A2: "Move" is `MOVE_STOP_COPY.menu` (Wording approved - Leon, Nov 20, 2026). Move up / Move down leave with A3.
  move: MOVE_STOP_COPY.menu,
  moveUp: "Move up",
  moveDown: "Move down",
  remove: "Remove",
  askLocal: ASK_EXPERT_COPY.button,
  seeQuestion: "See your question",
  findHost: "Find a host",
  buildAround: "Build my days around this",
  setAsStay: SET_AS_STAY_LABEL,
  lock: "Keep this",
  unlock: "Unlock",
  // R322: the Workstation's two expert entries (drawn first on that surface; the slip draws neither).
  edit: "Edit",
  addAfter: "Add a stop after this",
  // R323 (step 7b): the one handoff door, from the row.
  bookForMe: "Book this for me",
} as const;

/** R-ah: the row's own word for a locked item. Optimize, Regenerate and Build-around leave it in place. */
export const ITEM_LOCKED_LABEL = "Kept · Optimize and redrafts leave it in place";

function ItemRowMenuButton({ id, menu, isAnchor, locked, board = false, detailsHref = null }: { id: string; menu: ItemRowMenu; isAnchor: boolean; locked: boolean; board?: boolean; detailsHref?: string | null }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={
            board
              ? "inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-[var(--slip-radius-button)] text-[color:var(--slip-muted)] hover:bg-[color:var(--slip-wash)]"
              : "inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/50 hover:text-foreground"
          }
          aria-label="More actions"
          data-testid={`item-menu-${id}`}
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>
      </DropdownMenuTrigger>
      {/* Closes at once, with no fade: Edit opens a form in the row, and a fading menu would sit over it. */}
      <DropdownMenuContent align="end" className="data-[state=closed]:hidden data-[state=closed]:animate-none">
        {menu.onEdit ? (
          <DropdownMenuItem onSelect={menu.onEdit} data-testid={`item-menu-edit-${id}`}>{ITEM_MENU_LABELS.edit}</DropdownMenuItem>
        ) : null}
        {menu.onAddAfter ? (
          <DropdownMenuItem onSelect={menu.onAddAfter} data-testid={`item-menu-add-after-${id}`}>{ITEM_MENU_LABELS.addAfter}</DropdownMenuItem>
        ) : null}
        {/* LL-1 (Leon, Nov 13): Details goes to the stop's OWN in-app page when the item names one.
            IN-APP ONLY - `isInAppHref` refuses an outside URL, and that case keeps today's sheet, so a plan
            row never becomes an external link. Same label, same testid, same position. */}
        {menu.onDetails ? (
          detailsHref ? (
            <DropdownMenuItem asChild data-testid={`item-menu-details-${id}`}>
              <a href={detailsHref}>{ITEM_MENU_LABELS.details}</a>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={menu.onDetails} data-testid={`item-menu-details-${id}`}>{ITEM_MENU_LABELS.details}</DropdownMenuItem>
          )
        ) : null}
        {menu.onSwap ? (
          <DropdownMenuItem onSelect={menu.onSwap} data-testid={`item-menu-swap-${id}`}>{ITEM_MENU_LABELS.swap}</DropdownMenuItem>
        ) : null}
        {!isAnchor && menu.onMove ? (
          <DropdownMenuItem onSelect={menu.onMove} data-testid={`item-menu-move-${id}`}>{ITEM_MENU_LABELS.move}</DropdownMenuItem>
        ) : null}
        {!isAnchor && menu.onMoveUp ? (
          <DropdownMenuItem onSelect={menu.onMoveUp} data-testid={`item-menu-move-up-${id}`}>{ITEM_MENU_LABELS.moveUp}</DropdownMenuItem>
        ) : null}
        {!isAnchor && menu.onMoveDown ? (
          <DropdownMenuItem onSelect={menu.onMoveDown} data-testid={`item-menu-move-down-${id}`}>{ITEM_MENU_LABELS.moveDown}</DropdownMenuItem>
        ) : null}
        {menu.onToggleLock ? (
          <DropdownMenuItem onSelect={menu.onToggleLock} data-testid={`item-menu-lock-${id}`}>
            {locked ? ITEM_MENU_LABELS.unlock : ITEM_MENU_LABELS.lock}
          </DropdownMenuItem>
        ) : null}
        {menu.onRemove ? (
          <DropdownMenuItem onSelect={menu.onRemove} data-testid={`item-menu-remove-${id}`}>{ITEM_MENU_LABELS.remove}</DropdownMenuItem>
        ) : null}
        {(menu.onAskLocal || menu.onBookForMe || menu.findHostHref || menu.onBuildAround || menu.onSetAsStay) && (menu.onSwap || menu.onRemove || menu.onToggleLock || menu.onMoveUp || menu.onMoveDown) ? (
          <DropdownMenuSeparator />
        ) : null}
        {menu.onAskLocal ? (
          <DropdownMenuItem onSelect={menu.onAskLocal} data-testid={`item-menu-ask-local-${id}`}>{menu.askLocalSaved ? ITEM_MENU_LABELS.seeQuestion : ITEM_MENU_LABELS.askLocal}</DropdownMenuItem>
        ) : null}
        {menu.onBookForMe ? (
          <DropdownMenuItem onSelect={menu.onBookForMe} data-testid={`item-menu-book-for-me-${id}`}>{ITEM_MENU_LABELS.bookForMe}</DropdownMenuItem>
        ) : null}
        {menu.findHostHref && menu.onFindHost ? (
          <DropdownMenuItem onSelect={menu.onFindHost} data-testid={`item-menu-find-host-${id}`}>
            {ITEM_MENU_LABELS.findHost}
          </DropdownMenuItem>
        ) : menu.findHostHref ? (
          <DropdownMenuItem asChild data-testid={`item-menu-find-host-${id}`}>
            <Link href={menu.findHostHref}>{ITEM_MENU_LABELS.findHost}</Link>
          </DropdownMenuItem>
        ) : null}
        {menu.onSetAsStay ? (
          <DropdownMenuItem onSelect={menu.onSetAsStay} data-testid={`item-menu-set-as-stay-${id}`}>{ITEM_MENU_LABELS.setAsStay}</DropdownMenuItem>
        ) : null}
        {menu.onBuildAround ? (
          <DropdownMenuItem onSelect={menu.onBuildAround} data-testid={`item-menu-build-around-${id}`}>{ITEM_MENU_LABELS.buildAround}</DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ── THE BOARD LOOK (slip conformance, Main board, boards rev 15; ledger `2026-10-08-slip-main-rows`) ──
// The same row, drawn as the board's timeline: a 52px time column, an 18px dot rail, the stop, and a
// 44px ⋯. Every line it prints is the line the plain look prints, from the same derivations — only
// the layout and the type change. Testids are the plain look's, so every pin on a row still finds it.

function BoardItemRow(
  props: ItemRowProps & {
    place: ReturnType<typeof itemPlaceLine>;
    factsLine: ReturnType<typeof itemFactsLine>;
    closing: ReturnType<typeof itemClosingWarning>;
    timedEntry: ReturnType<typeof itemTimedEntryWarning>;
    showMenu: boolean;
  },
) {
  const { item: a, mode, anchor = null, menu = null, highlighted = false, place, factsLine, closing, timedEntry } = props;
  const time = anchor ? (anchor.time !== undefined ? anchor.time : a.time || null) : a.time || null;
  const title = anchor ? anchor.title || a.name : a.name;
  // Row 326 (M2): a stop that names no place is a SLOT, not a mapped place. The gate decides (one rule);
  // this row only stops pretending - it carries `data-placeholder` and draws no place dot.
  const placeholderReason = placeholderStopReason({ name: a.name, locationName: (a as any).locationName ?? null }, null);
  const isSlot = placeholderReason !== null;
  const dot = boardDotFor({ isAnchor: !!anchor, anchorFromTool: anchor?.fromTool ?? null, hasFacts: !!factsLine, withExpert: !!props.pen });
  const rsvpByLine = slipRsvpByLine(a.rsvpBy);
  const titleClass = `min-w-0 break-words text-left text-base font-semibold leading-tight ${props.visited?.checked ? "text-[color:var(--slip-muted)] line-through" : "text-[color:var(--slip-ink)]"}`;
  const body = (
    <div data-testid={anchor ? `slip-anchor-row-${a.id}` : undefined} data-anchor-placeholder={anchor && !anchor.fromTool ? "true" : undefined} className="flex min-w-0 flex-col gap-1">
      <div className="flex items-start gap-1.5">
        {props.visited ? (
          <button
            type="button"
            onClick={props.visited.onToggle}
            className={`-my-1 flex-shrink-0 p-1 ${props.visited.checked ? "text-green-600" : "text-[color:var(--slip-muted)]"}`}
            title={props.visited.checked ? "Mark as not visited" : "Mark as visited"}
            aria-pressed={props.visited.checked}
            data-testid={`button-visited-${a.id}`}
          >
            {props.visited.checked ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />}
          </button>
        ) : null}
        {props.onOpenDetails ? (
          <button type="button" onClick={props.onOpenDetails} className={`${titleClass} hover:underline underline-offset-2`} data-testid={`slip-item-name-${a.id}`}>
            {title}
          </button>
        ) : (
          <span className={titleClass} data-testid={`slip-item-name-${a.id}`}>{title}</span>
        )}
        {props.booked ? (
          <span role="img" aria-label="Booked" title="Booked" className="flex-shrink-0 mt-0.5 text-[color:var(--slip-teal-ink)]" data-testid={`slip-item-booked-${a.id}`}>
            <BadgeCheck className="h-4 w-4" aria-hidden="true" />
          </span>
        ) : null}
        {props.pen ? (
          <span
            className="ml-auto flex-shrink-0 rounded-md bg-[color:var(--slip-gold-wash)] px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-[color:var(--slip-gold-ink)]"
            data-testid={`slip-item-pen-${a.id}`}
          >
            with {props.pen.who}
          </span>
        ) : null}
      </div>
      {props.timeEdit && !anchor ? props.timeEdit.panel : null}
      {anchor?.fromTool ? (
        <p className="text-[13px] font-medium text-[color:var(--slip-teal-ink)]" data-testid={`slip-anchor-label-${a.id}`}>
          {anchorLabel(anchor.fromTool)}
        </p>
      ) : null}
      {anchor?.action ? (
        <button
          type="button"
          className="min-h-[32px] self-start text-[13px] font-semibold text-[color:var(--slip-navy)] underline-offset-2 hover:underline"
          onClick={anchor.action.onClick}
          data-testid={`slip-anchor-action-${a.id}`}
        >
          {anchor.action.label}
        </button>
      ) : null}
      {anchor?.detail ? (
        <p className="text-[13px] text-[color:var(--slip-muted)]" data-testid={`slip-anchor-detail-${a.id}`}>{anchor.detail}</p>
      ) : null}
      {a.locked ? (
        <p className="inline-flex items-center gap-1 text-xs text-[color:var(--slip-muted)]" data-testid={`slip-item-locked-${a.id}`}>
          <Lock className="h-3 w-3" aria-hidden="true" />
          {ITEM_LOCKED_LABEL}
        </p>
      ) : null}
      {rsvpByLine ? (
        <p className="text-xs text-[color:var(--slip-muted)]" data-testid={`slip-item-rsvp-by-${a.id}`}>{rsvpByLine}</p>
      ) : null}
      {place ? (
        <p className="text-[13px] text-[color:var(--slip-muted)]" data-testid={`slip-item-place-${a.id}`}>
          {place.provenance && place.sourceUrl ? (
            <a href={place.sourceUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
              <span data-testid={`slip-item-address-${a.id}`}>{place.text}</span>
              {sourcedLineSuffix(place)}
            </a>
          ) : (
            <>
              <span data-testid={`slip-item-address-${a.id}`}>{place.text}</span>
              {sourcedLineSuffix(place)}
            </>
          )}
          {props.yoursToEdit ? <span data-testid={`slip-item-yours-${a.id}`}> · yours to edit</span> : null}
        </p>
      ) : props.yoursToEdit ? (
        <p className="text-[13px] text-[color:var(--slip-muted)]" data-testid={`slip-item-yours-${a.id}`}>yours to edit</p>
      ) : null}
      {factsLine ? (
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs font-medium text-[color:var(--slip-teal-ink)]" data-testid={`slip-item-facts-${a.id}`}>
          <Clock className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
          {factsLine.sourceUrl ? (
            <a href={factsLine.sourceUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
              <BoardFactsText text={factsLine.text} />
            </a>
          ) : (
            <BoardFactsText text={factsLine.text} />
          )}
        </p>
      ) : props.hoursNotChecked ? (
        <p className="text-xs italic text-[color:var(--slip-muted)]" data-testid={`slip-item-hours-not-checked-${a.id}`}>
          <WaitingText line={props.hoursWaiting} />
        </p>
      ) : null}
      {closing ? <ClosingWarning id={a.id} closing={closing} /> : null}
      {timedEntry ? <ClosingWarning id={a.id} closing={timedEntry} testId={`slip-item-timed-entry-${a.id}`} /> : null}
      {props.lastEntryWaiting ? <LastEntryWaiting id={a.id} line={props.lastEntryWaiting} /> : null}
      {props.bookingCopy ? (
        props.bookingCopy
      ) : props.bookingState ? (
        // Row PS-6: the booked pill is gone — a booked stop carries the tick after its title; a note stays a line.
        <p className="text-xs text-[color:var(--slip-muted)]" data-testid={`slip-item-booking-${a.id}`}>
          {props.bookingState}
        </p>
      ) : null}
      {props.bookingAction ? <div className="mt-0.5">{props.bookingAction}</div> : null}
      {mode === "read" && props.navigateHref ? (
        <a
          href={props.navigateHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs font-semibold text-[color:var(--slip-navy)] hover:underline"
          data-testid={`slip-item-navigate-${a.id}`}
        >
          <Navigation className="h-3 w-3" aria-hidden="true" />
          Navigate
        </a>
      ) : null}
      {props.expertNote ? (
        <ExpertNote
          note={props.expertNote.note}
          author={props.expertNote.author}
          neighbourhood={props.expertNote.neighbourhood ?? null}
          followUp={props.expertNote.followUp}
        />
      ) : null}
      {props.upsell ? <UpsellLine line={props.upsell.line} href={props.upsell.href} onClick={props.upsell.onClick} /> : null}
      {props.children}
    </div>
  );
  return (
    <div
      ref={props.rowRef}
      id={planItemDomId(a.id)}
      className={`transition-shadow ${highlighted ? "rounded-lg ring-2 ring-primary/60" : ""}`}
      data-testid={`slip-item-${a.id}`}
      data-item-mode={mode}
    >
      <BoardRowFrame
        time={time}
        timeTestId={`slip-item-time-${a.id}`}
        timeSlot={props.timeEdit && !anchor ? props.timeEdit.cell : null}
        dot={dot}
      {...(isSlot ? { "data-placeholder": "true" } : {})}
        menu={props.showMenu ? <ItemRowMenuButton id={a.id} menu={menu!} isAnchor={!!anchor} locked={!!a.locked} board /> : null}
      >
        {props.photo ? <PlacePhoto photo={props.photo} size="thumb" testId={`slip-item-photo-${a.id}`} onClick={props.onOpenDetails} /> : null}
        {body}
      </BoardRowFrame>
    </div>
  );
}

/** P0-e addition 7: the row's closing warning, with its source's link when the fact carries one. */
function ClosingWarning({ id, closing, testId }: { id: string; closing: NonNullable<ReturnType<typeof itemClosingWarning>>; testId?: string }) {
  return (
    <p className="flex items-center gap-1.5 text-xs font-medium text-amber-800 dark:text-amber-300" data-testid={testId ?? `slip-item-closing-${id}`}>
      <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
      {closing.sourceUrl ? (
        <a href={closing.sourceUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
          {closing.text}
        </a>
      ) : (
        closing.text
      )}
    </p>
  );
}

/** The board's facts line: the day's hours in teal-ink, the provenance after it in muted grey. */
function BoardFactsText({ text }: { text: string }) {
  const { lead, source } = factsLineParts(text);
  // P0-e addition 7: the line is drawn ONCE — the two coloured halves read in order ("Thu · 8:30 AM –
  // 5:00 PM · Google Maps · checked 4 Oct"). A hidden whole copy beside them printed the hours twice
  // to any reader of the page text.
  return (
    <>
      <span>{lead}</span>
      {source ? <span className="font-normal text-[color:var(--slip-muted)]"> · {source}</span> : null}
    </>
  );
}
