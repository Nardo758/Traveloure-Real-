/**
 * Plain-language search: the box, the chips, the quick filters and the results (board-plain-language-search).
 *
 * ONE filter state (`PlainFilters`). The chips under the box and the quick filters are two drawings of it, so
 * they cannot disagree. Nothing is searched while typing: the dropdown only previews how the words are read.
 */
import React, { Suspense, lazy, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  filterPlainItems,
  matchParts,
  nothingHeadline,
  parsePlainQuery,
  plainChips,
  plainFiltersActive,
  plainRelaxations,
  plainTimeLines,
  quickFilterState,
  removePlainChip,
  toggleQuickFilter,
  type AreaFilter,
  type ParseContext,
  type PlainChip,
  type PlainChipId,
  type PlainFilters,
  type QuickFilterId,
  type Relaxation,
} from "@shared/plain-language-search";
import {
  PLS_COPY,
  PLS_DRAFT_COPY,
  plainPins,
  plainWordsOnly,
  relaxationLabel,
  type PlainFeedItem,
  type PlainPin,
} from "@/lib/plain-search";

const PlainPinsMap = lazy(() => import("./PlainPinsMap"));

const FILTER_CHIP = "border-violet-300 bg-violet-100 text-violet-900";
const TEXT_CHIP = "border-border bg-white text-foreground";

