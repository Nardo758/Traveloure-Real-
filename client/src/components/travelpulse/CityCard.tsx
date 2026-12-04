import { MapPin, Users, Bell, Check, Sparkles, Gem, MessageCircle, Info, Calendar } from "lucide-react";
import { ASK_EXPERT_COPY } from "@/lib/ask-expert-copy";
import { useBookingActionsShown } from "@/lib/signup-mode";
import { Link } from "wouter";
import { optimizeUnsplashUrl, unsplashResponsiveProps } from "@/lib/unsplash";
import { isReferencePhoto } from "@/lib/photo-provenance";
import { ReferencePhotoChip } from "@/components/ui/reference-photo-chip";
import { useExpertAvailability } from "@/lib/expert-availability";

/**
 * Shared city card — one component behind every "city" surface (Discover trending
 * grid, landing-page trending strip, By-Date destinations). Purely presentational:
 * consumers normalize their data into these props and pass their own handlers, so a
 * change here lands everywhere at once instead of drifting across three copies.
 *
 * Styled with the Ways-to-Earn palette tokens (--earn-*), which carry both light and
 * dark values — so the card themes automatically.
 *
 * Two variants:
 *   - "pulse":  city grid — pulse score, the market's status (CITY-1), travelers, price, crowds, deal, gems
 *   - "season": By-Date view — season score /10, ideal-month, event/package/expert counts
 */

export interface CityCardExperience {
  label: string;
  href: string;
}

export interface CityCardProps {
  variant: "pulse" | "season";
  /**
   * Landing-build lane (Lane-3's filed gap, ruled to land here): "compact" renders the
   * mock's small momentum tile — swatch/photo + trend pill + name + one meta line —
   * instead of the full card. ADDITIVE: omitted/"full" preserves every existing caller
   * byte-for-byte.
   */
  density?: "full" | "compact";
  /** Opt-in taller compact photo for the landing-page TravelPulse rail. */
  compactPhotoSize?: "regular" | "large";
  cityName: string;
  country: string;
  imageUrl?: string | null;
  /** Momentum rail: "Author / Wikimedia Commons, Licence" (ledger `2026-11-29-momentum-commons`). */
  photoCredit?: string | null;
  /** The photo page the credit links to. */
  photoCreditHref?: string | null;

  /** pulse: 0–100 pulse score · season: 0–10 season score (rendered "/10") */
  score?: number | null;

  // top-left photo badges
  /**
   * CITY-1 (ledger `2026-11-04-city1-marquee-defaults`): pulse shows the market's status label (Live / Beta /
   * Opening {Month yyyy} / Join the waitlist) here. The popularity "Hot" chip and the price-change % are removed.
   */
  statusLabel?: string | null;
  trendLabel?: string | null; // season: "Ideal month" / "Good month"
  activeTravelers?: number | null;
  alertCount?: number | null;
  inTrip?: boolean;

  // body
  highlight?: string | null;
  bestTime?: string | null; // appended to highlight ("· best Sep")
  temp?: string | null; // season
  vibeTags?: string[];

  // pulse economics
  avgPrice?: string | null;
  crowdLevel?: string | null;
  dealAlert?: string | null;
  trendingSpots?: number | null;
  hiddenGems?: number | null;

  // season counts (honest — hidden when 0)
  eventsCount?: number;
  packagesCount?: number;
  expertsCount?: number;

  // actions
  primaryLabel: string;
  onPrimary?: () => void;
  secondaryLabel?: string; // season: "More info"
  onSecondary?: () => void;
  onAsk?: () => void;
  experiences?: CityCardExperience[];
  onCardClick?: () => void;
  primaryTestId?: string;
  testId?: string;
}

