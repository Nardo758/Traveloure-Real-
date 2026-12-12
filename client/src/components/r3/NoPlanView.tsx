/**
 * The no-plan page, drawn (board-landing-v2, approved Dec 10 2026). Presentational: the page owns the state, the
 * mint and the map. Kept apart from the page so it draws with no payment or map code loaded.
 */
import type { ReactNode } from "react";
import { Link } from "wouter";
import { BOARD_BORDER, BOARD_COLUMN, BOARD_CTA, BOARD_INK, BOARD_LINE, BOARD_TEXT, BOARD_FILL } from "@/components/r3/tokens";
import { PhoneTabs } from "@/components/r3/PhoneDays";
import { launchCityName } from "@shared/ticker";
import { R3_LANDING_COPY } from "@/lib/r3-facts";
import { cityChipStyle, noPlanParts, noPlanPhoneParts, type NoPlanCity, type NoPlanPhoneTab, type NoPlanViewId } from "@/lib/r3-landing";
import { occasionLayoutForGroup } from "@/lib/r3-occasion-layout";
import { SLIP_REFUSAL_MESSAGES } from "@/lib/trip-slip";
import { waitlistMarketPath } from "@/lib/waitlist-markets";

const PILL = { borderColor: "var(--r3-board-line)", color: "var(--r3-board-ink)" } as const;
const PILL_ON = { borderColor: "var(--r3-board-border)", backgroundColor: "var(--r3-board-fill)", color: "var(--r3-board-text)" } as const;

