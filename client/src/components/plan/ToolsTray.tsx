/**
 * `ToolsTray` — the slip's tools, as the group manifest names them (surface spec v1.2 §2/§4; step 2,
 * ledger `2026-10-03-surface-step2-tools-tray`).
 *
 * One chip per tool in `manifestFor(group, occasionSlug).tools`; each opens a sheet that mounts the
 * EXISTING component for that tool — this file builds no tool. ONLY LIVE TOOLS RENDER (ledger
 * `2026-10-08-tools-tray-live-only`): whether a tool is live is the manifest's `toolIsLive`
 * (`TOOL_STATE`, plus the `/api/health` flag a flag-gated tool names) — a coming-soon tool draws
 * nothing, and a tray with no live tools draws no chips and no wrapper. The SHEET stays mounted either
 * way, because the day rows' "Add your flight" opens Getting there through it even while its chip is
 * hidden (lookup off ⇒ the sheet takes a manual time). The registry below is the ONE place a tool key
 * meets a component (§18 rule 1); a tool with no component is `coming_soon` in the manifest.
 */
import { useState, type ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { EnergyBudgetDisplay, ScheduleValidator } from "@/components/logistics";
import { VendorContractBoard } from "@/components/logistics/vendor-contract-board";
import { SlipTravelingParty } from "@/components/plancard/SlipTravelingParty";
import { SlipAnchorsTool, SlipGuestsTool } from "@/components/plancard/SlipLogisticsSection";
import { GettingThereSheet } from "./GettingThereSheet";
import { GettingAroundSheet } from "./GettingAroundSheet";
import { TOOL_LABEL, manifestFor, toolIsLive, toolSheetTitle, type ToolFlags, type ToolKey } from "@shared/group-manifest";
import { readSlipTokensMode, slipTokensAttr } from "@/lib/slip-tokens-mode";
import type { PlanEvent } from "@/lib/slip-events";
import { trayPress, type TrayFacts } from "@/lib/tray-stage";
import { NextQuestion } from "./NextQuestion";
import type { NextQuestionKey } from "@/lib/next-question";

export interface ToolsTrayProps {
  tripId: string;
  /** `experienceGroupFor`'s answer for this plan (unknown ⇒ Trip). */
  group: string | null;
  occasionSlug: string | null;
  planEvents?: readonly PlanEvent[];
  /** A hidden occasion (LD 28) has no guest or traveling-party surface — those chips are absent. */
  isHidden: boolean;
  /** The plan's own "Where to stay" surface, as the slip already resolves it (the panel or the compare). */
  whereToStay: ReactNode;
  /**
   * B-11 (ruled 2026-11-09): the travel party sheet's ROSTER section — who is on the plan, and the
   * one share rail's two controls. Resolved by the CALLER (owner-gated there), so this tray stays a
   * registry of tools and never learns about ownership; absent ⇒ the sheet draws what it drew before.
   */
  partyRoster?: ReactNode;
  trip: { destination: string | null; startDate: string | null; endDate: string | null };
  /** Controlled: which tool's sheet is open (the day rows' "Add your flight" opens Getting there). */
  openTool?: ToolKey | null;
  onOpenToolChange?: (key: ToolKey | null) => void;
  /** The `/api/health` `flags` block (or null while unknown — a flag-gated tool then stays hidden). */
  flags?: ToolFlags;
  /** The manifest's tool list for this plan. Defaults to `manifestFor(group, occasionSlug).tools`;
   *  passed only to prove the tray against a list no group carries today (e.g. none live). */
  manifestTools?: readonly ToolKey[];
  /**
   * Tools whose question the plan already answers, drawn filled with a "✓" (the Moment board's
   * "The reservation ✓", slip conformance; ledger `2026-10-08-slip-moment-board`). The caller
   * decides from the plan's own facts. A key the plan has not answered is never marked done (§13).
   */
  doneTools?: ReadonlySet<ToolKey>;
  /** The header's own zone line (`slipZoneLine`), shown again in the Travel party sheet (ruling 3,
   *  ledger `2026-10-08-slip-main-rail`). Null ⇒ the plan states no zone and nothing is printed (LD 30). */
  zoneLine?: string | null;
  /**
   * QW-4: the plan's own stage facts. When given, a tool whose question cannot be answered yet is either
   * hidden (a fact the slip cannot supply) or routes its press to the dates/party chip. Omitted => every
   * chip behaves as before (the older callers and tests).
   */
  facts?: TrayFacts;
  onNeedDates?: () => void;
  onNeedParty?: () => void;
    /** A10 (Leon, Nov 21 2026): on a trip the tool row is replaced by the "What you've told us" strip. */
    chrome?: "tray" | "strip";
    /** The strip's three answered marks: dates chosen, party stated, a stay chosen. The caller decides. */
    doneChips?: { dates?: boolean; party?: boolean; stay?: boolean };
    /** A10 part 2: the ONE "Next:" question this visit, or null when the plan has answered all four. */
    nextQuestion?: NextQuestionKey | null;
    /**
     * A10 part 3 (Leon, Nov 22 2026): the further answers the strip draws after dates, party and stay - Getting there,
     * Getting around, Pace. Each one presses exactly what the tray's chip pressed: the dates/party panel when that fact
     * is missing, its own sheet once the plan can answer it, and nothing while its gate is shut.
     */
    extraChips?: readonly ToolKey[];
    onNextAnswer?: () => void;
    onNextSkip?: () => void;
}

/** The tool → existing component registry. `null` ⇒ no existing component (`coming_soon` in the manifest). */
export function toolContent(key: ToolKey, p: ToolsTrayProps): ReactNode | null {
  switch (key) {
    case "getting_there":
      return <GettingThereSheet tripId={p.tripId} trip={p.trip} />;
    case "where_to_stay":
    case "shared_lodging":
      return p.whereToStay;
    case "travel_party":
    case "whos_coming":
      return (
        <>
          {p.partyRoster ?? null}
          {p.zoneLine ? (
            <p className="mb-3 text-[11px] text-[color:var(--slip-muted)]" data-testid="tool-travel-party-zone">
              {p.zoneLine}
            </p>
          ) : null}
          <SlipTravelingParty tripId={p.tripId} />
        </>
      );
    case "pace":
      return <EnergyBudgetDisplay tripId={p.tripId} />;
    case "the_reservation":
    case "the_venue":
    case "the_show":
      return <SlipAnchorsTool tripId={p.tripId} planEvents={p.planEvents} />;
    // Occasion-map item 2 (ruling, Nov 9, 2026): a hosted event has ONE anchor — the venue chip leads; run of show is
    // the schedule under it and drops its anchor half (SlipAnchorsTool stays on the_venue only for this group).
    case "run_of_show":
      return <ScheduleValidator tripId={p.tripId} />;
    case "timing_check":
      return <ScheduleValidator tripId={p.tripId} />;
    case "guests":
    case "guest_invites":
      return <SlipGuestsTool tripId={p.tripId} planEvents={p.planEvents} />;
    case "vendors":
    case "vendor_contracts":
      return <VendorContractBoard tripId={p.tripId} />;
    // Step 9c D7 (ledger `2026-10-07-step9c-leg-options`): the plan's own legs, zero Maps calls.
    case "getting_around":
      return <GettingAroundSheet tripId={p.tripId} />;
    // No existing component — `coming_soon` in the manifest, so not drawn. Getting home stays so: a Moment
    // has no departure point and `users.home_city` is a city, not a point (D7, FU-9C-2).
    case "getting_home":
    case "budget":
    case "arrivals_split_groups":
    case "split_activities":
    case "who_pays_what":
    case "getting_back_late":
    // R3 occasion layouts (ledger `2026-12-02-r3-occasion-layouts-shell`): the checklist CHIP exists on
    // the V16 board, but the checklist PANEL is a later migration — so the legacy tray still draws nothing.
    case "checklist":
      return null;
  }
}

/** Tools that do not exist under a hidden occasion (the guest and party surfaces, LD 28). */
const HIDDEN_OCCASION_ABSENT: ReadonlySet<ToolKey> = new Set<ToolKey>(["guests", "guest_invites", "travel_party", "whos_coming"]);

/** The chips this plan draws: the manifest's tools, minus a hidden occasion's absent ones, LIVE only. */
export function trayTools(p: Pick<ToolsTrayProps, "group" | "occasionSlug" | "isHidden" | "flags" | "manifestTools" | "facts">): ToolKey[] {
  return (p.manifestTools ?? manifestFor(p.group, p.occasionSlug).tools)
    .filter((k) => !(p.isHidden && HIDDEN_OCCASION_ABSENT.has(k)))
    .filter((k) => toolIsLive(k, p.flags))
    // QW-4: a hidden gate is NOT drawn. A gate that is one chip away stays drawn (its press routes there).
    .filter((k) => !p.facts || trayPress(k, p.facts) !== "hidden");
}

export function ToolsTray(props: ToolsTrayProps) {
  const [ownOpen, setOwnOpen] = useState<ToolKey | null>(null);
  const open = props.openTool !== undefined ? props.openTool : ownOpen;
  const setOpen = (k: ToolKey | null) => {
    if (props.openTool === undefined) setOwnOpen(k);
    props.onOpenToolChange?.(k);
  };
  const tools = trayTools(props);
  const content = open ? toolContent(open, props) : null;
  const sheet = (
    <Sheet open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
      {/* UI-4: a sheet is PORTALED to the body, so it sits OUTSIDE the slip's token root — every
          tool opened from the planner would otherwise render in the console's colours while the
          plan behind it is canvas. The sheet content therefore carries the planner's root itself
          (the same attribute the slip spreads), ground and body face included. It mounts no second
          surface: the same components, the same testids, the same rails. */}
      <SheetContent
        side="right"
        className="slip-surface w-full overflow-y-auto bg-[color:var(--slip-ground)] font-[family-name:var(--slip-font-body)] sm:max-w-lg"
        {...slipTokensAttr(readSlipTokensMode())}
        data-testid={open ? `tool-sheet-${open}` : undefined}
      >
        {open ? (
          <>
            <SheetHeader>
              {/* Occasion-map item 11: an anchor's sheet names the answer ("Where you're staying"); the chip asks. */}
              <SheetTitle>{toolSheetTitle(open)}</SheetTitle>
              <SheetDescription className="sr-only">{toolSheetTitle(open)}</SheetDescription>
            </SheetHeader>
            <div className="mt-4">{content}</div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
  // An empty tray draws nothing of its own — no chips, no wrapper — only the sheet.
    // A10: on a trip the strip REPLACES the tray row. Three chips - dates, party, stay - each opening what the tray
    // opened: the dates and party panels through the same callbacks, the stay sheet through the same registry.
    if (props.chrome === "strip") {
      const pressStay = () => {
        const route = props.facts ? trayPress("where_to_stay", props.facts) : "sheet";
        if (route === "dates") props.onNeedDates?.();
        else setOpen("where_to_stay");
      };
      const chip = (key: string, label: string, done: boolean, press: () => void) => (
        <button
          key={key}
          type="button"
          data-testid={`slip-told-${key}`}
          onClick={press}
          className="inline-flex items-center gap-1.5 rounded-full border border-white/25 px-3 py-1.5 text-[13px] font-medium text-white"
        >
          {label}
          {done ? <span aria-hidden="true">{"\u2713"}</span> : null}
        </button>
      );
      return (
        <>
          <section className="space-y-2" data-testid="slip-told-strip">
            {props.nextQuestion ? (
              <NextQuestion
                question={props.nextQuestion}
                onAnswer={() => props.onNextAnswer?.()}
                onSkip={() => props.onNextSkip?.()}
              />
            ) : null}
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--slip-on-navy-muted)]" data-testid="slip-told-title">
              What you&#39;ve told us
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {chip("dates", "Dates", props.doneChips?.dates === true, () => props.onNeedDates?.())}
              {chip("party", TOOL_LABEL.travel_party, props.doneChips?.party === true, () => props.onNeedParty?.())}
              {chip("stay", TOOL_LABEL.where_to_stay, props.doneChips?.stay === true, pressStay)}
              {(props.extraChips ?? []).map((key) => {
                const route = props.facts ? trayPress(key, props.facts) : "sheet";
                // A shut gate draws nothing, exactly as the tray's own filter does.
                if (route === "hidden") return null;
                const press =
                  route === "dates"
                    ? () => props.onNeedDates?.()
                    : route === "party"
                      ? () => props.onNeedParty?.()
                      : () => setOpen(key);
                return chip(key, TOOL_LABEL[key], props.doneTools?.has(key) === true, press);
              })}
            </div>
          </section>
          {sheet}
        </>
      );
    }

  if (tools.length === 0) return sheet;
  return (
    // The boards' tray: one horizontal row of pills that scrolls rather than wraps (ruling 7, "the tray
    // stays a row"), navy outline, filled navy with a ✓ once the plan answers that tool.
    <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5" data-testid="slip-tools-tray">
      {tools.map((key) => {
        const done = props.doneTools?.has(key) === true;
        // B-8 (ruled 2026-11-09): a chip shows the COUNT where the board shows one — "Travel party ·
        // 2". It reads the same facts the gate reads, writes nothing, and invents nothing: a party
        // nobody stated draws no count (§13 — never "· 0").
        const count =
          (key === "travel_party" || key === "whos_coming") &&
          typeof props.facts?.travelers === "number" &&
          props.facts.travelers > 0
            ? props.facts.travelers
            : null;
        return (
          <button
            key={key}
            type="button"
            onClick={() => {
              // QW-4: an unmet gate whose fact is a chip on the plan opens that chip, not the sheet.
              const press = props.facts ? trayPress(key, props.facts) : "sheet";
              if (press === "dates" && props.onNeedDates) return props.onNeedDates();
              if (press === "party" && props.onNeedParty) return props.onNeedParty();
              setOpen(key);
            }}
            className={
              done
                ? "inline-flex h-[38px] flex-shrink-0 items-center whitespace-nowrap rounded-[var(--slip-radius-chip)] bg-[color:var(--slip-navy)] px-3.5 text-[13px] font-semibold text-white hover:brightness-110"
                : "inline-flex h-[38px] flex-shrink-0 items-center whitespace-nowrap rounded-[var(--slip-radius-chip)] border border-[color:var(--slip-line-strong)] bg-[color:var(--slip-card)] px-3.5 text-[13px] font-semibold text-[color:var(--slip-navy)] hover:bg-[color:var(--slip-ground)]"
            }
            data-testid={`tool-chip-${key}`}
            data-tool-done={done ? "true" : undefined}
            data-tool-count={count != null ? String(count) : undefined}
          >
            {TOOL_LABEL[key]}
            {count != null ? ` · ${count}` : ""}
            {done ? " ✓" : null}
          </button>
        );
      })}
      {sheet}
    </div>
  );
}