export function PlainChipPill({ chip, onRemove }: { chip: PlainChip; onRemove?: (id: PlainChipId) => void }) {
  return (
    <span
      className={`inline-flex h-8 max-w-full items-center gap-1 rounded-full border pl-3 text-[13px] font-medium ${onRemove ? "pr-1" : "pr-3"} ${chip.kind === "filter" ? FILTER_CHIP : TEXT_CHIP}`}
      data-testid="pls-chip"
      data-chip={chip.id}
      data-chip-kind={chip.kind}
    >
      <span className="truncate">{chip.label}</span>
      {onRemove ? (
        <button
          type="button"
          className="grid h-6 w-6 shrink-0 place-items-center rounded-full hover:bg-black/10"
          aria-label={PLS_COPY.remove(chip.label)}
          onClick={() => onRemove(chip.id)}
          data-testid={`pls-chip-remove-${chip.id}`}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </span>
  );
}

/** The box. Typing previews the reading; Enter, the search row or a starter idea runs it. */
export function PlainSearchBox({
  placeholder,
  starters,
  parseContext,
  onSearch,
  showStarters,
  compact = false,
  onTextChange,
  inputTestId = "pls-input",
}: {
  placeholder: string;
  starters: readonly string[];
  parseContext: ParseContext;
  onSearch: (filters: PlainFilters, typed: string) => void;
  /** Starter ideas show until a search is active. */
  showStarters: boolean;
  compact?: boolean;
  /** The words as they are typed, for a surface that also searches them another way. */
  onTextChange?: (text: string) => void;
  inputTestId?: string;
}) {
  const [text, setTextOnly] = useState("");
  const setText = (value: string) => {
    setTextOnly(value);
    onTextChange?.(value);
  };
  const typed = text.trim();
  const preview = useMemo(() => (typed ? plainChips(parsePlainQuery(typed, parseContext)) : []), [typed, parseContext]);
  const run = (value: string) => {
    const words = value.trim();
    if (!words) return;
    onSearch(parsePlainQuery(words, parseContext), words);
    setText("");
  };
  return (
    <div className="space-y-2" data-testid="pls-box">
      <form
        className="relative"
        onSubmit={(e) => {
          e.preventDefault();
          run(text);
        }}
      >
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          className={`${compact ? "h-11" : "h-12"} rounded-xl pl-9 text-[15px]`}
          data-testid={inputTestId}
          enterKeyHint="search"
        />
      </form>
      {typed ? (
        <div className="rounded-xl border border-border bg-background p-3 shadow-sm" data-testid="pls-preview">
          {preview.length > 0 ? (
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] text-muted-foreground">{PLS_COPY.readAs}</span>
              {preview.map((chip) => <PlainChipPill key={chip.id} chip={chip} />)}
            </div>
          ) : null}
          <button
            type="button"
            className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-[14px] font-medium hover:bg-muted"
            onClick={() => run(text)}
            data-testid="pls-run"
          >
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 truncate">{PLS_COPY.searchFor(typed)}</span>
          </button>
        </div>
      ) : showStarters && starters.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5" data-testid="pls-starters">
          <span className="text-[12px] text-muted-foreground">{PLS_COPY.tryLabel}</span>
          {starters.map((idea) => (
            <button
              key={idea}
              type="button"
              className="min-h-9 rounded-full border border-border bg-background px-3 text-[13px] hover:bg-muted"
              onClick={() => run(idea)}
              data-testid="pls-starter"
            >
              {idea}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Tonight, This weekend, Free: the same state as the chips. No day pills when the city's zone is unknown. */
export function PlainQuickFilters({
  filters,
  onChange,
  timeZoneKnown,
}: {
  filters: PlainFilters;
  onChange: (next: PlainFilters) => void;
  timeZoneKnown: boolean;
}) {
  const lit = quickFilterState(filters);
  const pills: Array<{ id: QuickFilterId; label: string }> = [
    ...(timeZoneKnown ? [{ id: "tonight" as const, label: PLS_DRAFT_COPY.tonight }, { id: "weekend" as const, label: PLS_DRAFT_COPY.weekend }] : []),
    { id: "free", label: PLS_COPY.free },
  ];
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="pls-quick">
      {pills.map((pill) => (
        <button
          key={pill.id}
          type="button"
          aria-pressed={lit[pill.id]}
          className={`min-h-9 rounded-full border px-3 text-[13px] font-medium ${lit[pill.id] ? FILTER_CHIP : "border-border bg-background hover:bg-muted"}`}
          onClick={() => onChange(toggleQuickFilter(filters, pill.id))}
          data-testid={`pls-quick-${pill.id}`}
        >
          {pill.label}
        </button>
      ))}
    </div>
  );
}

/** The chips under the box, what the time chip means in city time, the count and Clear. */
export function PlainActiveBar({
  filters,
  count,
  timeLines,
  onRemove,
  onClear,
}: {
  filters: PlainFilters;
  count: number | null;
  timeLines: { hours: string | null; date: string | null };
  onRemove: (id: PlainChipId) => void;
  onClear: () => void;
}) {
  const chips = plainChips(filters);
  if (chips.length === 0) return null;
  const explain = [timeLines.hours, timeLines.date].filter(Boolean).join(" ");
  return (
    <div className="space-y-1.5" data-testid="pls-active">
      <div className="flex flex-wrap items-center gap-1.5">
        {chips.map((chip) => <PlainChipPill key={chip.id} chip={chip} onRemove={onRemove} />)}
        <button type="button" className="min-h-9 px-2 text-[13px] text-muted-foreground underline underline-offset-2" onClick={onClear} data-testid="pls-clear">
          {PLS_COPY.clear}
        </button>
      </div>
      {count !== null || explain ? (
        <p className="text-[13px] text-muted-foreground" data-testid="pls-explain">
          {count !== null ? <span className="font-semibold text-foreground">{PLS_COPY.results(count)}</span> : null}
          {count !== null && explain ? " " : null}
          {explain}
        </p>
      ) : null}
    </div>
  );
}

export function PlainResultRow({
  item,
  matches,
  addLabel,
  onAdd,
  busy = false,
  extra = null,
}: {
  item: PlainFeedItem;
  matches: readonly string[];
  addLabel: string;
  onAdd?: (item: PlainFeedItem) => void;
  busy?: boolean;
  /** An extra line for this row (an event's Interested control). */
  extra?: React.ReactNode;
}) {
  return (
    <li className="flex items-start gap-3 py-3" data-testid="pls-result" data-item={item.id}>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold leading-snug">{item.title}</p>
        {item.meta ? <p className="mt-0.5 text-[13px] text-muted-foreground">{item.meta}</p> : null}
        {item.fact ? <p className="mt-0.5 text-[12px] text-muted-foreground">{item.fact}</p> : null}
        {matches.length > 0 ? (
          <p className="mt-1 text-[12px] font-medium text-violet-800" data-testid="pls-matches">{PLS_COPY.matches(matches)}</p>
        ) : null}
        {extra}
      </div>
      {onAdd ? (
        <Button type="button" size="sm" variant="outline" className="h-11 shrink-0 px-3 sm:h-9" disabled={busy} onClick={() => onAdd(item)} data-testid={`pls-add-${item.id}`}>
          {addLabel}
        </Button>
      ) : null}
    </li>
  );
}

export function PlainZeroMatch({
  filters,
  options,
  city,
  typed,
  onPick,
}: {
  filters: PlainFilters;
  options: readonly Relaxation[];
  city: string;
  /** The words as typed, for a search that held no filter we understood. */
  typed: string | null;
  onPick: (option: Relaxation) => void;
}) {
  const wordsOnly = plainWordsOnly(filters);
  return (
    <div className="rounded-xl border border-border p-4" data-testid="pls-zero">
      <p className="text-[16px] font-semibold">{wordsOnly && typed ? PLS_COPY.nothingMatches(typed) : nothingHeadline(filters)}</p>
      {options.length > 0 ? (
        <>
          <p className="mt-2 text-[13px] text-muted-foreground">{PLS_COPY.dropOne}</p>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {options.map((option) => (
              <button
                key={`${option.kind}-${option.word ?? ""}`}
                type="button"
                className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-border px-3 text-left text-[14px] font-medium hover:bg-muted"
                onClick={() => onPick(option)}
                data-testid={`pls-relax-${option.kind}`}
              >
                <span>{relaxationLabel(option, filters, city)}</span>
                <span className="shrink-0 text-[13px] font-normal text-muted-foreground">{PLS_DRAFT_COPY.countTail(option.count)}</span>
              </button>
            ))}
          </div>
          <p className="mt-3 text-[12px] text-muted-foreground" data-testid="pls-narrowed">{PLS_COPY.narrowedMost(options[0].dropped)}</p>
        </>
      ) : (
        <p className="mt-2 text-[13px] text-muted-foreground">{PLS_COPY.tryFewer}</p>
      )}
    </div>
  );
}

export function PlainMapPanel({ pins, located, total }: { pins: readonly PlainPin[]; located: number; total: number }) {
  if (pins.length === 0) return null;
  const hasAreaPin = pins.some((p) => p.kind === "area");
  return (
    <div data-testid="pls-map">
      <div className="isolate h-[220px] overflow-hidden rounded-xl border border-border lg:h-[360px]">
        <Suspense fallback={<div className="h-full w-full bg-muted" />}>
          <PlainPinsMap pins={pins} />
        </Suspense>
      </div>
      <p className="mt-1.5 text-[12px] text-muted-foreground" data-testid="pls-map-count">
        {PLS_COPY.onMap(located, total)}
        {hasAreaPin ? ` ${PLS_DRAFT_COPY.areaPins}` : ""}
      </p>
    </div>
  );
}

export interface PlainSearchState {
  results: PlainFeedItem[];
  options: Relaxation[];
  timeLines: { hours: string | null; date: string | null };
}

/** The one place the feed and the picker work out what a filter state finds. */
export function usePlainSearch(items: readonly PlainFeedItem[], filters: PlainFilters, timeZone: string | null, city: string, now: Date): PlainSearchState {
  return useMemo(() => {
    const ctx = { now, timeZone };
    const results = plainFiltersActive(filters) ? filterPlainItems(items, filters, ctx) : [];
    return {
      results,
      options: results.length === 0 && plainFiltersActive(filters) ? plainRelaxations(items, filters, ctx) : [],
      timeLines: plainTimeLines(filters, ctx, city),
    };
  }, [items, filters, timeZone, city, now]);
}

/** The feed's result view: the list with what each matched, the pins, or the one-tap ways out of nothing. */
export function PlainResults({
  filters,
  state,
  city,
  typed,
  restoreArea,
  onFilters,
  onRestoreArea,
  onAdd,
  extraFor,
}: {
  filters: PlainFilters;
  state: PlainSearchState;
  city: string;
  typed: string | null;
  /** The area a zero-match "All of {city}" press dropped, offered back. */
  restoreArea: AreaFilter | null;
  onFilters: (next: PlainFilters, dropped?: Relaxation) => void;
  onRestoreArea: () => void;
  onAdd?: (item: PlainFeedItem) => void;
  extraFor?: (item: PlainFeedItem) => React.ReactNode;
}) {
  const matches = matchParts(filters);
  const { pins, located } = useMemo(() => plainPins(state.results), [state.results]);
  if (state.results.length === 0) {
    return <PlainZeroMatch filters={filters} options={state.options} city={city} typed={typed} onPick={(option) => onFilters(option.filters, option)} />;
  }
  return (
    <div className="space-y-3" data-testid="pls-results">
      {restoreArea ? (
        <p className="text-[13px] text-muted-foreground" data-testid="pls-restore">
          {PLS_COPY.showingAll(city)}{" "}
          <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={onRestoreArea} data-testid="pls-restore-area">
            {PLS_COPY.backTo(restoreArea.label)}
          </button>
        </p>
      ) : null}
      {plainWordsOnly(filters) ? <p className="text-[13px] text-muted-foreground" data-testid="pls-words-only">{PLS_COPY.wordsOnly}</p> : null}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
        <div className="lg:order-2">
          <PlainMapPanel pins={pins} located={located} total={state.results.length} />
        </div>
        <ul className="min-w-0 divide-y divide-border lg:order-1">
          {state.results.map((item) => (
            <PlainResultRow key={item.id} item={item} matches={matches} addLabel={PLS_DRAFT_COPY.add} onAdd={onAdd} extra={extraFor ? extraFor(item) : null} />
          ))}
        </ul>
      </div>
    </div>
  );
}

export { removePlainChip };