/** One city chip: solid when open, dashed with the "Waitlist" tag when not. */
function CityChips({
  cities,
  selectedSlug,
  minting,
  onPick,
  testId,
}: {
  cities: readonly NoPlanCity[];
  selectedSlug: string | null;
  minting: boolean;
  onPick: (city: NoPlanCity) => void;
  testId: string;
}) {
  return (
    <div className="flex flex-wrap gap-2" data-testid={testId}>
      {cities.map((city) => {
        const style = cityChipStyle(city);
        const selected = city.slug === selectedSlug;
        return (
          <button
            key={city.slug}
            type="button"
            disabled={minting && city.open}
            onClick={() => onPick(city)}
            aria-pressed={city.open ? undefined : selected}
            className={`flex min-h-11 items-center gap-2 rounded-full border bg-card px-4 text-[13px] font-medium disabled:opacity-60 ${style.dashed ? "border-dashed" : ""}`}
            style={selected ? { borderColor: BOARD_BORDER, backgroundColor: BOARD_FILL, color: BOARD_TEXT } : { borderColor: style.dashed ? BOARD_TEXT : BOARD_LINE, color: BOARD_INK }}
            data-testid="r3-no-plan-city"
            data-city={city.slug}
            data-open={city.open ? "true" : "false"}
            data-dashed={style.dashed ? "true" : "false"}
            data-selected={selected ? "true" : "false"}
          >
            <span>{city.name}</span>
            {style.tag ? (
              <span className="text-[11px] font-normal text-muted-foreground" data-testid="r3-no-plan-city-tag">{R3_LANDING_COPY.waitlist}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** The existing waitlist step for the chosen waitlist city: its opening date, when stated, and the way to join. */
function WaitlistStep({ slug, opening }: { slug: string; opening: string | null }) {
  return (
    <div className="mt-3 space-y-2" data-testid="r3-no-plan-waitlist" data-city={slug}>
      {opening ? (
        <p className="text-[12px] text-muted-foreground" data-testid="r3-no-plan-opening">{`Opening ${opening}`}</p>
      ) : null}
      <Link
        href={waitlistMarketPath(slug)}
        className="inline-flex min-h-11 items-center rounded-lg px-4 text-[13px] font-semibold text-white"
        style={{ backgroundColor: BOARD_CTA }}
        data-testid="r3-no-plan-waitlist-cta"
        data-city={slug}
      >
        {`Join the ${launchCityName(slug)} waitlist`}
      </Link>
    </div>
  );
}

/**
 * The no-plan page, drawn (board-landing-v2). The full planning surface with nothing switched off: three view
 * pills at desktop width, the Days and Map tabs at 390. No fact chips and no "Next:" line: the card asks the
 * question itself.
 */
export function R3NoPlanView({
  cities,
  desktop,
  view,
  onView,
  tab,
  onTab,
  selectedSlug,
  opening,
  minting,
  mintError,
  onPick,
  map,
}: {
  cities: readonly NoPlanCity[];
  desktop: boolean;
  view: NoPlanViewId;
  onView: (view: NoPlanViewId) => void;
  tab: NoPlanPhoneTab;
  onTab: (tab: NoPlanPhoneTab) => void;
  /** The waitlist city whose step is open. */
  selectedSlug: string | null;
  opening: string | null;
  minting: boolean;
  mintError: boolean;
  onPick: (city: NoPlanCity) => void;
  /** The city pins map. Passed in so this view draws with no map library loaded. */
  map: ReactNode;
}) {
  const layout = occasionLayoutForGroup(null);
  const parts = desktop ? noPlanParts(view) : noPlanPhoneParts(tab);
  const hasWaitlist = cities.some((c) => !c.open);
  const step = selectedSlug ? <WaitlistStep slug={selectedSlug} opening={opening} /> : null;
  const error = mintError ? (
    <p className="mt-2 text-[13px] text-muted-foreground" data-testid="r3-empty-mint-error">{SLIP_REFUSAL_MESSAGES.mint_failed}</p>
  ) : null;
  return (
    <div className="mx-auto max-w-[1152px] px-4 py-6 pb-24" data-testid="r3-surface" data-r3-part="empty" data-view={desktop ? view : tab}>
      <header className={desktop ? "flex items-end justify-between gap-4" : ""}>
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: BOARD_TEXT }} data-testid="r3-eyebrow">
            YOUR PLAN
          </p>
          <h1 className={desktop ? "mt-1 text-[34px] font-bold leading-[1.1] text-foreground" : "mt-1 text-[26px] font-bold leading-[1.15] text-foreground"} data-testid="r3-title">
            Plan a trip
          </h1>
        </div>
        {desktop ? (
          <div className="flex items-center gap-2" data-testid="r3-views">
            {layout.views.map((v) => (
              <button
                key={v.id}
                type="button"
                aria-pressed={view === v.id}
                onClick={() => onView(v.id as NoPlanViewId)}
                className="inline-flex h-11 items-center whitespace-nowrap rounded-full border px-3 text-[13px] font-medium"
                style={view === v.id ? PILL_ON : PILL}
                data-testid={v.testId}
                data-active={view === v.id ? "true" : "false"}
              >
                {v.label}
              </button>
            ))}
          </div>
        ) : null}
      </header>
      {desktop ? null : <PhoneTabs tab={tab} onChange={onTab} />}

      <section className={desktop ? "mt-4 flex items-start gap-3" : "mt-3 flex flex-col gap-3"} data-testid="r3-days" data-day-count={1} data-stop-count={0}>
        {parts.card ? (
          <section
            className={`rounded-xl border border-border bg-card p-4 ${desktop && parts.map ? "w-[420px] shrink-0" : "w-full min-w-0"}`}
            data-testid="r3-no-plan-day"
          >
            <header className="flex items-baseline justify-between gap-2">
              <p className="text-[12px] font-semibold" style={{ color: BOARD_INK }} data-testid="r3-day-label">Day 1</p>
              <span className="text-[11px] text-muted-foreground" data-testid="r3-day-count">0 stops</span>
            </header>
            <h2 className="mt-2 text-[18px] font-bold leading-tight text-foreground" data-testid="r3-question" data-question="where">
              {R3_LANDING_COPY.whereTo}
            </h2>
            <p className="mt-1 text-[13px] text-muted-foreground" data-testid="r3-no-plan-line">{R3_LANDING_COPY.noPlanLine}</p>
            <div className="mt-3">
              <CityChips cities={cities} selectedSlug={selectedSlug} minting={minting} onPick={onPick} testId="r3-no-plan-cities" />
            </div>
            {step}
            {error}
          </section>
        ) : null}
        {parts.map ? (
          <div className="min-w-0 flex-1 self-stretch" data-testid="r3-map">
            <div className="relative overflow-hidden rounded-xl border" style={{ borderColor: BOARD_LINE, backgroundColor: BOARD_COLUMN, height: desktop ? 360 : 320 }} data-testid="r3-map-canvas-wrap">
              {map}
            </div>
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground" data-testid="r3-no-plan-map-caption">
              <span>{R3_LANDING_COPY.tapCity}</span>
              <span className="inline-flex items-center gap-1" data-testid="r3-no-plan-legend-open">
                <span aria-hidden="true" className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: BOARD_INK }} />
                {R3_LANDING_COPY.open}
              </span>
              {hasWaitlist ? (
                <span className="inline-flex items-center gap-1" data-testid="r3-no-plan-legend-waitlist">
                  <span aria-hidden="true" className="inline-block h-3 w-3 rounded-full border-2 bg-card" style={{ borderColor: BOARD_INK }} />
                  {R3_LANDING_COPY.waitlist}
                </span>
              ) : null}
            </p>
            {parts.chipsUnderMap ? (
              <div className="mt-3" data-testid="r3-no-plan-under-map">
                <CityChips cities={cities} selectedSlug={selectedSlug} minting={minting} onPick={onPick} testId="r3-no-plan-cities" />
                {step}
                {error}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