export function CityCard(props: CityCardProps) {
  const {
    variant, cityName, country, imageUrl, score, statusLabel, trendLabel, activeTravelers,
    alertCount, inTrip, highlight, bestTime, temp, vibeTags = [], avgPrice,
    crowdLevel, dealAlert, trendingSpots, hiddenGems, eventsCount = 0, packagesCount = 0,
    expertsCount = 0, primaryLabel, onPrimary, secondaryLabel, onSecondary, onAsk,
    experiences = [], onCardClick, primaryTestId, testId,
  } = props;
  // SH-1 item 11: the card's expert link and Ask draw only when this city has an expert to ask.
  const expertAvailable = useExpertAvailability({ city: cityName });

  // Compact momentum tile (density="compact") — the mock's `.ct`: swatch/photo with a
  // trend pill, city name, one honest meta line. Score/crowd/experts render only when
  // present (§13); everything else of the full card is deliberately absent.
  if (props.density === "compact") {
    // K-7: no crowd claim on the tile.
    const compactMeta = [
      expertsCount > 0 ? `${expertsCount} ${expertsCount === 1 ? "expert" : "experts"}` : null,
    ].filter(Boolean);
    return (
      <div
        onClick={onCardClick}
        role={onCardClick ? "button" : undefined}
        tabIndex={onCardClick ? 0 : undefined}
        onKeyDown={onCardClick ? (e) => {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onCardClick(); }
        } : undefined}
        aria-label={onCardClick ? `View ${cityName}` : undefined}
        className={`group focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-[12px] ${onCardClick ? "cursor-pointer" : ""}`}
        data-testid={testId}
      >
        {/* #2135 / ledger `2026-11-29-momentum-commons`: a tile with no allowed photo renders NO band and
            NO reserved frame — the block is conditional, so nothing is drawn and the name is the whole tile. */}
        {imageUrl && (
          <div
            data-testid={testId ? `${testId}-photo` : undefined}
            className={`relative overflow-hidden rounded-[12px] ${props.compactPhotoSize === "large" ? "h-40 sm:h-44" : "h-24"}`}>
            <img
              src={optimizeUnsplashUrl(imageUrl, { w: props.compactPhotoSize === "large" ? 720 : 480 })}
              alt=""
              className="h-full w-full object-cover"
              loading="lazy"
            />
            {typeof score === "number" && score > 0 && (
              <span className="absolute left-2 top-2 rounded-[6px] bg-white px-[7px] py-[3px] font-mono text-[10px] font-semibold text-[var(--earn-ink)]">
                Trend {score}
              </span>
            )}
            {!props.photoCredit && isReferencePhoto({ url: imageUrl }) && (
              <ReferencePhotoChip testId={testId ? `${testId}-reference-photo` : undefined} />
            )}
          </div>
        )}
        <h4 className="mt-2 text-[14px] font-semibold text-[var(--earn-ink)]">{cityName}</h4>
        {props.photoCredit && (
          <p
            className="mt-0.5 text-[10px] leading-snug text-[var(--earn-muted)]"
            data-testid={testId ? `${testId}-photo-credit` : undefined}
          >
            {props.photoCreditHref ? (
              <a href={props.photoCreditHref} target="_blank" rel="noopener noreferrer" className="hover:underline">
                {props.photoCredit}
              </a>
            ) : (
              props.photoCredit
            )}
          </p>
        )}
        {compactMeta.length > 0 && (
          <div className="font-mono text-[10.5px] text-[var(--earn-muted)]">
            {compactMeta.join(" · ")}
          </div>
        )}
      </div>
    );
  }

  // No zero where the source has no value (footer-pages ruling, Sep 28, 2026): a stat renders only
  // when it is a finite number greater than 0; otherwise the element is omitted — never "0", never
  // a placeholder dash (§13).
  const isPositive = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
  const avgPriceNum = avgPrice != null && avgPrice !== "" ? Number(avgPrice) : NaN;
  // R4-7 (round 4): a nightly price is booking copy — hidden in waitlist mode (Lane 2's shared rule, A-3).
  const bookingShown = useBookingActionsShown();
  const showAvgPrice = bookingShown && isPositive(avgPriceNum);
  const showScore = isPositive(score);
  const showGems = isPositive(hiddenGems);
  const countSegments = [
    eventsCount > 0 ? `🎆 ${eventsCount} ${eventsCount === 1 ? "event" : "events"}` : null,
    packagesCount > 0 ? `📔 ${packagesCount} ${packagesCount === 1 ? "trip" : "trips"}` : null,
    expertsCount > 0 ? `🧭 ${expertsCount} ${expertsCount === 1 ? "expert" : "experts"}` : null,
  ].filter(Boolean) as string[];
  const expertHref = expertsCount > 0
    ? `/experts?role=local_expert&destination=${encodeURIComponent(cityName)}`
    : "/experts?role=travel_expert";

  return (
    <div
      onClick={onCardClick}
      role={onCardClick ? "button" : undefined}
      tabIndex={onCardClick ? 0 : undefined}
      onKeyDown={onCardClick ? (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onCardClick(); }
      } : undefined}
      aria-label={onCardClick ? `View ${cityName}` : undefined}
      className={`flex flex-col rounded-2xl overflow-hidden border transition-all duration-200 bg-[var(--earn-card)] border-[color:var(--earn-border)] hover:border-primary hover:shadow-[0_4px_16px_rgba(30,58,95,0.12)] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${onCardClick ? "cursor-pointer" : ""}`}
      data-testid={testId}
    >
      {/* ── Photo (whole card is the click target; photo is presentational) ── */}
      <div className="relative h-44 w-full overflow-hidden group">
        {imageUrl ? (
          <img
            src={optimizeUnsplashUrl(imageUrl, { q: 60 })}
            {...unsplashResponsiveProps(imageUrl, { q: 60 })}
            loading="lazy"
            alt={cityName}
            className="w-full h-full object-cover transition-transform duration-500 motion-reduce:transition-none group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-[color:var(--earn-teal-wash)]">
            <MapPin className="h-10 w-10 text-[color:var(--earn-teal)]/40" />
          </div>
        )}
        {/* R972 (Leon, Dec 3 2026): saturated photo, NO dark wash. The name/country live in the body. */}
        {/* Tier-1 reference-photo chip (2026-09-01-photo-tiers) — see compact-variant note above. */}
        {imageUrl && isReferencePhoto({ url: imageUrl }) && (
          <ReferencePhotoChip testId={testId ? `${testId}-reference-photo` : undefined} />
        )}

        {/* score pill (top-right) */}
        {typeof score === "number" && score > 0 && (
          <div className="absolute top-2.5 right-2.5 min-w-[38px] h-[38px] px-2 rounded-xl bg-white/95 shadow flex items-center justify-center gap-0.5">
            <span className="text-[15px] font-bold text-[var(--earn-teal-ink)] tabular-nums">{score}</span>
            {variant === "season" && <span className="text-[9px] font-semibold text-[var(--earn-muted)]">/10</span>}
          </div>
        )}

        {/* top-left badges */}
        <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
          {variant === "pulse" ? (
            statusLabel ? (
              <span className="px-2 py-0.5 rounded-md bg-white/95 text-[var(--earn-navy)] text-[11px] font-bold" data-testid={testId ? `${testId}-status` : undefined}>{statusLabel}</span>
            ) : null
          ) : (
            trendLabel && <span className="px-2 py-0.5 rounded-md bg-white/95 text-[var(--earn-gold-ink)] text-[11px] font-bold">☀️ {trendLabel}</span>
          )}
          {/* activeTravelers count suppressed per R3 — no absolute visitor count on traveler surfaces */}
          {typeof alertCount === "number" && alertCount > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-[var(--earn-coral-ink)] text-white text-[11px] font-medium flex items-center gap-1 tabular-nums"><Bell className="w-3 h-3" />{alertCount}</span>
          )}
        </div>

        {inTrip && (
          <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-md bg-[var(--earn-green)] text-[color:var(--earn-ink)] text-[11px] font-bold flex items-center gap-1"><Check className="w-3 h-3" />In Trip</span>
        )}

      </div>

      {/* ── Body ── */}
      <div className="p-3.5 flex flex-col flex-1">
        <div className="mb-2">
          <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--earn-teal-ink)]">
            {variant === "season" ? "By date" : "Destination"}
          </span>
          <h3 className="mt-0.5 text-[18px] font-bold leading-tight text-[var(--earn-navy)]">{cityName}</h3>
          <span className="mt-0.5 flex items-center gap-1 text-[11.5px] text-[var(--earn-muted)]">
            <MapPin className="w-3 h-3" />{country}
          </span>
        </div>
        {highlight && (
          <p className="text-[12.5px] leading-snug text-[var(--earn-teal-ink)] font-semibold mb-2 flex items-start gap-1.5">
            <Sparkles className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
            <span className="line-clamp-2">{highlight}{bestTime ? <span className="text-[var(--earn-gold-ink)]"> · {bestTime}</span> : null}</span>
          </p>
        )}

        {(vibeTags.length > 0 || temp) && (
          <div className="flex flex-wrap gap-1.5 mb-2.5">
            {temp && <span className="text-[11px] text-[var(--earn-muted)] bg-[color:var(--earn-chip)] px-2 py-0.5 rounded-full">🌡 {temp}</span>}
            {vibeTags.slice(0, 3).map((t) => (
              <span key={t} className="text-[11px] text-[var(--earn-muted)] bg-[color:var(--earn-chip)] px-2 py-0.5 rounded-full capitalize">{t}</span>
            ))}
            {vibeTags.length > 3 && <span className="text-[11px] text-[var(--earn-muted)] bg-[color:var(--earn-chip)] px-2 py-0.5 rounded-full">+{vibeTags.length - 3}</span>}
          </div>
        )}

        {/* K-7: no crowd-level pill — the price line only. */}
        {variant === "pulse" && showAvgPrice && (
          <div className="flex items-center justify-between gap-2 mb-2.5">
            {showAvgPrice && (
              <span className="text-[15px] font-bold text-[var(--earn-navy)] tabular-nums flex items-center gap-1">
                ${avgPrice}<span className="text-[11px] font-medium text-[var(--earn-muted)]">/night</span>
              </span>
            )}
          </div>
        )}

        {/* R4-7: a deal alert is price copy ("under $40/night") — hidden in waitlist mode with the price. */}
        {variant === "pulse" && bookingShown && dealAlert && (
          <div className="flex items-start gap-2 rounded-xl px-2.5 py-2 mb-2.5 text-[11.5px] font-semibold text-[var(--earn-green-ink)] bg-[color:var(--earn-teal-wash)] border border-[color:var(--earn-border)]">
            💰<span className="line-clamp-2">{dealAlert}</span>
          </div>
        )}

        {/* stat footer */}
        {variant === "pulse" ? (
          (showScore || showGems) && (
            <div className="flex items-center justify-between text-[11px] text-[var(--earn-muted)] border-t border-[color:var(--earn-border)] pt-2.5 mt-auto tabular-nums">
              {showScore && <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-[var(--earn-green)]" />Pulse {score}</span>}
              {showGems && <span className="flex items-center gap-1"><Gem className="w-3 h-3 text-[var(--earn-teal)]" />{hiddenGems} gems</span>}
            </div>
          )
        ) : (
          countSegments.length > 0 && (
            <div className="flex items-center gap-3 text-[11px] text-[var(--earn-muted)] border-t border-[color:var(--earn-border)] pt-2.5 mt-auto">
              {countSegments.map((s) => <span key={s}>{s}</span>)}
            </div>
          )
        )}

        {/* experience quick-links (§12 revenue entry) */}
        {expertAvailable && (
          <div className="mt-2.5 border-t border-[color:var(--earn-border)] pt-2.5">
            <Link
              href={expertHref}
              onClick={(e) => e.stopPropagation()}
              className="inline-flex min-h-[32px] items-center gap-1.5 text-[11px] font-semibold text-[var(--earn-teal-ink)] hover:underline"
              data-testid={`source-experts-${cityName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`}
            >
              {expertsCount > 0 ? <Users className="h-3.5 w-3.5" /> : <MessageCircle className="h-3.5 w-3.5" />}
              {expertsCount > 0 ? `${expertsCount} local experts` : ASK_EXPERT_COPY.button}
            </Link>
          </div>
        )}

        {experiences.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-2.5">
            {experiences.slice(0, 3).map((ex) => (
              <Link key={ex.href} href={ex.href} onClick={(e) => e.stopPropagation()}>
                <span className="text-[11px] font-semibold text-[var(--earn-teal-ink)] bg-[color:var(--earn-teal-wash)] px-2.5 py-1 rounded-full inline-flex items-center gap-1 cursor-pointer hover:brightness-95">
                  <Sparkles className="w-3 h-3" />{ex.label}
                </span>
              </Link>
            ))}
          </div>
        )}

        {/* actions — neutral outline primary; the whole card handles navigation, so
            these are distinct actions and stopPropagation to not double-fire card click */}
        <div className="flex items-center gap-2 mt-3">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onPrimary?.(); }}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--earn-teal-ink)] px-3 py-2 text-[13px] font-semibold text-white transition-colors hover:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
            data-testid={primaryTestId || (testId ? `${testId}-primary` : undefined)}
          >
            <MapPin className="w-4 h-4" />
            {primaryLabel}
          </button>
          {secondaryLabel && onSecondary && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onSecondary(); }}
              className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[var(--earn-muted)] bg-[var(--earn-card)] border border-[color:var(--earn-border)] hover:border-[color:var(--earn-teal)] hover:text-[var(--earn-teal-ink)] rounded-lg px-3 py-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--earn-teal)]"
              data-testid={testId ? `${testId}-secondary` : undefined}
            >
              <Info className="w-3.5 h-3.5" />{secondaryLabel}
            </button>
          )}
          {onAsk && expertAvailable && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onAsk(); }}
              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--earn-teal-ink)] bg-[color:var(--earn-teal-wash)] hover:brightness-95 rounded-lg px-2.5 py-2 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--earn-teal)]"
              data-testid={testId ? `${testId}-ask` : undefined}
            >
              <MessageCircle className="w-3.5 h-3.5" />{ASK_EXPERT_COPY.button}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
