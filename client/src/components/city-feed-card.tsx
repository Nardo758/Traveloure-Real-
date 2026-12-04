import { useFeedAddDay } from "@/lib/feed-add-day";
import React, { useEffect, useState } from "react";
import { eventPlacementHints } from "@shared/plan-item-ref";
import { useImpressionTracker } from "@/hooks/use-impression-tracker";
import { useQuery } from "@tanstack/react-query";
import { Button, buttonVariants } from "@/components/ui/button";
import { PlanActions } from "@/components/plan/PlanActions";
import { AskExpertButton } from "@/components/ask-expert-button";
import { EventGetTicketsButton } from "@/components/events/EventGetTicketsButton";
import { parseStoredCredit, type DetailsActionKey } from "@/lib/details";
import type { ReactNode } from "react";
import { PLAN_ACTIONS_COPY } from "@/lib/plan-actions";
import { GemDetails } from "@/components/details/GemDetails";
import { ServiceDetails } from "@/components/details/ServiceDetails";
import { useDetailsPhotos } from "@/hooks/use-details-photos";
import { CardActions } from "@/components/plan/CardActions";
import type { AskExpertButtonProps } from "@/components/ask-expert-button";
import { cardContentItem } from "@/lib/card-actions";
import { feedSaveIntent } from "@/lib/plan-actions";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { eventDrawerWhen } from "@/lib/event-drawer";
import { Calendar, ExternalLink, Info, MapPin, Plus, Star, CheckCircle2, Wifi, Waves, Globe, Tag, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import type { StockPhotoCredit } from "@/hooks/use-gem-photo";
import { useToast } from "@/hooks/use-toast";
import { getOrCreateGuestSessionId } from "@/lib/guest-session";
import { gemCategory, type MatchSuggestion } from "@/lib/feed-stream";
import { resolveBookability, type Bookability } from "@shared/bookability";
import { composeGemFactLine } from "@shared/gem-fact-line";
import { useExpertAvailability } from "@/lib/expert-availability";
import { isPartnerPriced, openPartnerPrice, partnerActivityPriceLabel } from "@/lib/partner-price";
import { feverCardPlace, partnerDisplayName } from "@/lib/fever-card-place";
import { PARTNER_COMMISSION_NOTE, PARTNER_PRICE_LINK_LABEL, partnerCommissionShown } from "@/lib/browse-supply";
import { useBrowseSaveToPlan } from "@/lib/browse-save";
import { compactCredit } from "@/lib/gem-photo-credit";
import { useBookingActionsShown } from "@/lib/signup-mode";
import { WAITLIST_COPY } from "@/lib/waitlist-copy";
import type { BentoCompactActionState } from "@/lib/bento-action-state";
import { isReferencePhoto } from "@/lib/photo-provenance";
import { ReferencePhotoChip } from "@/components/ui/reference-photo-chip";
import { SaveToggle } from "@/components/SaveToggle";
import { buildSaveItem } from "@/lib/saved-items";
import type { SaveItemBody } from "@shared/saved-items";
import { wikimediaSrcSet } from "@shared/photo-srcset";
import { stripPartnerCardPhrase } from "@shared/banned-copy";
import { GemPhotoMedia } from "@/components/gem-photo-band";
import { formatCalendarDate } from "@/lib/calendar-date";

// Bookability (native | deeplink | info_only) is DERIVED, never stored. The single
// source of truth is `resolveBookability` in @shared/bookability — both this client
// and the server (location-view payload) read it.

/**
 * Build srcSet + sizes for retina delivery.
 *
 * R2-3: the Wikimedia branch is what the probe found missing — every Commons URL fell through with
 * no srcSet, so the browser fetched the 9–16 MB original. `wikimediaSrcSet` asks only for
 * MediaWiki's standard thumb steps and never wider than `maxWidth`; the original stays the `src`
 * fallback, so a browser (or a failed thumb) still shows the photograph.
 */
function buildSrcSet(url: string | null | undefined): { srcSet?: string; sizes: string } {
  const sizes = "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw";
  if (!url) return { sizes };
  if (url.includes("unsplash.com") || url.includes("images.unsplash.com")) {
    const [base, qs = ""] = url.split("?");
    const p1 = new URLSearchParams(qs);
    p1.set("w", "800");
    p1.set("auto", "format"); // AVIF/WebP for capable browsers
    p1.delete("fm");
    const p2 = new URLSearchParams(qs);
    p2.set("w", "1600");
    p2.set("auto", "format");
    p2.delete("fm");
    return { srcSet: `${base}?${p1} 800w, ${base}?${p2} 1600w`, sizes };
  }
  const wikimedia = wikimediaSrcSet(url);
  if (wikimedia) return { srcSet: wikimedia, sizes };
  return { sizes };
}

// Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬ Family-card grammar helpers (2026-08-25-card-family) Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬
// Mono face for the facts row / source row / count badges — same per-file local
// const pattern as expert-card.tsx and the feed/* panels.
const EARN_MONO = "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

interface CardFact {
  value: string;
  label: string;
  /** Optional per-fact testid, so a fact that re-homes an existing meta row keeps its id. */
  testid?: string;
}

/**
 * Three-column mono facts row (family grammar). §13: only REAL facts render —
 * an absent fact is omitted, never placeholdered — so the row can carry fewer
 * than three columns, and disappears entirely when the record has none.
 */
function FactsRow({ facts, testid }: { facts: CardFact[]; testid?: string }) {
  const real = facts.filter((f) => f.value && f.value.trim().length > 0).slice(0, 3);
  if (real.length === 0) return null;
  return (
    <div className="grid grid-cols-3 gap-2 border-t border-border pt-2" data-testid={testid}>
      {real.map((f) => (
        <div key={f.label} className="min-w-0">
          <div
            className="text-[12.5px] font-semibold leading-none truncate"
            style={{ fontFamily: EARN_MONO }}
            data-testid={f.testid}
          >
            {f.value}
          </div>
          <div
            className="mt-1 text-[9.5px] uppercase tracking-wide leading-none text-muted-foreground truncate"
            style={{ fontFamily: EARN_MONO }}
          >
            {f.label}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Mono source row (2026-08-25-card-source-link): an in-platform id link when the
 * card resolves to a Traveloure entity, a plain partner LABEL when the source is
 * affiliate/external (never a raw partner URL on the face — §16), and nothing at
 * all when the card has no real source (§13).
 */
function SourceRow({
  href,
  label,
  testid,
}: {
  href?: string | null;
  label: string;
  testid?: string;
}) {
  if (!label) return null;
  const inner = (
    <span className="inline-flex items-center gap-1 min-w-0">
      <MapPin className="w-3 h-3 flex-shrink-0" />
      <span className="truncate">{label}</span>
    </span>
  );
  return (
    <div
      className="flex items-center text-[11px] text-muted-foreground"
      style={{ fontFamily: EARN_MONO }}
      data-testid={testid}
    >
      {href ? (
        <a
          href={href}
          className="inline-flex items-center gap-1 min-w-0 hover:underline"
          onClick={(e) => e.stopPropagation()}
        >
          {inner}
        </a>
      ) : (
        inner
      )}
    </div>
  );
}

// Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬ Compact-density helpers (2026-08-26-bento-compact-density) Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬
// Phase 2e Part A: the "compact" bento layout replaces the 3-column FactsRow with
// ONE mono meta line, truncates the title to a single line, and drops the photo
// band to 84px. §13 is unchanged — every meta fragment is omitted when its field
// is absent (joinMeta drops empty/whitespace parts), never placeholdered.
function joinMeta(...parts: Array<string | null | undefined>): string {
  return parts
    .filter((p) => p && String(p).trim().length > 0)
    .map((p) => String(p))
    .join(" · ");
}

/** Single mono meta line for compact cards. Renders nothing when empty (§13). */
function CompactMetaLine({ text, testid }: { text: string; testid?: string }) {
  if (!text) return null;
  return (
    <div
      className="text-[11px] text-muted-foreground truncate"
      style={{ fontFamily: EARN_MONO }}
      data-testid={testid}
    >
      {text}
    </div>
  );
}

/** A gem's area DISPLAY name — a real display field only (§13): `gem.neighborhood`
 *  is the slug and is never rendered; no display name ⇒ the area is omitted. */
export function gemAreaName(gem: any): string | null {
  const v = gem?.neighborhoodName ?? gem?.neighborhood_name ?? gem?.areaName ?? null;
  return typeof v === "string" && v.trim().length > 0 ? v : null;
}

/**
 * CC BY-SA credit. Absent (including a CC0 photo) renders nothing. CMS-1 (ledger `2026-11-04-cms1-launch-screens`): a
 * stock fallback photo renders its own credit here — the photographer (linked to the photo page) and the source (linked
 * to its licence) — and the record's stored credit wins when both exist.
 */
/** C-1 (round 2): one compact credit line — "Author / Site, Licence", linked; nothing when the credit is empty. */
function CompactCreditLine({ credit, className, testId }: { credit: string; className: string; testId: string }) {
  const compact = compactCredit(credit);
  if (!compact) return null;
  const link = (href: string | null, text: string) =>
    href ? (
      <a href={href} target="_blank" rel="noopener noreferrer" className="underline">
        {text}
      </a>
    ) : (
      text
    );
  return (
    <p className={className} data-testid={testId}>
      {link(compact.sourceUrl, compact.who)}
      {compact.licence ? <>{", "}{link(compact.licenceUrl, compact.licence)}</> : null}
    </p>
  );
}

export function GemImageCredit({ gem, photoUrl, stockCredit = null }: { gem: any; photoUrl: string | null; stockCredit?: StockPhotoCredit | null }) {
  const credit = typeof gem?.imageCredit === "string" ? gem.imageCredit.trim() : "";
  if (!photoUrl) return null;
  // C-1 (round 2): the stored credit, compact — attribution and licence as links, no raw URL on the card.
  if (compactCredit(credit)) {
    return <CompactCreditLine credit={credit} className="text-[10px] leading-snug text-muted-foreground" testId={`gem-image-credit-${gem.id}`} />;
  }
  if (!stockCredit) return null;
  return (
    <p className="text-[10px] leading-snug text-muted-foreground" data-testid={`gem-stock-credit-${gem.id}`}>
      <a href={stockCredit.link} target="_blank" rel="noopener noreferrer" className="underline">
        {stockCredit.name}
      </a>
      {" · "}
      <a href={stockCredit.licenseUrl} target="_blank" rel="noopener noreferrer" className="underline">
        {stockCredit.source}
      </a>
    </p>
  );
}

/** Hours and admission, then "Checked … · Source: <link>". No hours and no admission → nothing. */
function GemOfficialFacts({ gem }: { gem: any }) {
  const line = composeGemFactLine({
    hours: gem?.hours,
    admission: gem?.admission,
    sourceUrl: gem?.sourceUrl,
    factCheckedOn: gem?.factCheckedOn,
  });
  if (!line) return null;
  const ending = line.checkedLabel && line.sourceUrl;
  return (
    <p className="text-[11px] text-muted-foreground leading-snug" data-testid={`gem-fact-line-${gem.id}`}>
      {line.lead}
      {line.lead && ending ? ". " : null}
      {ending ? (
        <>
          Checked {line.checkedLabel} · Source:{" "}
          <a
            href={line.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline break-all"
            onClick={(e) => e.stopPropagation()}
          >
            {line.sourceUrl}
          </a>
        </>
      ) : null}
    </p>
  );
}

/** Gem attribution (2026-08-29 Replit-audit rulings 1+2): the server resolves
 *  `curated_by_expert_id` into `gem.curatedBy` — a REAL user row or null, never
 *  a fabricated name (§13). These read only that resolved shape. */
function gemCurator(gem: any): { id: string; firstName: string | null; lastName: string | null; profileImageUrl?: string | null } | null {
  const c = gem?.curatedBy;
  return c && typeof c.id === "string" && c.id.length > 0 ? c : null;
}

/** Short display name for a curator ("Yuki"); null when nothing real to show. */
function gemCuratorShortName(gem: any): string | null {
  const c = gemCurator(gem);
  if (!c) return null;
  const name = (c.firstName ?? "").trim() || (c.lastName ?? "").trim();
  return name.length > 0 ? name : null;
}

/** Full display name for a curator ("Yuki Tanaka"); null when nothing real to show. */
export function gemCuratorFullName(gem: any): string | null {
  const c = gemCurator(gem);
  if (!c) return null;
  const name = [c.firstName, c.lastName]
    .map((p) => (p ?? "").trim())
    .filter(Boolean)
    .join(" ");
  return name.length > 0 ? name : null;
}

/** Compact duration label (Phase 2f): whole hours read "{n} hr(s)", anything else
 *  "{n} min". §13: no duration field ⇒ null (the fragment is omitted, not zeroed). */
function compactDuration(mins: unknown): string | null {
  const n = typeof mins === "number" ? mins : Number(mins);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n % 60 === 0) {
    const h = n / 60;
    return `${h} hr${h === 1 ? "" : "s"}`;
  }
  return `${n} min`;
}

/**
 * The compact meta line's SOURCE fragment (Phase 2f + 2026-08-25-card-source-link):
 * a provider HANDLE resolves to an in-platform storefront link (`/s/:handle`); a
 * provider NAME with no handle is a plain label (no link — there is no id to key on);
 * affiliate supply is a partner LABEL ("via {Partner}", never a raw URL — §16). §13:
 * a row with no attributable source returns null and the fragment is omitted.
 */
function compactSource(item: any): { label: string; href: string | null } | null {
  const handle = item?.providerHandle ?? item?.expertHandle ?? item?.handle;
  if (typeof handle === "string" && handle.trim().length > 0) {
    const h = handle.trim().replace(/^@/, "");
    return { label: `@${h}`, href: `/s/${h}` };
  }
  const name = item?.providerName ?? item?.expertName ?? item?.vendorName;
  if (typeof name === "string" && name.trim().length > 0) {
    return { label: name.trim(), href: null };
  }
  const partner = item?.affiliatePartner ?? item?.partnerName ?? item?.supplierName;
  if (typeof partner === "string" && partner.trim().length > 0) {
    return { label: `via ${partner.trim()}`, href: null };
  }
  return null;
}

/** Compact meta line carrying an optional LINKED source fragment (Phase 2f). The
 *  duration is plain mono text; the source is a storefront link when it has an href,
 *  a plain label otherwise. Renders nothing when both are absent (§13). */
function CompactSourceMetaLine({
  duration,
  source,
  testid,
}: {
  duration: string | null;
  source: { label: string; href: string | null } | null;
  testid?: string;
}) {
  if (!duration && !source) return null;
  return (
    <div
      className="text-[11px] text-muted-foreground truncate"
      style={{ fontFamily: EARN_MONO }}
      data-testid={testid}
    >
      {duration && <span>{duration}</span>}
      {duration && source && <span> · </span>}
      {source &&
        (source.href ? (
          <a href={source.href} className="hover:underline" onClick={(e) => e.stopPropagation()}>
            {source.label}
          </a>
        ) : (
          <span>{source.label}</span>
        ))}
    </div>
  );
}

/** Make a whole card the link (family grammar): Enter/Space activate too. */
function cardLinkProps(onActivate: () => void) {
  return {
    role: "link" as const,
    tabIndex: 0,
    onClick: onActivate,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onActivate();
      }
    },
  };
}

/** §4a: a passive cue that makes the card-body detail path discoverable. */
function CompactInfoCue({ testid }: { testid: string }) {
  return (
    <Info
      aria-hidden="true"
      className="pointer-events-none absolute right-2 top-2 h-3.5 w-3.5"
      style={{ color: "var(--earn-muted)" }}
      data-testid={testid}
    />
  );
}

// Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬ Type metadata Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬

interface TypeMeta {
  label: string;
  emoji: string;
  tagBg: string;
  tagText: string;
  phBg: string;
  phText: string;
  /** Photo-band fallback gradient (family grammar: gradient + tag, no grey box). */
  phGrad: string;
}

export function gemTypeMeta(placeType: string | null | undefined): TypeMeta {
  const cat = gemCategory(placeType);
  const t = (placeType ?? "").toLowerCase();

  if (cat === "photo_spots") {
    return { label: "Photo spot", emoji: "Ãƒ°Ã…¸“·", tagBg: "bg-teal-50", tagText: "text-teal-700", phBg: "bg-teal-50", phText: "text-teal-600", phGrad: "bg-gradient-to-br from-teal-50 via-teal-100 to-teal-200/70" };
  }
  if (cat === "stay") {
    const isMarquee = ["ryokan", "resort", "boutique"].some((k) => t.includes(k));
    return {
      // SH-1 item 1: the card shows one of five labels; a marquee stay still reads "Stay".
      label: "Stay",
      emoji: isMarquee ? "Ãƒ°Ã…¸¯" : "Ãƒ°Ã…¸¨",
      tagBg: "bg-blue-50",
      tagText: "text-blue-700",
      phBg: "bg-blue-50",
      phText: "text-blue-600",
      phGrad: "bg-gradient-to-br from-blue-50 via-blue-100 to-blue-200/70",
    };
  }
  if (cat === "eat") {
    return { label: "Eat", emoji: "Ãƒ°Ã…¸µ", tagBg: "bg-pink-50", tagText: "text-pink-700", phBg: "bg-pink-50", phText: "text-pink-600", phGrad: "bg-gradient-to-br from-pink-50 via-pink-100 to-pink-200/70" };
  }

  // "do" — distinguish landmark, day-trip, and general attraction
  const isLandmark = ["temple", "shrine", "palace", "castle", "landmark", "monument"].some((k) => t.includes(k));
  const isDayTrip = ["day trip", "day-trip", "daytrip"].some((k) => t.includes(k));
  if (isDayTrip) {
    return { label: "Do", emoji: "Ãƒ°Ã…¸Ã…¡Ã…’", tagBg: "bg-indigo-50", tagText: "text-indigo-700", phBg: "bg-indigo-50", phText: "text-indigo-600", phGrad: "bg-gradient-to-br from-indigo-50 via-indigo-100 to-indigo-200/70" };
  }
  if (isLandmark) {
    return { label: "Do", emoji: "Ãƒ°Ã…¸Ã…’Ã¢â‚¬°", tagBg: "bg-stone-100", tagText: "text-stone-700", phBg: "bg-stone-100", phText: "text-stone-600", phGrad: "bg-gradient-to-br from-stone-100 via-stone-200 to-stone-300/70" };
  }
  return { label: "Do", emoji: "Ãƒ¢Ã¢â‚¬º©", tagBg: "bg-amber-50", tagText: "text-amber-800", phBg: "bg-amber-50", phText: "text-amber-700", phGrad: "bg-gradient-to-br from-amber-50 via-amber-100 to-amber-200/70" };
}

// Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬ Three-state action row (family grammar) Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬
// Book now (teal) / Add to trip (navy) / Ask an expert (outline). The teal and
// navy fills come from the earn tokens; every handler stops propagation so the
// card-as-link container never double-fires.
const BOOK_BTN_STYLE = { background: "var(--earn-teal)", color: "#fff", border: "none" } as const;
const ADD_BTN_STYLE = { background: "transparent", color: "var(--earn-navy)", border: "1px solid var(--earn-navy)" } as const;

// Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬ Booking badge Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬

function BookingBadge({ level }: { level: Bookability }) {
  // Lane 2 (A-3): a booking badge is booking copy — not drawn in waitlist mode.
  const shown = useBookingActionsShown();
  if (!shown) return null;
  if (level === "native") {
    return (
      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded tracking-wide bg-teal-50 text-teal-700 whitespace-nowrap">
        Book on Traveloure
      </span>
    );
  }
  if (level === "deeplink") {
    return (
      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded tracking-wide bg-blue-50 text-blue-700 whitespace-nowrap">
        Affiliate link
      </span>
    );
  }
  return (
    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded tracking-wide bg-gray-100 text-gray-500 whitespace-nowrap">
      Not bookable
    </span>
  );
}

// Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬ Match strip Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬

function MatchedServiceStrip({
  suggestion,
  id,
  city,
}: {
  suggestion: MatchSuggestion;
  id: string;
  city?: string;
}) {
  // Lane 2 (A-3): the strip's actions are bookings ("Book both", "Reserve") — not drawn in waitlist mode.
  const bookingShown = useBookingActionsShown();
  const { toast } = useToast();
  const [requested, setRequested] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const isRequest = suggestion.isRequest === true;
  // SH-1 item 11: a suggestion that sends the traveler to the expert directory (the "do" gem's
  // "local guide · Book guide") is an expert CTA — it draws only when this city has an expert to ask.
  const isExpertSuggestion = !isRequest && /^\/(local-)?experts(\/|\?|$)/.test(suggestion.href ?? "");
  const expertAvailable = useExpertAvailability({ city });

  async function handleRequest() {
    if (requested || submitting || !suggestion.offeringTypeKey) return;
    setSubmitting(true);
    try {
      const resp = await fetch("/api/services/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          offeringTypeKey: suggestion.offeringTypeKey,
          city: city ?? "",
          guestSessionId: getOrCreateGuestSessionId(),
        }),
      });
      // Dead endpoints return 200-HTML via the Vite catch-all (CLAUDE.md §9), so resp.ok
      // alone would show a FALSE "Request recorded" success. Require a real JSON response.
      const isJson = (resp.headers.get("content-type") ?? "").includes("application/json");
      if (!resp.ok || !isJson) throw new Error(`Request failed: ${resp.status}`);
      setRequested(true);
      toast({
        title: "Request recorded",
        description: `We'll notify you when ${suggestion.matchText} becomes available.`,
      });
    } catch {
      toast({ title: "Could not send request", variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  }

  if (isExpertSuggestion && !expertAvailable) return null;
  // A request ("notify me") and an expert door are not bookings; every other suggestion is.
  if (!bookingShown && !isRequest && !isExpertSuggestion) return null;

  return (
    <div
      className="border-t border-dashed border-border pt-2 mt-1 flex items-center gap-2 flex-wrap"
      data-testid={`suggestion-${id}`}
    >
      <span className="text-[11px] text-muted-foreground flex-1 min-w-[100px]">
        {suggestion.icon}{" "}
        {isRequest ? (
          <span className="text-foreground font-semibold">{suggestion.matchText}</span>
        ) : (
          <>
            matched:{" "}
            <strong className="text-foreground font-semibold">{suggestion.matchText}</strong>
          </>
        )}
      </span>
      {isRequest ? (
        requested ? (
          <span
            className="flex items-center gap-1 text-[11px] text-green-700 font-semibold flex-shrink-0"
            data-testid={`status-requested-service-${id}`}
          >
            <CheckCircle2 className="w-3 h-3" />
            Requested
          </span>
        ) : (
          <Button
            size="sm"
            variant="outline"
            className="h-6 text-[11px] px-2.5 flex-shrink-0 font-semibold border-dashed"
            disabled={submitting}
            data-testid={`btn-request-service-${id}`}
            data-offering-type={suggestion.offeringTypeKey}
            onClick={handleRequest}
          >
            {suggestion.actionLabel}
          </Button>
        )
      ) : (
        <Button
          size="sm"
          className={cn(
            "h-6 text-[11px] px-2.5 flex-shrink-0 font-semibold",
            suggestion.actionVariant === "affiliate"
              ? "bg-blue-600 hover:bg-blue-700 text-white border-blue-600"
              : "",
          )}
          asChild
        >
          <a href={suggestion.href}>{suggestion.actionLabel}</a>
        </Button>
      )}
    </div>
  );
}

// Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬ More Info Sheet Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬

type MoreInfoCardType = "gem" | "event" | "vendor-service" | "supply";

interface MoreInfoSheetProps {
  open: boolean;
  onClose: () => void;
  cardType: MoreInfoCardType;
  data: any;
  /** #330: when set, the sheet offers Save. The compact tile's one primary action is not
   *  Save, so Save lives here, on the detail path its tap opens. */
  saveItem?: SaveItemBody | null;
  /**
   * GATE-1 (ledger `2026-11-03-gate1-partner1`): the event drawer's one action. `saveToPlan` draws "Save to plan"
   * (waitlist + signed out); otherwise `onAdd` is the card's own add path under the card's own label.
   */
  /** CAP-2 Phase 3: the drawer's save, rendered by PlanActions ("Save to plan" / "Saved to plan"). */
  action?: { placeable: boolean; savedKey: string | null; onAdd?: () => void; disabled?: boolean; city?: string | null; dayNumber?: number | null } | null;
  /**
   * F1 (Leon, Nov 19): "Ask an expert" on the sheet a tile opens. A compact tile draws one action (R755), so
   * the ask lives here. Drawn only while the city has an expert to ask.
   */
  ask?: { city: string; subject: string; direct?: AskExpertButtonProps["direct"] } | null;
}

// C3 / R4 (cosmetic-public-surfaces dispatch): at desktop widths the details sheet opened as a
// full-width, mostly-empty 85vh bottom drawer. R4 rules a right-side panel (â‰¤480px) at `lg`
// (1024px) and above, staying a bottom sheet below it. `client/src/hooks/use-mobile.tsx` exists
// but is fixed at 768px for a different purpose (checked first, per the dispatch's mechanics
// note); this is a local, single-consumer media query rather than widening that hook's meaning.
/** A shared link carries ?gem=<id>; closing the sheet removes it, leaving the plain city page. */
function clearGemParam() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (url.searchParams.has("gem")) {
    url.searchParams.delete("gem");
    window.history.replaceState({}, "", url.toString());
  }
}

export function useIsDesktopPanel(): boolean {
  const [isDesktop, setIsDesktop] = useState(false);
  React.useEffect(() => {
    const mql = window.matchMedia("(min-width: 1024px)");
    const onChange = () => setIsDesktop(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);
  return isDesktop;
}

/**
 * The event drawer's body (GATE-1 + PARTNER-1, ledger `2026-11-03-gate1-partner1`): one action row, the About block only
 * for our reviewed text, and the commission line only where the partner link works and purchases are on sale.
 * Exported so it renders outside the sheet's portal in tests.
 */
export function EventSheetBody({ data, action }: { data: any; action?: MoreInfoSheetProps["action"] }) {
  const purchasesAllowed = useBookingActionsShown();
  const partnerPlace = feverCardPlace(data);
  const partnerName = partnerDisplayName(data.partnerName);
  const when = eventDrawerWhen(data.date, data.endDate);
  return (
  <div className="flex flex-col gap-4 pt-2">
    {/* GATE-1: the drawer's one action row. */}
    {action && action.onAdd ? (
      <PlanActions
        site="bento"
        city={action.city ?? null}
        save={{
          placeable: action.placeable,
          savedKey: action.savedKey,
          dayNumber: action.dayNumber ?? null,
          disabled: action.disabled,
          testId: `btn-add-event-sheet-${data.id}`,
          className: "self-start inline-flex h-8 items-center rounded-md border border-border px-3 text-xs font-semibold",
          onClick: action.onAdd,
        }}
      />
    ) : null}

    {/* R3-9 (round 3 ruling): the image when the event has one. */}
    {typeof data.imageUrl === "string" && data.imageUrl.trim() ? (
      <img src={data.imageUrl} alt={typeof data.title === "string" ? data.title : ""} loading="lazy" className="w-full max-h-[220px] rounded-md object-cover" data-testid={`event-sheet-image-${data.id}`} />
    ) : null}

    {/* R3-9: the date always (when the event states one), the time when it is stated. */}
    {when ? (
      <div data-testid={`event-when-${data.id}`}>
        <p className="text-[13px] font-semibold text-foreground mb-1">When</p>
        <p className="text-[13px] text-foreground" data-testid={`event-when-date-${data.id}`}>{when.dateLine}</p>
        {when.timeLine ? <p className="text-[13px] text-muted-foreground" data-testid={`event-when-time-${data.id}`}>{when.timeLine}</p> : null}
      </div>
    ) : null}

    {/* PARTNER-1: the description is our own reviewed text only (the server sends nothing else); no text ⇒ no
        "About" heading, never a placeholder. */}
    {typeof data.description === "string" && data.description.trim() ? (
      <div data-testid={`event-about-${data.id}`}>
        <p className="text-[13px] font-semibold text-foreground mb-1">About</p>
        <p className="text-[13px] text-muted-foreground leading-relaxed">{data.description}</p>
      </div>
    ) : null}

    {Array.isArray(data.highlights) && data.highlights.length > 0 && (
      <div>
        <p className="text-[13px] font-semibold text-foreground mb-1.5">Highlights</p>
        <ul className="flex flex-col gap-1">
          {(data.highlights as string[]).map((h, i) => (
            <li key={i} className="flex items-start gap-1.5 text-[13px] text-muted-foreground">
              <span className="text-amber-500 mt-0.5">â€¢</span>
              {h}
            </li>
          ))}
        </ul>
      </div>
    )}

    {partnerName && (
      <p className="text-[13px] text-foreground break-words" data-testid="event-partner-name">{partnerName}</p>
    )}

    {partnerPlace ? (
      (partnerPlace.label || partnerPlace.credit) && (
        <div>
          <p className="text-[13px] font-semibold text-foreground mb-1">Area</p>
          {partnerPlace.label && (
            <p className="text-[13px] text-foreground" data-testid="event-area">{partnerPlace.label}</p>
          )}
          {partnerPlace.credit && (
            <p className="text-[11px] text-muted-foreground mt-1" data-testid="event-osm-credit">{partnerPlace.credit}</p>
          )}
        </div>
      )
    ) : (data.venueName || data.venueAddress) && (
      <div>
        <p className="text-[13px] font-semibold text-foreground mb-1">Venue</p>
        {data.venueName && <p className="text-[13px] text-foreground">{data.venueName}</p>}
        {data.venueAddress && (
          <a
            href={`https://maps.google.com/?q=${encodeURIComponent(data.venueAddress)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-start gap-1.5 text-[13px] text-blue-600 hover:underline mt-0.5"
            data-testid="link-event-venue"
          >
            <MapPin className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
            {data.venueAddress}
          </a>
        )}
      </div>
    )}

    {partnerCommissionShown(typeof data.bookingToken === "string" && !!data.bookingToken, purchasesAllowed) ? (
      <p className="text-[13px] text-muted-foreground break-words" data-testid="event-partner-commission">{PARTNER_COMMISSION_NOTE}</p>
    ) : null}

    {data.tips && (
      <div className="bg-amber-50 rounded-lg px-3 py-2.5">
        <p className="text-[12px] font-semibold text-amber-700 mb-0.5">Tips</p>
        <p className="text-[13px] text-amber-800 leading-relaxed">{data.tips}</p>
      </div>
    )}

    {(data.category || data.subcategory) && (
      <div className="flex gap-2">
        {data.category && (
          <span className="text-[11px] bg-muted rounded-full px-2.5 py-0.5 text-muted-foreground capitalize">{data.category}</span>
        )}
        {data.subcategory && (
          <span className="text-[11px] bg-muted rounded-full px-2.5 py-0.5 text-muted-foreground capitalize">{data.subcategory}</span>
        )}
      </div>
    )}
  </div>
  );
}

function MoreInfoSheet({ open, onClose, cardType, data, saveItem, action, ask }: MoreInfoSheetProps) {
  const isDesktopPanel = useIsDesktopPanel();
  const askAvailable = useExpertAvailability({ city: ask?.city ?? null });
  // F4: the event sheet's body draws its own add (`EventSheetBody`); a gem's or a place's is drawn in the row above it.
  const sheetAdd = cardType !== "event" && action?.onAdd ? action : null;
  // Thin gem detail (2026-08-29 Replit-audit ruling 3): the sheet renders the
  // ruled TEASER set only. Address, the locals-vs-tourists popularity ratio,
  // the "goes mainstream" forecast and the discovery status were REMOVED —
  // the server no longer ships them (shared/gem-teaser.ts) and this render
  // must not resurrect them from a stale or hand-built payload.
  const renderGemContent = () => (
    <div className="flex flex-col gap-4 pt-2">
      {saveItem?.contentName && (
        <SaveToggle item={saveItem} showLabel testId={`btn-save-gem-sheet-${data.id}`} className="self-start" />
      )}
      {/* Byline (2026-08-29 Replit-audit ruling 1): server-resolved curator only —
          no curatedBy ⇒ no byline, never a fabricated attribution (§13). */}
      {gemCuratorFullName(data) && (
        <p
          className="text-[12px] text-muted-foreground"
          style={{ fontFamily: EARN_MONO }}
          data-testid={`gem-curated-by-${data.id}`}
        >
          Curated by {gemCuratorFullName(data)}
        </p>
      )}

      {/* C4 (cosmetic-public-surfaces dispatch): the card face already prefers
          `whyLocalsLoveIt || description` (see the compact gem card render, ~line 851 below),
          but this sheet rendered both sections unconditionally, so a gem whose two fields are
          identical printed the same sentence twice under "About" and "Why locals love it".
          Render "About" only when the two differ — never when whyLocalsLoveIt is absent, since
          then description IS the only copy. Gem card rows themselves are untouched. */}
      {data.description && data.description !== data.whyLocalsLoveIt && (
        <div>
          <p className="text-[13px] font-semibold text-foreground mb-1">About</p>
          <p className="text-[13px] text-muted-foreground leading-relaxed">{data.description}</p>
        </div>
      )}

      {Array.isArray(data.bestFor) && data.bestFor.length > 2 && (
        <div>
          <p className="text-[13px] font-semibold text-foreground mb-1.5">Good for</p>
          <div className="flex flex-wrap gap-1.5">
            {(data.bestFor as string[]).map((tag) => (
              <span key={tag} className="text-[11px] bg-amber-50 text-amber-800 rounded-full px-2.5 py-0.5">
                {tag}
              </span>
            ))}
          </div>
        </div>
      )}

      {data.whyLocalsLoveIt && (
        <div>
          <p className="text-[13px] font-semibold text-foreground mb-1">Why locals love it</p>
          <p className="text-[13px] text-muted-foreground leading-relaxed">{data.whyLocalsLoveIt}</p>
        </div>
      )}
      {typeof data.imageCredit === "string" && data.imageCredit.trim() ? (
        <CompactCreditLine credit={data.imageCredit.trim()} className="text-[12px] text-muted-foreground" testId={`gem-image-credit-sheet-${data.id}`} />
      ) : null}
      <GemOfficialFacts gem={data} />
    </div>
  );

  const renderEventContent = () => <EventSheetBody data={data} action={action} />;

  const renderVendorServiceContent = () => (
    <div className="flex flex-col gap-4 pt-2">
      {data.description && (
        <div>
          <p className="text-[13px] font-semibold text-foreground mb-1">About</p>
          <p className="text-[13px] text-muted-foreground leading-relaxed">{data.description}</p>
        </div>
      )}

      {Array.isArray(data.whatIncluded) && data.whatIncluded.length > 0 && (
        <div>
          <p className="text-[13px] font-semibold text-foreground mb-1.5">What's included</p>
          <ul className="flex flex-col gap-1">
            {(data.whatIncluded as string[]).map((item, i) => (
              <li key={i} className="flex items-start gap-1.5 text-[13px] text-muted-foreground">
                <CheckCircle2 className="w-3.5 h-3.5 text-green-500 mt-0.5 flex-shrink-0" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      )}

      {data.requirements && (
        <div>
          <p className="text-[13px] font-semibold text-foreground mb-1">Requirements</p>
          <p className="text-[13px] text-muted-foreground leading-relaxed">{data.requirements}</p>
        </div>
      )}

      {(data.meetingPoint || data.pickupAvailable != null) && (
        <div>
          <p className="text-[13px] font-semibold text-foreground mb-1">Meeting point</p>
          {data.meetingPoint && <p className="text-[13px] text-muted-foreground">{data.meetingPoint}</p>}
          {data.pickupAvailable != null && (
            <p className="text-[12px] text-muted-foreground mt-0.5">
              {data.pickupAvailable ? "Ãƒ¢Ã…““ Hotel pickup available" : "No pickup — self-arrival"}
            </p>
          )}
        </div>
      )}

      {data.cancellationPolicy && (
        <div className="bg-muted rounded-lg px-3 py-2.5">
          <p className="text-[12px] font-semibold text-foreground mb-0.5">Cancellation policy</p>
          <p className="text-[13px] text-muted-foreground leading-relaxed">{data.cancellationPolicy}</p>
        </div>
      )}
    </div>
  );

  const renderSupplyContent = () => {
    const isHotel = data._kind === "supply-hotel";
    return (
      <div className="flex flex-col gap-4 pt-2">
        {saveItem?.contentName && (
          <SaveToggle item={saveItem} showLabel testId={`btn-save-supply-sheet-${data.id}`} className="self-start" />
        )}
        {data.description && (
          <div>
            <p className="text-[13px] font-semibold text-foreground mb-1">About</p>
            <p className="text-[13px] text-muted-foreground leading-relaxed">{data.description}</p>
          </div>
        )}

        {data.address && (
          <div>
            <p className="text-[13px] font-semibold text-foreground mb-1">Address</p>
            <a
              href={`https://maps.google.com/?q=${encodeURIComponent(data.address)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-start gap-1.5 text-[13px] text-blue-600 hover:underline"
              data-testid="link-supply-address"
            >
              <MapPin className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
              {data.address}
            </a>
          </div>
        )}

        {isHotel && Array.isArray(data.amenities) && data.amenities.length > 0 && (
          <div>
            <p className="text-[13px] font-semibold text-foreground mb-1.5">Amenities</p>
            <div className="flex flex-wrap gap-1.5">
              {(data.amenities as string[]).map((a) => (
                <span key={a} className="text-[11px] bg-blue-50 text-blue-700 rounded-full px-2.5 py-0.5 flex items-center gap-1">
                  {a.toLowerCase().includes("wifi") ? <Wifi className="w-2.5 h-2.5" /> : <Waves className="w-2.5 h-2.5" />}
                  {a}
                </span>
              ))}
            </div>
          </div>
        )}

        {(data.rating || data.reviewCount) && (
          <div className="bg-amber-50 rounded-lg px-3 py-2.5">
            <p className="text-[12px] font-semibold text-amber-700 mb-0.5">Guest reviews</p>
            <div className="flex items-center gap-1.5">
              {data.rating && (
                <div className="flex items-center gap-1">
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                  <span className="text-[14px] font-bold text-foreground">{data.rating}</span>
                </div>
              )}
              {data.reviewCount && (
                <span className="text-[12px] text-muted-foreground">· {Number(data.reviewCount).toLocaleString()} reviews</span>
              )}
            </div>
          </div>
        )}

        {!isHotel && data.durationMinutes && (
          <div className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
            <Clock className="w-3.5 h-3.5 flex-shrink-0" />
            <span>Duration: {data.durationMinutes >= 60
              ? `${Math.floor(data.durationMinutes / 60)}h ${data.durationMinutes % 60 > 0 ? `${data.durationMinutes % 60}m` : ""}`
              : `${data.durationMinutes}m`}
            </span>
          </div>
        )}

        {/* Secondary outbound link (F6): bookings stay on-site — the external partner
            link is available here, not on the card face. Keeps the affiliate track. */}
        {(data.bookingLink || data.externalUrl || data.url) && (
          <a
            href={data.bookingLink || data.externalUrl || data.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              const impId = typeof data._getImpressionId === "function" ? data._getImpressionId() : undefined;
              fetch("/api/affiliates/track", {
                method: "POST",
                keepalive: true,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ partner: "discover-supply", destination: data._city ?? "", contentType: data._kind, contentId: String(data.id ?? ""), impressionId: impId }),
              }).catch(() => {});
            }}
            className="inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground underline underline-offset-2 transition-colors"
            data-testid={`link-partner-site-${data.id}`}
          >
            Partner site <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>
    );
  };

  const titleMap: Record<MoreInfoCardType, string> = {
    gem: data.placeName ?? "Gem details",
    event: data.title ?? data.name ?? "Event details",
    "vendor-service": data.serviceName ?? "Service details",
    supply: data.name ?? data.title ?? "Details",
  };

  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent
        side={isDesktopPanel ? "right" : "bottom"}
        className={
          isDesktopPanel
            ? "h-full w-full sm:max-w-[480px] overflow-y-auto px-5 pb-8"
            : "h-[85vh] overflow-y-auto rounded-t-2xl px-5 pb-8"
        }
        // TB2.8 (round 2, Leon Nov 10, 2026): the drawer's body IS its description (the gem / event / listing content
        // below the title); Radix warns when a dialog names neither a Description nor `aria-describedby`. An explicit
        // `undefined` is Radix's own way to say "no separate description" — no sentence is invented for it.
        aria-describedby={undefined}
        data-testid={`city-feed-card-sheet-${cardType}`}
      >
        <SheetHeader className="mb-2">
          <SheetTitle className="text-left text-[17px] leading-snug pr-8">{titleMap[cardType]}</SheetTitle>
        </SheetHeader>
        {ask ? (
          <div className="flex gap-1.5 pb-1 flex-wrap items-center">
            <CardActions
              surface="sheet"
              item={cardContentItem({
                type: cardType === "gem" ? "gem" : cardType === "event" ? "event" : "activity",
                id: String(data?.id ?? ""),
                title: ask.subject,
                city: ask.city,
                // F4: a gem's or a place's sheet offers the add, like the event sheet (whose own body draws it).
                placeable: sheetAdd?.placeable === true,
                bookable: false,
                hasExpert: askAvailable,
              })}
              add={
                sheetAdd ? (
                  <PlanActions
                    site="bento"
                    city={sheetAdd.city ?? ask.city}
                    save={{
                      placeable: sheetAdd.placeable,
                      savedKey: sheetAdd.savedKey,
                      dayNumber: sheetAdd.dayNumber ?? null,
                      disabled: sheetAdd.disabled,
                      testId: `btn-add-${cardType}-sheet-${data?.id ?? ""}`,
                      className: "inline-flex h-7 items-center rounded-md border border-border px-3 text-xs font-semibold",
                      onClick: sheetAdd.onAdd,
                    }}
                  />
                ) : null
              }
              ask={{
                testId: `btn-ask-sheet-${cardType}-${data?.id ?? ""}`,
                subject: ask.subject,
                direct: ask.direct ?? null,
                className: cn(buttonVariants({ size: "sm", variant: "outline" }), "h-7 text-xs px-2.5"),
              }}
            />
          </div>
        ) : null}
        {cardType === "gem" && renderGemContent()}
        {cardType === "event" && renderEventContent()}
        {cardType === "vendor-service" && renderVendorServiceContent()}
        {cardType === "supply" && renderSupplyContent()}
      </SheetContent>
    </Sheet>
  );
}

// Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬ Gem card Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬

interface CityFeedCardGemProps {
  gem: any;
  city: string;
  scheduledDate?: string | null;
  bookability?: Bookability;
  onAdd?: (item: any) => void;
  compact?: boolean;
  layout?: "column" | "row";
  className?: string;
  cardPosition?: number;
  /** Marquee gem inside a neighborhood container — renders a "Top pick" chip on the image. */
  topPick?: boolean;
  /** Phase 2e Part A (2026-08-26-bento-compact-density): "compact" renders the
   *  tighter ~200px bento tile; "full" (default) is byte-identical to today. */
  density?: "full" | "compact";
  compactActionState?: BentoCompactActionState;
  /** A 2-wide bento tile: full-width 16:9 photo, not the row's thin strip. */
  isMarquee?: boolean;
}

export function CityFeedCardGem({
  gem,
  city,
  scheduledDate,
  bookability,
  onAdd: onAddProp,
  compact = false,
  layout = "column",
  className,
  cardPosition,
  topPick = false,
  density = "full",
  compactActionState: _compactActionState,
  isMarquee = false,
}: CityFeedCardGemProps) {
  // GATE-1: waitlist + signed out ⇒ the add press is "Save to plan" (a toast, no dialog, no sign-in wall).
  const browseSave = useBrowseSaveToPlan();
  const onAdd = browseSave.wrapAdd(onAddProp);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const closeDetails = () => {
    setSheetOpen(false);
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (url.searchParams.has("gem")) {
      url.searchParams.delete("gem");
      window.history.replaceState({}, "", url.toString());
    }
  };
  const [sheetOpen, setSheetOpen] = useState(false);
  // SH-1 item 11: Ask draws only when the server says this city has an expert to ask.
  const expertAvailable = useExpertAvailability({ city });
  // An official source with no stored image is text-only. A stock search would invent a photo.
  const textOnly = !gem.imageUrl && typeof gem.sourceUrl === "string" && gem.sourceUrl.length > 0;
  // D1: the gem's own image, or the card's existing no-photo state. No stock fallback.
  const photoUrl = textOnly ? null : gem.imageUrl ?? null;
  const stockCredit = null;
  const loading = false;
  useEffect(() => {
    setImgFailed(false);
    setImgLoaded(false);
  }, [photoUrl]);
  // A missing URL or a failed load paints the place name. The heart stores a photo only when one is showing.
  const showGemPhoto = !loading && Boolean(photoUrl) && !imgFailed;
  // V31: the Details view's gallery - the record's own image first, then the server's ordered rows (cover, max 8).
  const gemSaveItem = buildSaveItem({ contentType: "gem", contentId: gem.id, name: gem.placeName, image: showGemPhoto ? photoUrl : null, city });

  const resolvedBookability: Bookability = bookability ?? resolveBookability(gem);
  // DISABLED: GET /api/gems/:id/matched-service has no server implementation — every gem
  // card was firing a dead fetch (200-HTML via the Vite catch-all) per render. Re-enable
  // when the matched-service endpoint ships; the strip + suggestion-first Book href below
  // are already wired for it.
  const { data: suggestion } = useQuery<MatchSuggestion | null>({
    queryKey: [`/api/gems/${gem.id}/matched-service`],
    staleTime: 5 * 60 * 1000,
    enabled: false,
  });

  // Book/Reserve destination — §16 sanitized at the read layer.
  //
  // This used to fall through to the gem record's OWN partner-URL fields
  // (affiliateUrl / affiliateLink / bookingUrl / externalUrl), which are free-shape values
  // carried on gem-ish feed records: an off-site partner booking CTA rendered straight from
  // stored data, exactly what §16 forbids. Only IN-PLATFORM destinations are accepted now
  // (a matched platform service, the gem's provider service, or a relative platform path);
  // any absolute off-site URL is dropped. Historical stored rows are NOT rewritten (no data
  // migration) — the client simply stops reading the partner-URL fields. Without an
  // in-platform destination the Book button doesn't render at all (honest no-link state);
  // the card keeps its informational body, "Ask" and "More info" actions. Never "#", never
  // a fabricated link.
  const platformPath: string | null =
    typeof gem.platformBookingUrl === "string" && gem.platformBookingUrl.startsWith("/")
      ? gem.platformBookingUrl
      : null;
  const bookHref: string | null =
    suggestion?.href ??
    (gem.providerServiceId ? `/services/${gem.providerServiceId}` : null) ??
    platformPath;
  const typeMeta = gemTypeMeta(gem.placeType);

  const gemAddPayload = () => ({
    title: gem.placeName,
    description: gem.description,
    city,
    type: "gem",
    scheduledDate,
    sourceImpressionId: getImpressionId(),
    sourceContentId: gem.id,
  });
  // QA round 3 PR 5: a day-filtered feed on a confirmed plan names the day the add lands on ("Add to Day {n}").
  const gemAddDay = useFeedAddDay(scheduledDate);
  const gemSave = { ...feedSaveIntent({ type: "gem", sourceContentId: gem.id }, city), dayNumber: gemAddDay };

  const { srcSet, sizes } = buildSrcSet(photoUrl);

  const isRow = layout === "row";

  const { ref: impressionRef, getImpressionId } = useImpressionTracker("gem", gem.id, city, cardPosition);

  // Body copy: prefer whyLocalsLoveIt, fall back to description
  const bodyText = gem.whyLocalsLoveIt || "";

  // bestFor chips — show first 2 on card face
  const bestForFace: string[] = Array.isArray(gem.bestFor) ? (gem.bestFor as string[]).slice(0, 2) : [];

  // Photo / placeholder area — family grammar: the no-photo fallback is the
  // kind-tinted GRADIENT carrying the kind tag, never a grey box.
  const photoArea = (
    <div
      className={cn(
        "relative overflow-hidden flex-shrink-0 flex items-center justify-center",
        typeMeta.phGrad,
        typeMeta.phText,
        isRow
          ? "w-36 self-stretch"
          : isMarquee
            ? "aspect-[16/9] w-full"
            : "aspect-[4/3] w-full",
      )}
    >
      <GemPhotoMedia
        photoUrl={photoUrl}
        loading={loading}
        failed={imgFailed}
        placeName={gem.placeName}
        id={gem.id}
        srcSet={srcSet}
        sizes={sizes}
        loaded={imgLoaded}
        onLoad={() => setImgLoaded(true)}
        onError={() => setImgFailed(true)}
      />
      {/* No-photo fallback is the place name on the kind gradient — no empty box, no emoji glyph. */}
      {/* SH-1 item 1: the tile carries its card type (Eat, Do, Stay, Photo spot), never a "Hidden gem" claim. */}
      <span
        className={cn("absolute top-2 left-2 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide", typeMeta.tagBg, typeMeta.tagText)}
        style={{ fontFamily: EARN_MONO }}
        data-testid={`gem-type-tag-${gem.id}`}
      >
        {typeMeta.label}
      </span>
      {/* Row P-6: the "Top pick" badge is removed (no ranking claims). */}
      {/* Tier-1 reference-photo chip (2026-09-01-photo-tiers): a stock/places image on this
          TEASER surface is labeled until an attributed real photo replaces it. Non-stock
          (attributed) photos and the no-photo gradient carry no chip. */}
      {showGemPhoto && photoUrl && isReferencePhoto({ url: photoUrl }) && (
        <ReferencePhotoChip testId={`gem-reference-photo-${gem.id}`} />
      )}
      {/* #330: save this place to Saved places. Bottom-left — the reference chip holds bottom-right. */}
      {gemSaveItem && <SaveToggle item={gemSaveItem} className="absolute bottom-2 left-2 z-10" testId={`btn-save-gem-${gem.id}`} />}
    </div>
  );

  // Card body
  const cardBody = (
    <div className={cn("p-3 flex flex-col gap-1.5 flex-1 min-w-0")}>
      {/* Type tag + booking badge + priceRange */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <BookingBadge level={resolvedBookability} />
        {gem.priceRange && (
          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded tracking-wide bg-gray-100 text-gray-600" data-testid={`gem-price-range-${gem.id}`}>
            {gem.priceRange}
          </span>
        )}
      </div>

      {/* Name */}
      <h3 className="font-semibold text-[15px] leading-tight line-clamp-2 tracking-tight">
        {gem.placeName}
      </h3>

      {/* Body copy: whyLocalsLoveIt or description — column layout */}
      {!compact && !isRow && bodyText && (
        <p className="text-[12px] text-muted-foreground line-clamp-2">{bodyText}</p>
      )}
      {!compact && <GemImageCredit gem={gem} photoUrl={showGemPhoto ? photoUrl : null} stockCredit={stockCredit} />}
      {/* R976: no raw hours/source on a bento tile; Details carries facts. */}

      {/* Row layout body copy */}
      {isRow && bodyText && (
        <p className="text-[12px] text-muted-foreground line-clamp-2">{bodyText}</p>
      )}

      {/* bestFor chips */}
      {!compact && bestForFace.length > 0 && (
        <div className="flex gap-1 flex-wrap" data-testid={`gem-best-for-chips-${gem.id}`}>
          {bestForFace.map((tag) => (
            <span key={tag} className="text-[10px] bg-amber-50 text-amber-800 rounded-full px-2 py-0.5">
              {tag}
            </span>
          ))}
        </div>
      )}

      {/* Neighborhood tag — display name only, never the slug (§13 / Phase 2d) */}
      {gemAreaName(gem) && !isRow && (
        <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <MapPin className="w-3 h-3" />
          <span>{gemAreaName(gem)}</span>
        </div>
      )}

      {/* Matched-service suggestion strip */}
      {!compact && suggestion && <MatchedServiceStrip suggestion={suggestion} id={gem.id} city={city} />}

      {/* Facts row (family grammar) — real record fields only, §13 */}
      {!compact && (
        <FactsRow
          facts={[
            { value: gemAreaName(gem) ?? "", label: "area" },
            { value: bestForFace[0] ?? "", label: "good for" },
          ]}
          testid={`gem-facts-${gem.id}`}
        />
      )}

      {/* Three-state action row (family grammar): Book now teal / Add to trip
          navy / Ask an expert outline. No "More info" text link — the CARD is
          the link (it opens the details sheet). */}
      {!compact && (
        <div className="flex gap-1.5 pt-0.5 flex-wrap items-center">
          {/* F1 (Leon, Nov 19): the row is the action engine's answer - Book, Add, "Ask an expert", Details, in its
              order. Book (open mode only) and the add are still PlanActions outputs; the gem's book goes to a
              platform listing whose booking mode the tile does not carry, so it says "Check availability". */}
          <CardActions
            item={cardContentItem({
              type: "gem",
              id: gem.id,
              title: gem.placeName,
              city,
              placeable: gemSave.placeable,
              bookable: resolvedBookability !== "info_only" && !!bookHref,
              hasExpert: expertAvailable,
              detailSheet: true,
            })}
            book={
              <PlanActions
                site="bento"
                city={city}
                order={["book"]}
                book={resolvedBookability !== "info_only" && bookHref ? {
                  variant: "availability",
                  href: bookHref,
                  testId: `btn-book-gem-${gem.id}`,
                  className: cn(buttonVariants({ size: "sm" }), "h-7 text-xs px-3"),
                  style: BOOK_BTN_STYLE,
                  onClick: () => {
                    const impId = getImpressionId();
                    fetch("/api/affiliates/track", {
                      method: "POST",
                      keepalive: true,
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ partner: "discover", destination: city, contentType: "gem", contentId: String(gem.id), impressionId: impId }),
                    }).catch(() => {});
                  },
                } : null}
              />
            }
            add={
              <PlanActions
                site="bento"
                city={city}
                order={["save"]}
                save={{
                  ...gemSave,
                  testId: `btn-add-gem-${gem.id}`,
                  className: cn(buttonVariants({ size: "sm" }), "h-7 text-xs px-3"),
                  style: ADD_BTN_STYLE,
                  icon: <Plus className="w-3 h-3 mr-1" />,
                  onClick: () => onAdd?.(gemAddPayload()),
                }}
              />
            }
            ask={{
              testId: `btn-ask-gem-${gem.id}`,
              subject: gem.placeName,
              className: cn(buttonVariants({ size: "sm", variant: "outline" }), "h-7 text-xs px-2.5"),
              // A gem with a curator names ONE expert: the press goes straight to them (no chooser).
              // LD 40 lane 2: still id-addressed - `gem.curatedBy` carries no handle.
              direct: gemCurator(gem)?.id
                ? { expertId: gemCurator(gem)!.id, fallbackName: gemCuratorFullName(gem), fallbackAvatar: gemCurator(gem)?.profileImageUrl ?? null }
                : null,
            }}
            details={{ testId: `btn-details-gem-${gem.id}`, className: cn(buttonVariants({ size: "sm", variant: "outline" }), "h-7 text-xs px-2.5"), onClick: () => setSheetOpen(true) }}
          />
        </div>
      )}
    </div>
  );

  // Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬ Compact density (2026-08-26-bento-compact-density) Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬
  // One mono meta line stands in for the facts row / body / chips; the card stays
  // the link (opens the same details sheet). §13: score/best-for/area each omitted
  // when absent.
  if (density === "compact") {
    // Byline fragment (rulings 1+2): only a server-resolved curator renders;
    // no attribution ⇒ the fragment is omitted (§13), never placeholdered.
    const curatorName = gemCuratorShortName(gem);
    const metaText = joinMeta(
      bestForFace[0] ? `good for ${bestForFace[0]}` : null,
      gemAreaName(gem),
      curatorName ? `curated by ${curatorName}` : null,
    );
    return (
      <>
        <div
          ref={impressionRef}
          className={cn(
            "rounded-xl overflow-hidden border bg-card shadow-sm hover:shadow-md transition-shadow h-full cursor-pointer flex flex-col",
            className,
          )}
          data-testid={`feed-card-gem-${gem.id}`}
          aria-label={`${gem.placeName} details`}
          {...cardLinkProps(() => setSheetOpen(true))}
        >
          {/* §4a: the card body is the detail path; this passive cue makes it discoverable. */}
          <div
            className={cn(
              "relative overflow-hidden flex-shrink-0 flex items-center justify-center h-[84px] w-full",
              typeMeta.phGrad,
              typeMeta.phText,
            )}
          >
            <GemPhotoMedia
              photoUrl={photoUrl}
              loading={loading}
              failed={imgFailed}
              placeName={gem.placeName}
              id={gem.id}
              srcSet={srcSet}
              sizes={sizes}
              loaded={imgLoaded}
              onLoad={() => setImgLoaded(true)}
              onError={() => setImgFailed(true)}
            />
            <span
              className={cn("absolute top-2 left-2 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide", typeMeta.tagBg, typeMeta.tagText)}
              style={{ fontFamily: EARN_MONO }}
              data-testid={`gem-type-tag-${gem.id}`}
            >
              {typeMeta.label}
            </span>
            <CompactInfoCue testid={`info-cue-gem-${gem.id}`} />
            {/* Row P-6: the "Top pick" badge is removed (no ranking claims). */}
            {/* Tier-1 reference-photo chip (2026-09-01-photo-tiers) — see full-density note above. */}
            {showGemPhoto && photoUrl && isReferencePhoto({ url: photoUrl }) && (
              <ReferencePhotoChip testId={`gem-reference-photo-${gem.id}`} />
            )}
          </div>
          <div className="p-3 flex flex-col gap-1.5 flex-1 min-w-0">
            <h3 className="font-semibold text-[15px] leading-tight truncate tracking-tight">
              {gem.placeName}
            </h3>
            <GemImageCredit gem={gem} photoUrl={showGemPhoto ? photoUrl : null} stockCredit={stockCredit} />
            {/* R976: no hours/source text on a compact bento tile. */}
            <CompactMetaLine text={metaText} testid={`gem-facts-${gem.id}`} />
            {/* C1 (cosmetic-public-surfaces dispatch): the compact action row had no `flex-wrap`
                (unlike the non-compact row above, which already carries it), so at a 4-col grid
                width the buttons overflowed the card and "Ask an expert" clipped at the right
                edge. Fixed identically on all four compact-row copies in this file. */}
            <div className="flex gap-1.5 pt-0.5 flex-wrap items-center mt-auto">
              <PlanActions
                site="bento"
                city={city}
                layout="primary"
                primaryAttr=""
                save={{
                  ...gemSave,
                  testId: `btn-add-gem-${gem.id}`,
                  className: cn(buttonVariants({ size: "sm" }), "h-7 text-xs px-3"),
                  style: ADD_BTN_STYLE,
                  icon: <Plus className="w-3 h-3 mr-1" />,
                  onClick: () => onAdd?.(gemAddPayload()),
                }}
              />
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            data-testid={`btn-more-info-gem-${gem.id}`}
            className={cn(buttonVariants({ size: "sm", variant: "outline" }), "h-7 text-xs px-2.5")}
          >
            {PLAN_ACTIONS_COPY.details}
          </button>
            </div>
          </div>
        </div>
      <GemDetails
        open={sheetOpen}
        gem={gem}
        city={city}
        scheduledDate={scheduledDate}
        onAdd={onAdd}
        onClose={() => {
          setSheetOpen(false);
          clearGemParam();
        }}
        curatorName={gemCuratorFullName(gem)}
      />
      </>
    );
  }

  return (
    <>
      <div
        ref={impressionRef}
        className={cn(
          "rounded-xl overflow-hidden border bg-card shadow-sm hover:shadow-md transition-shadow h-full cursor-pointer",
          isRow ? "flex flex-row" : "flex flex-col",
          className,
        )}
        data-testid={`feed-card-gem-${gem.id}`}
        aria-label={`${gem.placeName} details`}
        {...cardLinkProps(() => setSheetOpen(true))}
      >
        {showGemPhoto && !imgFailed ? (
          photoArea
        ) : (
          <div className="relative aspect-[4/3] w-full bg-neutral-100" data-testid={`gem-neutral-photo-${gem.id}`}>
            <span
              className={cn("absolute top-2 left-2 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide", typeMeta.tagBg, typeMeta.tagText)}
              style={{ fontFamily: EARN_MONO }}
            >
              {typeMeta.label}
            </span>
          </div>
        )}
        {cardBody}
      </div>
      <GemDetails
        open={sheetOpen}
        gem={gem}
        city={city}
        scheduledDate={scheduledDate}
        onAdd={onAdd}
        onClose={() => {
          setSheetOpen(false);
          clearGemParam();
        }}
        curatorName={gemCuratorFullName(gem)}
      />
    </>
  );
}

// Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬ Event card Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬

interface CityFeedCardEventProps {
  event: any;
  city: string;
  scheduledDate?: string | null;
  onAdd?: (item: any) => void;
  className?: string;
  cardPosition?: number;
  /** Phase 2e Part A (2026-08-26-bento-compact-density): "compact" bento tile;
   *  "full" (default) renders byte-identical to today. */
  density?: "full" | "compact";
  compactActionState?: BentoCompactActionState;
}

export function CityFeedCardEvent({ event, city, scheduledDate, onAdd: onAddProp, className, cardPosition, density = "full", compactActionState: _compactActionState }: CityFeedCardEventProps) {
  // GATE-1: waitlist + signed out ⇒ the add press is "Save to plan" (a toast, no dialog, no sign-in wall).
  const browseSave = useBrowseSaveToPlan();
  const onAdd = browseSave.wrapAdd(onAddProp);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  // SH-1 item 11: Ask draws only when the server says this city has an expert to ask.
  const expertAvailable = useExpertAvailability({ city });
  const dbImageUrl = event.image || event.imageUrl || null;
  const eventName = event.title || event.name || "";
  // D1: the event's own stored image only.
  const photoUrl = dbImageUrl ?? null;
  const loading = false;

  // SH-1 item 7: a Fever event carries no amount and no partner URL — only an opaque token that the tracked redirect
  // resolves. The token stands for the partner link here (deeplink bookability); the URL never reaches the client.
  const partnerPriced = isPartnerPriced(event);
  const partnerPlace = feverCardPlace(event);
  const partnerName = partnerDisplayName(event.partnerName);
  const priceToken: string | null = typeof event.bookingToken === "string" && event.bookingToken ? event.bookingToken : null;
  const [priceOpenFailed, setPriceOpenFailed] = useState(false);
  const bookability: Bookability = resolveBookability({ ...event, externalUrl: priceToken ?? undefined });
  const { ref: impressionRefEvt, getImpressionId: getImpIdEvt } = useImpressionTracker(
    "event",
    String(event.id ?? event.eventId ?? eventName),
    city,
    cardPosition,
  );
  const eventSuggestion: MatchSuggestion = {
    icon: "Ãƒ°Ã…¸Ã…½«",
    matchText: "tickets available",
    actionLabel: "Tickets",
    actionVariant: "affiliate",
    href: "/experiences",
  };
  const purchasesAllowed = useBookingActionsShown();
  // R4-1 (round 4): a card built from a `city_events` row names that row (`city_event` / its source id); the resolver
  // re-reads it for the date, time and pin, so it sends no hints. A partner event names its Fever id, as before.
  const isCityEvent = event.planKind === "city_event" && typeof event.sourceId === "string" && event.sourceId;
  const eventRef = isCityEvent
    ? { type: "city_event", sourceContentId: String(event.sourceId) }
    : { type: "event", sourceContentId: String(event.id ?? event.eventId ?? "") };
  const eventAddPayload = () => ({
    title: eventName,
    city,
    ...eventRef,
    scheduledDate,
    sourceImpressionId: getImpIdEvt(),
    // CAP-2 Phase 2 (A-29): a partner event's own start and end ride as placement hints.
    ...(isCityEvent ? {} : eventPlacementHints(event)),
  });
  const eventAddDay = useFeedAddDay(scheduledDate);
  const eventSave = { ...feedSaveIntent(eventRef, city), dayNumber: eventAddDay };
  const sheetAction = {
    ...eventSave,
    city,
    onAdd: onAdd ? () => onAdd(eventAddPayload()) : undefined,
  };
  const { srcSet, sizes } = buildSrcSet(photoUrl);

  // Price chip
  const priceChip = partnerPriced
    ? null
    : event.isFree
    ? <span className="text-[9px] font-bold px-1.5 py-0.5 rounded tracking-wide bg-green-50 text-green-700" data-testid={`event-free-badge-${event.id}`}>Free</span>
    : (event.priceRange || event.minPrice)
      ? <span className="text-[9px] font-bold px-1.5 py-0.5 rounded tracking-wide bg-gray-100 text-gray-600" data-testid={`event-price-${event.id}`}>{event.priceRange ?? `From $${event.minPrice}`}</span>
      : null;

  // Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬ Compact density (2026-08-26-bento-compact-density) Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬
  // §13: date short (e.g. "Mar 12"); second fragment is venue when present, else
  // price; each omitted when absent. Keeps the Tickets/Add/Ask action row.
  if (density === "compact") {
    const dateStr = event.date
      ? formatCalendarDate(event.date, { month: "short", day: "numeric" })
      : null;
    const venueStr = partnerPlace ? null : (event.venueName ? String(event.venueName) : null);
    const priceStr = partnerPriced
      ? null
      : event.isFree
      ? "Free"
      : event.priceRange ?? (event.minPrice ? `From $${event.minPrice}` : null);
    const metaText = joinMeta(dateStr, venueStr ?? priceStr);
    return (
      <>
        <div
          ref={impressionRefEvt}
          className={cn(
            "rounded-xl overflow-hidden border bg-card shadow-sm hover:shadow-md transition-shadow flex flex-col h-full cursor-pointer",
            className,
          )}
          data-testid={`feed-card-event-${event.id ?? event.eventId}`}
          aria-label={`${eventName} details`}
          {...cardLinkProps(() => setSheetOpen(true))}
        >
          <div className="h-[84px] relative overflow-hidden bg-gradient-to-br from-pink-50 via-pink-100 to-pink-200/70 flex items-center justify-center text-pink-600 flex-shrink-0">
            {photoUrl && (
              <img
                src={photoUrl}
                srcSet={srcSet}
                sizes={sizes}
                alt={eventName}
                loading="lazy"
                onLoad={() => setImgLoaded(true)}
                className={cn("absolute inset-0 w-full h-full object-cover transition-opacity duration-300", imgLoaded ? "opacity-100" : "opacity-0")}
              />
            )}
            <span
              className="absolute top-2 left-2 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide bg-pink-50 text-pink-700"
              style={{ fontFamily: EARN_MONO }}
            >
              Event
            </span>
            <CompactInfoCue testid={`info-cue-event-${event.id ?? event.eventId}`} />
          </div>
          <div className="p-3 flex flex-col gap-1.5 flex-1 min-w-0">
            <h3 className="font-semibold text-[15px] leading-tight tracking-tight break-words line-clamp-2">{eventName}</h3>
            {partnerName && (
              <p className="text-[12px] text-foreground break-words" data-testid={`event-partner-name-${event.id}`}>{partnerName}</p>
            )}
            {partnerPlace?.label && (
              <p className="text-[12px] text-muted-foreground break-words" data-testid={`event-area-${event.id}`}>{partnerPlace.label}</p>
            )}
            <CompactMetaLine text={metaText} testid={`event-facts-${event.id}`} />
            {partnerPlace?.credit && (
              <p className="text-[10px] text-muted-foreground break-words" data-testid={`event-osm-credit-${event.id}`}>{partnerPlace.credit}</p>
            )}
            <div className="flex gap-1.5 pt-0.5 flex-wrap items-center mt-auto">
              <PlanActions
                site="bento"
                city={city}
                layout="primary"
                primaryAttr=""
                save={{
                  ...eventSave,
                  testId: `btn-add-event-${event.id}`,
                  className: cn(buttonVariants({ size: "sm" }), "h-7 text-xs px-3"),
                  style: ADD_BTN_STYLE,
                  icon: <Plus className="w-3 h-3 mr-1" />,
                  onClick: () => onAdd?.(eventAddPayload()),
                }}
              />
            </div>
            {partnerCommissionShown(!!priceToken, purchasesAllowed) && (
              <p className="text-[11px] text-muted-foreground break-words" data-testid={`event-partner-commission-${event.id}`}>{PARTNER_COMMISSION_NOTE}</p>
            )}
          </div>
        </div>
        <MoreInfoSheet open={sheetOpen} onClose={() => setSheetOpen(false)} cardType="event" data={event} action={sheetAction} ask={{ city, subject: eventName }} />
      </>
    );
  }

  return (
    <>
      <div
        ref={impressionRefEvt}
        className={cn(
          "rounded-xl overflow-hidden border bg-card shadow-sm hover:shadow-md transition-shadow flex flex-col h-full cursor-pointer",
          className,
        )}
        data-testid={`feed-card-event-${event.id ?? event.eventId}`}
        aria-label={`${eventName} details`}
        {...cardLinkProps(() => setSheetOpen(true))}
      >
        {/* Family grammar: gradient + tag fallback, no grey box. */}
        <div className="h-[104px] relative overflow-hidden bg-gradient-to-br from-pink-50 via-pink-100 to-pink-200/70 flex items-center justify-center text-pink-600 flex-shrink-0">
          {photoUrl && (
            <img
              src={photoUrl}
              srcSet={srcSet}
              sizes={sizes}
              alt={eventName}
              loading="lazy"
              onLoad={() => setImgLoaded(true)}
              className={cn("absolute inset-0 w-full h-full object-cover transition-opacity duration-300", imgLoaded ? "opacity-100" : "opacity-0")}
            />
          )}
          {/* No-photo fallback is the gradient alone — no glyph (Phase 2d). */}
        </div>

        <div className="p-3 flex flex-col gap-1.5 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded tracking-wide uppercase bg-pink-50 text-pink-700">
              Event{event.date ? ` · ${formatCalendarDate(event.date, { month: "short" })}` : ""}
            </span>
            <BookingBadge level={bookability} />
            {priceChip}
          </div>

          <h3 className="font-semibold text-[15px] leading-tight line-clamp-2 tracking-tight break-words">{eventName}</h3>
          {partnerName && (
            <p className="text-[12px] text-foreground break-words" data-testid={`event-partner-name-${event.id}`}>{partnerName}</p>
          )}

          {/* 2-line description */}
          {/* PARTNER-1: reviewed text only — the server no longer sends a supplier's short description. */}
          {event.description && (
            <p className="text-[12px] text-muted-foreground line-clamp-2" data-testid={`event-description-${event.id}`}>
              {event.description}
            </p>
          )}

          <MatchedServiceStrip suggestion={eventSuggestion} id={`event-${event.id ?? event.eventId}`} />

          {/* Facts row (family grammar) — date / venue / price, §13 omitted when absent */}
          <FactsRow
            facts={[
              {
                value: event.date
                  ? formatCalendarDate(event.date, { month: "short", day: "numeric" })
                  : "",
                label: "date",
              },
              {
                value: partnerPlace ? (partnerPlace.label ?? "") : (event.venueName ? String(event.venueName) : ""),
                label: partnerPlace ? "area" : "venue",
                testid: partnerPlace ? `event-area-${event.id}` : `event-venue-${event.id}`,
              },
              {
                value: partnerPriced ? "" : event.isFree ? "Free" : (event.priceRange ?? (event.minPrice ? `From $${event.minPrice}` : "")),
                label: "price",
              },
            ]}
            testid={`event-facts-${event.id}`}
          />
          {partnerPlace?.credit && (
            <p className="text-[10px] text-muted-foreground" data-testid={`event-osm-credit-${event.id}`}>{partnerPlace.credit}</p>
          )}

          {/* Source row — an event with an off-site ticketing URL is partner-fulfilled:
              a partner LABEL only, never the raw URL on the face (§16 /
              2026-08-25-card-source-link). Omitted when there is no source. */}
          {priceToken && <SourceRow label={partnerName ?? "Partner ticketing"} testid={`event-source-${event.id}`} />}

          <div className="flex gap-1.5 pt-0.5 flex-wrap items-center">
            {priceToken && (
              <PartnerPriceButton
                token={priceToken}
                testid={`btn-event-partner-price-${event.id}`}
                onOpen={() => trackEventPriceOpen(String(event.id), city, getImpIdEvt())}
                onResult={(ok) => setPriceOpenFailed(!ok)}
              />
            )}
            {expertAvailable ? (
              <EventGetTicketsButton
                event={event as any}
                testIdPrefix="btn-tickets-event"
                className={cn(buttonVariants({ size: "sm", variant: "outline" }), "h-7 text-xs px-2.5")}
              />
            ) : null}
            <CardActions
              item={cardContentItem({ type: "event", id: event.id, title: eventName, city, placeable: eventSave.placeable, bookable: false, hasExpert: expertAvailable, detailSheet: true })}
              add={
                <PlanActions
                  site="bento"
                  city={city}
                  save={{
                    ...eventSave,
                    testId: `btn-add-event-${event.id}`,
                    className: cn(buttonVariants({ size: "sm" }), "h-7 text-xs px-3"),
                    style: ADD_BTN_STYLE,
                    icon: <Plus className="w-3 h-3 mr-1" />,
                    onClick: () => onAdd?.(eventAddPayload()),
                  }}
                />
              }
              details={{ testId: `btn-details-event-${event.id}`, className: cn(buttonVariants({ size: "sm", variant: "outline" }), "h-7 text-xs px-2.5"), onClick: () => setSheetOpen(true) }}
            />
          </div>
          {partnerCommissionShown(!!priceToken, purchasesAllowed) && (
            <p className="text-[11px] text-muted-foreground break-words" data-testid={`event-partner-commission-${event.id}`}>{PARTNER_COMMISSION_NOTE}</p>
          )}
          {priceOpenFailed && <p className="text-[11px] text-destructive">Couldn't open the partner's page. Try again in a moment.</p>}
        </div>
      </div>
      <MoreInfoSheet open={sheetOpen} onClose={() => setSheetOpen(false)} cardType="event" data={event} action={sheetAction} ask={{ city, subject: eventName }} />
    </>
  );
}

/** The impression link the old Tickets button recorded, kept on "See current price". */
function trackEventPriceOpen(eventId: string, city: string, impressionId: string | null | undefined) {
  fetch("/api/affiliates/track", {
    method: "POST",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ partner: "discover-event", destination: city, contentType: "event", contentId: eventId, impressionId }),
  }).catch(() => {});
}

/** SH-1 Q7.1/Q7.2: "See current price" — the partner shows the amount; the tracked redirect records the click. */
function PartnerPriceButton({ token, testid, onOpen, onResult }: { token: string; testid: string; onOpen: () => void; onResult: (ok: boolean) => void }) {
  return (
    <Button
      size="sm"
      className="h-7 text-xs px-3"
      style={{ background: "var(--earn-gold-ink)", color: "#fff", border: "none" }}
      onClick={async (e) => {
        e.stopPropagation();
        onOpen();
        onResult(await openPartnerPrice({ itemId: token, itemType: "booking_token" }));
      }}
      data-testid={testid}
    >
      <ExternalLink className="w-3 h-3 mr-1" />
      {PARTNER_PRICE_LINK_LABEL}
    </Button>
  );
}

// Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬ Vendor Service card Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬

interface CityFeedCardVendorServiceProps {
  service: any;
  city: string;
  className?: string;
  cardPosition?: number;
  scheduledDate?: string | null;
  onAdd?: (item: any) => void;
  /** Phase 2e Part A (2026-08-26-bento-compact-density): "compact" bento tile;
   *  "full" (default) renders byte-identical to today. */
  density?: "full" | "compact";
  compactActionState?: BentoCompactActionState;
}

export function CityFeedCardVendorService({ service, city, className, cardPosition, scheduledDate, onAdd: onAddProp, density = "full", compactActionState }: CityFeedCardVendorServiceProps) {
  // GATE-1: waitlist + signed out ⇒ the add press is "Save to plan" (a toast, no dialog, no sign-in wall).
  const browseSave = useBrowseSaveToPlan();
  const onAdd = browseSave.wrapAdd(onAddProp);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [svcDetailsOpen, setSvcDetailsOpen] = useState(false);
  // SH-1 item 11: Ask draws only when the server says this city has an expert to ask.
  const expertAvailable = useExpertAvailability({ city });
  const imageUrl = service.serviceImage || service.vendorPhoto || null;
  // D1: the listing's own cover (serviceImage || vendorPhoto) only.
  const photoUrl = imageUrl ?? null;
  const loading = false;
  const { ref: impressionRefVendor, getImpressionId: getImpIdVendor } = useImpressionTracker(
    "vendor-service",
    String(service.id),
    city,
    cardPosition,
  );

  const externalUrl: string | null = service.vendorBookingLink || service.vendorWebsite || null;
  const svcAddPayload = () => ({
    title: service.serviceName,
    description: service.shortDescription,
    city,
    type: "service",
    scheduledDate,
    sourceImpressionId: getImpIdVendor(),
    sourceContentId: String(service.id),
  });
  const svcAddDay = useFeedAddDay(scheduledDate);
  const svcSave = { ...feedSaveIntent({ type: "service", sourceContentId: String(service.id) }, city), dayNumber: svcAddDay };

  // A vendor-service is a real provider_services row: it books in-app on
  // /services/:id through the audited /api/checkout rail, so its native booking
  // signal is its own id. resolveBookability (@shared/bookability) is the single
  // source of truth — native for a platform service, deeplink only when it is
  // affiliate-sourced supply carrying an off-site link. This ONE value drives the
  // badge AND the action row, so a "Not bookable" badge can never sit beside a live
  // "Book" button (§13). The earlier `resolveBookability({ externalUrl })` badge
  // ignored the native id and mislabelled every link-less platform service.
  const resolvedBookability: Bookability = resolveBookability({
    ...service,
    providerServiceId: service.id,
    externalUrl,
  });

  const tag: string = (() => {
    const tags: string[] = service.contentAffinityTags ?? [];
    if (tags.length > 0) return tags[0];
    if (service.categoryName) return service.categoryName;
    return service.serviceType ?? "Service";
  })();

  const priceDisplay: string | null = (() => {
    if (!service.price) return null;
    const n = parseFloat(service.price);
    if (isNaN(n)) return null;
    if (n < 1) return "Custom quote";
    return `$${n % 1 === 0 ? n : n.toFixed(0)}`;
  })();

  const { srcSet, sizes } = buildSrcSet(photoUrl);

  // whatIncluded chips — first 2 on card face
  const includedFace: string[] = Array.isArray(service.whatIncluded)
    ? (service.whatIncluded as string[]).slice(0, 2)
    : [];

  // Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬ Compact density (2026-08-26-bento-compact-density; Phase 2f) Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬
  // The price rides the photo band as a pill (mock detail); the ONE mono meta line
  // now carries {duration · source} — the source LINKED per 2026-08-25-card-source-link
  // (handle → /s/:handle, name → plain, affiliate → "via {Partner}"). §13: price,
  // duration and source each omitted when absent. Two buttons only (Book + Add).
  if (density === "compact") {
    const durationLabel = compactDuration(service.durationMinutes);
    const source = compactSource(service);
    return (
      <>
        <div
          ref={impressionRefVendor}
          className={cn(
            "rounded-xl overflow-hidden border bg-card shadow-sm hover:shadow-md transition-shadow flex flex-col h-full cursor-pointer",
            className,
          )}
          data-testid={`feed-card-vendor-svc-${service.id}`}
          aria-label={`${service.serviceName} listing`}
          {...cardLinkProps(() => (window.location.href = `/services/${service.id}`))}
        >
          <div className="h-[84px] relative overflow-hidden bg-gradient-to-br from-teal-50 via-teal-100 to-teal-200/70 flex items-center justify-center text-teal-600 flex-shrink-0">
            {photoUrl && (
              <img
                src={photoUrl}
                srcSet={srcSet}
                sizes={sizes}
                alt={service.serviceName}
                loading="lazy"
                onLoad={() => setImgLoaded(true)}
                className={cn("absolute inset-0 w-full h-full object-cover transition-opacity duration-300", imgLoaded ? "opacity-100" : "opacity-0")}
              />
            )}
            <span
              className="absolute top-2 left-2 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide bg-teal-50 text-teal-700 capitalize"
              style={{ fontFamily: EARN_MONO }}
            >
              {tag}
            </span>
            <CompactInfoCue testid={`info-cue-vendor-svc-${service.id}`} />
            {/* Price pill on the band (Phase 2f, §13: omitted when absent). */}
            {priceDisplay && (
              <span
                className="absolute bottom-2 right-2 rounded-full px-2 py-0.5 text-[11px] font-semibold bg-white/95 text-foreground shadow-sm"
                style={{ fontFamily: EARN_MONO }}
                data-testid={`svc-price-${service.id}`}
              >
                {priceDisplay}
              </span>
            )}
            {service.isFeatured && (
              <span className="absolute top-9 right-2 bg-amber-500/90 text-white text-[10px] font-medium rounded-full px-2 py-0.5">
                Featured
              </span>
            )}
          </div>
          <div className="p-3 flex flex-col gap-1.5 flex-1 min-w-0">
            <h3 className="font-semibold text-[15px] leading-tight truncate tracking-tight">{service.serviceName}</h3>
            <CompactSourceMetaLine duration={durationLabel} source={source} testid={`svc-facts-${service.id}`} />
            <div className="flex gap-1.5 pt-0.5 flex-wrap items-center mt-auto">
              {/* CAP-2 Phase 3: one primary through PlanActions — Book (open mode, platform rail) else Save. */}
              <PlanActions
                site="bento"
                city={city}
                layout="primary"
                primaryAttr=""
                book={compactActionState === "platform" && resolvedBookability !== "info_only" ? {
              variant: "availability",
              testId: `btn-book-svc-${service.id}`,
              className: cn(buttonVariants({ size: "sm" }), "h-7 text-xs px-3"),
              style: BOOK_BTN_STYLE,
              onClick: () => { window.location.href = `/services/${service.id}`; },
                } : null}
                save={onAdd ? {
              ...svcSave,
              testId: `btn-add-svc-${service.id}`,
              className: cn(buttonVariants({ size: "sm" }), "h-7 text-xs px-3"),
              style: ADD_BTN_STYLE,
              icon: <Plus className="w-3 h-3 mr-1" />,
              onClick: () => onAdd?.(svcAddPayload()),
                } : null}
              />
          <button
            type="button"
            onClick={(e) => {
          e.stopPropagation();
          setSvcDetailsOpen(true);
        }}
            data-testid={`btn-more-info-svc-${service.id}`}
            className={cn(buttonVariants({ size: "sm", variant: "outline" }), "h-7 text-xs px-2.5")}
          >
            {PLAN_ACTIONS_COPY.details}
          </button>
            </div>
          </div>
        </div>
      <ServiceDetails
        open={svcDetailsOpen}
        service={service}
        city={city}
        scheduledDate={scheduledDate}
        onAdd={onAdd}
        onClose={() => setSvcDetailsOpen(false)}
      />
      </>
    );
  }

  return (
    <>
      <div
        ref={impressionRefVendor}
        className={cn(
          "rounded-xl overflow-hidden border bg-card shadow-sm hover:shadow-md transition-shadow flex flex-col h-full cursor-pointer",
          className,
        )}
        data-testid={`feed-card-vendor-svc-${service.id}`}
        aria-label={`${service.serviceName} listing`}
        {...cardLinkProps(() => (window.location.href = `/services/${service.id}`))}
      >
        {/* Family grammar: gradient + tag fallback, no grey box. */}
        <div className="h-[104px] relative overflow-hidden bg-gradient-to-br from-teal-50 via-teal-100 to-teal-200/70 flex items-center justify-center text-teal-600 flex-shrink-0">
          {photoUrl && (
            <img
              src={photoUrl}
              srcSet={srcSet}
              sizes={sizes}
              alt={service.serviceName}
              loading="lazy"
              onLoad={() => setImgLoaded(true)}
              className={cn("absolute inset-0 w-full h-full object-cover transition-opacity duration-300", imgLoaded ? "opacity-100" : "opacity-0")}
            />
          )}
          {/* No-photo fallback is the gradient alone — no glyph (Phase 2d). */}
          {service.isFeatured && (
            <span className="absolute top-2 left-2 bg-amber-500/90 text-white text-[10px] font-medium rounded-full px-2 py-0.5">
              Featured
            </span>
          )}
        </div>

        <div className="p-3 flex flex-col gap-1.5 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded tracking-wide uppercase bg-teal-50 text-teal-700 capitalize">
              {tag}
            </span>
            <BookingBadge level={resolvedBookability} />
          </div>

          <h3 className="font-semibold text-[15px] leading-tight line-clamp-2 tracking-tight">{service.serviceName}</h3>

          {service.shortDescription && (
            <p className="text-[12px] text-muted-foreground line-clamp-2">{service.shortDescription}</p>
          )}

          {/* whatIncluded chips */}
          {includedFace.length > 0 && (
            <div className="flex flex-wrap gap-1" data-testid={`svc-included-chips-${service.id}`}>
              {includedFace.map((item) => (
                <span key={item} className="text-[10px] bg-green-50 text-green-700 rounded-full px-2 py-0.5 flex items-center gap-0.5">
                  <CheckCircle2 className="w-2.5 h-2.5" />
                  {item}
                </span>
              ))}
            </div>
          )}

          {/* Facts row (family grammar) — price / rating / delivery, §13 */}
          <FactsRow
            facts={[
              { value: priceDisplay ?? "", label: "price" },
              {
                value: service.averageRating ? `Ãƒ¢Ã‹Å“… ${Number(service.averageRating).toFixed(1)}` : "",
                label: "rating",
              },
              { value: service.deliveryTimeframe ? String(service.deliveryTimeframe) : "", label: "delivery", testid: `svc-delivery-${service.id}` },
            ]}
            testid={`svc-facts-${service.id}`}
          />

          {/* Source row — a vendor service is a Traveloure listing; id-based link
              (2026-08-25-card-source-link fallback: /services/:id). */}
          <SourceRow href={`/services/${service.id}`} label="Traveloure listing" testid={`svc-source-${service.id}`} />

          <div className="flex gap-1.5 pt-0.5 flex-wrap items-center">
            {/* Three-state action row (§13, card-family grammar): the Book CTA renders
                only when the resolved bookability is bookable — native → "Book now"
                (teal), deeplink → "Reserve". The CTA always lands on the in-app service
                detail page (date/time picker → cart → the audited /api/checkout rail);
                it never hops off-site (§16). info_only shows no Book at all. */}
            {/* CAP-2 Phase 3: Book (open mode only) and Save through PlanActions. */}
            <CardActions
              item={cardContentItem({
                type: "listing",
                id: service.id,
                title: service.serviceName,
                city,
                placeable: !!onAdd && svcSave.placeable,
                bookable: resolvedBookability !== "info_only",
                hasExpert: expertAvailable,
                detailHref: `/services/${service.id}`,
              })}
              book={
                <PlanActions
                  site="bento"
                  city={city}
                  order={["book"]}
              book={resolvedBookability !== "info_only" ? {
              variant: "availability",
              testId: `btn-book-svc-${service.id}`,
              className: cn(buttonVariants({ size: "sm" }), "h-7 text-xs px-3"),
              style: BOOK_BTN_STYLE,
              onClick: () => { window.location.href = `/services/${service.id}`; },
              } : null}
                />
              }
              add={
                <PlanActions
                  site="bento"
                  city={city}
                  order={["save"]}
              save={onAdd ? {
              ...svcSave,
              testId: `btn-add-svc-${service.id}`,
              className: cn(buttonVariants({ size: "sm" }), "h-7 text-xs px-3"),
              style: ADD_BTN_STYLE,
              icon: <Plus className="w-3 h-3 mr-1" />,
              onClick: () => onAdd?.(svcAddPayload()),
              } : null}
                />
              }
              ask={{ testId: `btn-ask-svc-${service.id}`, subject: service.serviceName, className: cn(buttonVariants({ size: "sm", variant: "outline" }), "h-7 text-xs px-2.5") }}
              details={{ onClick: () => setSvcDetailsOpen(true), testId: `btn-details-svc-${service.id}`, className: cn(buttonVariants({ size: "sm", variant: "outline" }), "h-7 text-xs px-2.5") }}
            />
            {externalUrl && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2"
                onClick={(e) => {
                  e.stopPropagation();
                  const impId = getImpIdVendor();
                  fetch("/api/affiliates/track", {
                    method: "POST",
                    keepalive: true,
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ partner: "discover-vendor", destination: city, contentType: "vendor-service", contentId: String(service.id), impressionId: impId }),
                  }).catch(() => {});
                  window.open(externalUrl, "_blank", "noopener");
                }}
                data-testid={`btn-website-svc-${service.id}`}
              >
                <Globe className="w-3 h-3" />
              </Button>
            )}
          </div>
        </div>
      </div>
      <ServiceDetails
        open={svcDetailsOpen}
        service={service}
        city={city}
        scheduledDate={scheduledDate}
        onAdd={onAdd}
        onClose={() => setSvcDetailsOpen(false)}
      />
    </>
  );
}

// Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬ Supply card (hotel / activity) Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬

interface CityFeedCardSupplyProps {
  item: any;
  kind: "supply-hotel" | "supply-activity";
  city: string;
  scheduledDate?: string | null;
  onAdd?: (item: any) => void;
  className?: string;
  cardPosition?: number;
  /** Phase 2e Part A (2026-08-26-bento-compact-density): "compact" bento tile;
   *  "full" (default) renders byte-identical to today. */
  density?: "full" | "compact";
  compactActionState?: BentoCompactActionState;
}

export function CityFeedCardSupply({ item, kind, city, scheduledDate, onAdd: onAddProp, className, cardPosition, density = "full", compactActionState: _compactActionState }: CityFeedCardSupplyProps) {
  // GATE-1: waitlist + signed out ⇒ the add press is "Save to plan" (a toast, no dialog, no sign-in wall).
  const browseSave = useBrowseSaveToPlan();
  const onAdd = browseSave.wrapAdd(onAddProp);
  const isActivity = kind === "supply-activity";
  const cleanedName = typeof item.name === "string" && isActivity ? stripPartnerCardPhrase(item.name) : item.name;
  const cleanedTitle = typeof item.title === "string" && isActivity ? stripPartnerCardPhrase(item.title) : item.title;
  const itemName = String(cleanedName || cleanedTitle || "");
  const description = isActivity && typeof item.description === "string"
    ? stripPartnerCardPhrase(item.description)
    : item.description;
  const highlights = isActivity && Array.isArray(item.highlights)
    ? item.highlights
        .map((h: unknown) => (typeof h === "string" ? stripPartnerCardPhrase(h) : h))
        .filter((h: unknown) => h !== "")
    : item.highlights;
  const [imgLoaded, setImgLoaded] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  // SH-1 item 11: Ask draws only when the server says this city has an expert to ask.
  const expertAvailable = useExpertAvailability({ city });
  const dbImageUrl = item.media?.[0]?.url || item.imageUrl || null;
  const isHotel = kind === "supply-hotel";

  // D1: the item's own stored image only.
  const photoUrl = dbImageUrl ?? null;
  const loading = false;

  const { ref: impressionRefSupply, getImpressionId: getImpIdSupply } = useImpressionTracker(
    kind,
    String(item.id ?? itemName),
    city,
    cardPosition,
  );
  // G-02: an activity whose label is only a banned phrase is not a card. Hooks above still run.
  if (isActivity && !itemName) return null;
  // #330: a stay or an activity is saved from its detail sheet. The compact tile's one
  // primary action is Add, so Save stays on that sheet. Keyed on the same id the impression
  // uses; no id and no name ⇒ nothing to save.
  const supplySaveItem = buildSaveItem({
    contentType: isHotel ? "hotel" : "activity",
    contentId: item.id,
    name: itemName,
    image: photoUrl ?? dbImageUrl,
    city,
  });

  const supplyAddPayload = () => ({
    title: itemName,
    city,
    type: isHotel ? "hotel" : "activity",
    scheduledDate,
    sourceImpressionId: getImpIdSupply(),
    sourceContentId: String(item.id ?? ""),
  });
  const supplyAddDay = useFeedAddDay(scheduledDate);
  const supplySave = { ...feedSaveIntent({ type: isHotel ? "hotel" : "activity", sourceContentId: String(item.id ?? "") }, city), dayNumber: supplyAddDay };
  const { srcSet, sizes } = buildSrcSet(photoUrl);

  // Partner amounts render in the source currency. No currency ⇒ "See current price", never a "$" prefix (LC-1).
  const priceText =
    partnerActivityPriceLabel(item.price, item.currency, PARTNER_PRICE_LINK_LABEL) ?? item.priceRange ?? null;

  // Duration for activities
  const durationLabel = !isHotel && item.durationMinutes
    ? item.durationMinutes >= 60
      ? `${Math.floor(item.durationMinutes / 60)}h${item.durationMinutes % 60 > 0 ? ` ${item.durationMinutes % 60}m` : ""}`
      : `${item.durationMinutes}m`
    : null;

  // reviewCount: show alongside star rating
  const reviewCountLabel = item.reviewCount
    ? ` · ${Number(item.reviewCount).toLocaleString()} reviews`
    : "";

  // Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬ Compact density (2026-08-26-bento-compact-density; Phase 2f) Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬Ãƒ¢”Ã¢â€š¬
  // Price rides the band as a pill; the ONE meta line carries {duration · source}
  // — supply is affiliate, so the source is a partner LABEL ("via {Partner}", never
  // a raw URL — §16). Card opens the details sheet (where the tracked partner
  // outbound lives — F6/§16). §13: each fragment omitted when absent. Add + Ask.
  if (density === "compact") {
    const compactDur = compactDuration(item.durationMinutes);
    const source = compactSource(item);
    return (
      <>
        <div
          ref={impressionRefSupply}
          className={cn(
            "rounded-xl overflow-hidden border bg-card shadow-sm hover:shadow-md transition-shadow flex flex-col h-full cursor-pointer",
            className,
          )}
          data-testid={`feed-card-${kind}-${item.id}`}
          aria-label={`${itemName} details`}
          {...cardLinkProps(() => setSheetOpen(true))}
        >
          <div
            className={cn(
              "h-[84px] relative overflow-hidden flex items-center justify-center flex-shrink-0",
              isHotel
                ? "bg-gradient-to-br from-blue-50 via-blue-100 to-blue-200/70 text-blue-600"
                : "bg-gradient-to-br from-amber-50 via-amber-100 to-amber-200/70 text-amber-700",
            )}
          >
            {photoUrl && (
              <img
                src={photoUrl}
                srcSet={srcSet}
                sizes={sizes}
                alt={itemName}
                loading="lazy"
                onLoad={() => setImgLoaded(true)}
                className={cn("absolute inset-0 w-full h-full object-cover transition-opacity duration-300", imgLoaded ? "opacity-100" : "opacity-0")}
              />
            )}
            <span
              className={cn(
                "absolute top-2 left-2 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide",
                isHotel ? "bg-blue-50 text-blue-700" : "bg-amber-50 text-amber-800",
              )}
              style={{ fontFamily: EARN_MONO }}
            >
              {isHotel ? "Hotel" : "Activity"}
            </span>
            <CompactInfoCue testid={`info-cue-${kind}-${item.id}`} />
            {/* Price pill on the band (Phase 2f, §13: omitted when absent). */}
            {priceText && (
              <span
                className="absolute bottom-2 right-2 rounded-full px-2 py-0.5 text-[11px] font-semibold bg-white/95 text-foreground shadow-sm"
                style={{ fontFamily: EARN_MONO }}
                data-testid={`supply-price-${item.id}`}
              >
                {priceText}
              </span>
            )}
          </div>
          <div className="p-3 flex flex-col gap-1.5 flex-1 min-w-0">
            <h3 className="font-semibold text-[15px] leading-tight truncate tracking-tight">{itemName}</h3>
            <CompactSourceMetaLine duration={compactDur} source={source} testid={`supply-facts-${item.id}`} />
            <div className="flex gap-1.5 pt-0.5 flex-wrap items-center mt-auto">
              <PlanActions
                site="bento"
                city={city}
                layout="primary"
                primaryAttr=""
                save={{
                  ...supplySave,
                  testId: `btn-add-supply-${item.id}`,
                  className: cn(buttonVariants({ size: "sm" }), "h-7 text-xs px-3"),
                  style: ADD_BTN_STYLE,
                  icon: <Plus className="w-3 h-3 mr-1" />,
                  onClick: () => onAdd?.(supplyAddPayload()),
                }}
              />
            </div>
          </div>
        </div>
        <MoreInfoSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          cardType="supply"
          action={{ ...supplySave, city, onAdd: onAdd ? () => onAdd(supplyAddPayload()) : undefined }}
          ask={{ city, subject: itemName }}
          data={{
          ...item,
          ...(typeof item.name === "string" ? { name: cleanedName } : {}),
          ...(typeof item.title === "string" ? { title: cleanedTitle } : {}),
          description,
          highlights,
          _kind: kind,
          _city: city,
          _getImpressionId: getImpIdSupply,
        }}
          saveItem={supplySaveItem}
        />
      </>
    );
  }

  return (
    <>
      <div
        ref={impressionRefSupply}
        className={cn(
          "rounded-xl overflow-hidden border bg-card shadow-sm hover:shadow-md transition-shadow flex flex-col h-full cursor-pointer",
          className,
        )}
        data-testid={`feed-card-${kind}-${item.id}`}
        aria-label={`${itemName} details`}
        {...cardLinkProps(() => setSheetOpen(true))}
      >
        {/* Family grammar: gradient + tag fallback, no grey box. */}
        <div
          className={cn(
            "h-[104px] relative overflow-hidden flex items-center justify-center text-2xl flex-shrink-0",
            isHotel
              ? "bg-gradient-to-br from-blue-50 via-blue-100 to-blue-200/70 text-blue-600"
              : "bg-gradient-to-br from-amber-50 via-amber-100 to-amber-200/70 text-amber-700",
          )}
        >
          {photoUrl && (
            <img
              src={photoUrl}
              srcSet={srcSet}
              sizes={sizes}
              alt={itemName}
              loading="lazy"
              onLoad={() => setImgLoaded(true)}
              className={cn("absolute inset-0 w-full h-full object-cover transition-opacity duration-300", imgLoaded ? "opacity-100" : "opacity-0")}
            />
          )}
          {/* No-photo fallback is the gradient alone — no glyph (Phase 2d). */}
        </div>

        <div className="p-3 flex flex-col gap-1.5 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className={cn(
              "text-[9px] font-bold px-1.5 py-0.5 rounded tracking-wide uppercase",
              isHotel ? "bg-blue-50 text-blue-700" : "bg-amber-50 text-amber-800",
            )}>
              {isHotel ? "Hotel" : "Activity"}
            </span>
            {/* No BookingBadge on the supply card face: no native vendor-inventory booking
                rail exists yet (filed) — the badge returns when it does. The partner link
                lives inside the Details sheet as a secondary outbound action. */}
            {priceText && (
              <span
                className="text-[9px] font-bold px-1.5 py-0.5 rounded tracking-wide bg-gray-100 text-gray-600"
                data-testid={`supply-price-${item.id}`}
              >
                {priceText}
              </span>
            )}
          </div>

          <h3 className="font-semibold text-[15px] leading-tight line-clamp-2 tracking-tight">{itemName}</h3>

          {/* 2-line description */}
          {description && (
            <p className="text-[12px] text-muted-foreground line-clamp-2" data-testid={`supply-description-${item.id}`}>
              {description}
            </p>
          )}

          {isHotel && item.amenities && (
            <div className="flex flex-wrap gap-1">
              {(item.amenities as string[]).slice(0, 2).map((a) => (
                <span key={a} className="text-[10px] bg-muted rounded-full px-2 py-0.5 flex items-center gap-0.5">
                  {a.toLowerCase().includes("wifi") ? <Wifi className="w-2.5 h-2.5" /> : <Waves className="w-2.5 h-2.5" />}
                  {a}
                </span>
              ))}
            </div>
          )}

          {/* Facts row (family grammar) — price / rating / duration, §13 */}
          <FactsRow
            facts={[
              { value: priceText ?? "", label: "price" },
              { value: item.rating ? `Ãƒ¢Ã‹Å“… ${item.rating}${reviewCountLabel}` : "", label: "rating", testid: `supply-rating-${item.id}` },
              { value: durationLabel ?? "", label: "duration", testid: `supply-duration-${item.id}` },
            ]}
            testid={`supply-facts-${item.id}`}
          />

          {/* Source row — partner-fed supply: a partner LABEL only on the face; the
              tracked outbound link stays inside the details sheet (F6 / §16). */}
          <SourceRow label="Partner supply" testid={`supply-source-${item.id}`} />

          <div className="flex gap-1.5 pt-0.5 flex-wrap items-center">
            {/* Keep bookings on-site (F6): no external "Book" button on the card face.
                Add to trip is the primary action; the outbound partner link lives inside
                the details sheet (opened by the card itself) as a small secondary action. */}
            <CardActions
              item={cardContentItem({ type: isHotel ? "hotel" : "activity", id: String(item.id ?? ""), title: itemName, city, placeable: supplySave.placeable, bookable: false, hasExpert: expertAvailable, detailSheet: true })}
              add={
                <PlanActions
                  site="bento"
                  city={city}
                  save={{
                    ...supplySave,
                    testId: `btn-add-supply-${item.id}`,
                    className: cn(buttonVariants({ size: "sm" }), "h-7 text-xs px-3"),
                    style: ADD_BTN_STYLE,
                    icon: <Plus className="w-3 h-3 mr-1" />,
                    onClick: () => onAdd?.(supplyAddPayload()),
                  }}
                />
              }
              ask={{ testId: `btn-ask-supply-${item.id}`, subject: itemName, className: cn(buttonVariants({ size: "sm", variant: "outline" }), "h-7 text-xs px-2.5") }}
              details={{ testId: `btn-details-supply-${item.id}`, className: cn(buttonVariants({ size: "sm", variant: "outline" }), "h-7 text-xs px-2.5"), onClick: () => setSheetOpen(true) }}
            />
          </div>
        </div>
      </div>
      <MoreInfoSheet
        open={sheetOpen}
        onClose={() => {
          setSheetOpen(false);
          clearGemParam();
        }}
        cardType="supply"
        action={{ ...supplySave, city, onAdd: onAdd ? () => onAdd(supplyAddPayload()) : undefined }}
        ask={{ city, subject: itemName }}
        data={{
          ...item,
          ...(typeof item.name === "string" ? { name: cleanedName } : {}),
          ...(typeof item.title === "string" ? { title: cleanedTitle } : {}),
          description,
          highlights,
          _kind: kind,
          _city: city,
          _getImpressionId: getImpIdSupply,
        }}
        saveItem={supplySaveItem}
      />
    </>
  );
}


