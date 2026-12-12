/**
 * ready-made-listing-panel.tsx — the authoring-mode listing editor (Ready-Made Phase 2).
 *
 * Lives in the Expert Workspace's right panel and is rendered ONLY when the workspace is in
 * `authoring` mode (the server tells the client the mode — see GET /api/expert/workspace-context).
 * It edits the `ready_made_trips` row that sits beside the authoring trip: what the listing is
 * called, how long it runs, when it's best, what it costs, and the hero photo that sells it.
 *
 * Rules this surface upholds (all enforced server-side too — this is the honest UI of them):
 *  • D1 (Leon, Nov 27 2026): the stock-by-name picker is GONE. The panel shows the hero the listing already stores,
 *    with its existing Remove, or nothing at all - it offers no search and invents no words when there is no photo.
 *  • The author's take is READ from the fee band, never computed in the client (§8) — if the band
 *    is unavailable we say so rather than showing an invented split (§13).
 *  • Approval is not self-service: status is displayed, never edited here (D1a). Changing a
 *    headline claim on an approved listing sends it back for re-review, and we say so out loud.
 */
import { RecheckBanner, ReviewLevelCard, type RecheckInfo } from "./review-level-card";
import { RECHECK_COPY, REVIEW_LEVEL_COPY } from "@shared/ready-made-review-level";
import { LiveEditBanner, type LiveEditInfo } from "./live-edit-banner";
import { LIVE_EDIT_COPY } from "@shared/ready-made-live-edit";
import { BuildStandardMeter } from "@/components/expert/build-standard-meter";
import { PREVIEW_AS_BUYER, ReadyMadeBuyerPreview } from "@/components/expert/ready-made-buyer-preview";
import { STANDARD_COPY, type StandardLine } from "@shared/ready-made-build-standard";

/** Pets welcome on the listing panel: the expert's own yes or no. */
export const PETS_QUESTION = "Are pets welcome on this plan?";
export const PETS_HINT = "This is your own statement to buyers. Service animals are not pets, so they are not part of this answer.";
/** Yes or no only. Choosing the selected answer again clears it, which is "not stated". */
const PETS_CHOICES: ReadonlyArray<readonly ["yes" | "no", string]> = [["yes", "Yes"], ["no", "No"]];
import { ReadyMadeShareKit } from "./ready-made-share-kit";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { Check, ImageIcon, Loader2, Send } from "lucide-react";
import { READY_MADE_PLAN_TYPES, isCustomPlanType } from "@shared/ready-made-plan-types";
import { trackEvent } from "@/lib/analytics";
import {
  firstPresentTarget,
  readinessLineTargets,
  readinessQueryKey,
  submitBlockedByReadiness,
  type ReadinessLine,
  type ReadinessResponse,
} from "@/lib/readiness-checklist";
import {
  READY_MADE_COVER_CREDIT_REFUSAL,
  READY_MADE_PICKUP_PLACE_MAX_CHARS,
  READY_MADE_TIP_MAX_CHARS,
  READY_MADE_TIP_MAX_COUNT,
  READY_MADE_TIPS_LIMIT_LINE,
  READY_MADE_TRANSPORT_NOTE_MAX_CHARS,
  coverCreditComplete,
  missingCoverCredits, READY_MADE_NO_COVER_YET, readyMadeCoverReady,
} from "@shared/ready-made-listing-inputs";

// Same neutral scale as the workspace right rail this panel is rendered inside
// (client/src/pages/expert/workspace.tsx) so it doesn't read as a foreign element. The primary
// action uses the darkest neutral rather than introducing a second accent colour.
const G: Record<number, string> = {
  50: "#F9FAFB", 200: "#E5E7EB", 300: "#D1D5DB", 400: "#9CA3AF",
  500: "#6B7280", 600: "#4B5563", 700: "#374151", 900: "#111827", // fee-literal-ok: neutral colour scale, not a fee

};
const P = G[900];

export interface ReadyMadeListing {
  id: string;
  title: string;
  market: string;
  durationDays: number;
  planType: string | null;
  /** Free-text theme label, required 3..80 trimmed chars ONLY when planType === "custom" —
   *  the one escape from the closed plan-type vocabulary (shared/ready-made-plan-types.ts). */
  planTypeCustom: string | null;
  bestSeason: string | null;
  pricingMode: "fixed" | "per_traveler";
  priceCents: number | null;
  heroImageUrl: string | null;
  heroImageMeta: { photographer?: string; profileUrl?: string } | null;
  heroImageAuthor?: string | null;
  heroImageLicence?: string | null;
  heroImageSource?: string | null;
  transportState?: "included" | "not_included" | "not_stated" | null;
  transportPickupType?: "hotel" | "station" | "meeting_point" | "shuttle" | null;
  transportNote?: string | null;
  transportPickupPlace?: string | null;
  goodToKnow?: string[] | null;
  /** Pets welcome: the expert's yes or no; null = not stated. */
  petsWelcome?: boolean | null;
  status: "draft" | "submitted" | "approved" | "rejected" | "withdrawn";
  rejectionReason: string | null;
  liveEdit?: LiveEditInfo | null;
  recheck?: RecheckInfo | null;
  buildReview?: {
    score: number;
    issues: Array<{ type: string; severity: string; message: string }>;
    suggestions: Array<{ type: string; message: string }>;
    reviewedAt: string;
  } | null;
}

interface EarningsPreview {
  available: boolean;
  reason?: string;
  platformFeeRate?: number;
  expertShareRate?: number;
  priceCents?: number | null;
  platformFeeCents?: number | null;
  expertEarningsCents?: number | null;
}

const STATUS_COPY: Record<ReadyMadeListing["status"], { label: string; bg: string; fg: string; note: string }> = {
  draft: { label: "Draft", bg: "#F5F5F0", fg: G[600], note: "Only you can see this. Submit it for review when the build is ready." },
  submitted: { label: "In review", bg: "#FFFBEB", fg: "#B45309", note: "Our team is reviewing this listing. You can keep editing — material changes restart the review." },
  approved: { label: "Approved", bg: "#F0FDF4", fg: "#15803D", note: "Live for travelers." },
  rejected: { label: "Needs changes", bg: "#FEF2F2", fg: "#991B1B", note: "Address the reviewer's note, then resubmit." },
  withdrawn: { label: "Withdrawn", bg: "#F5F5F0", fg: G[600], note: "Hidden from the store. Buyers who already purchased keep their copy. Resubmit whenever you're ready to relist." },
};

const money = (cents: number | null | undefined) =>
  cents === null || cents === undefined ? "—" : `$${(cents / 100).toFixed(2)}`;

const label: React.CSSProperties = {
  fontSize: 10, fontWeight: 700, color: G[400], letterSpacing: "0.08em",
  textTransform: "uppercase", marginBottom: 5, display: "block",
};
const field: React.CSSProperties = {
  width: "100%", padding: "7px 9px", borderRadius: 8, border: `1.5px solid ${G[200]}`,
  fontSize: 12.5, outline: "none", boxSizing: "border-box", background: "white", fontFamily: "inherit",
};

const TRANSPORT_STATES = [
  { key: "included", label: "Included" },
  { key: "not_included", label: "Not included" },
  { key: "not_stated", label: "Not stated" },
] as const;
const PICKUP_TYPES = [
  { key: "hotel", label: "Hotel" },
  { key: "station", label: "Station" },
  { key: "meeting_point", label: "Meeting point" },
  { key: "shuttle", label: "Shuttle" },
] as const;

const chip = (on: boolean): React.CSSProperties => ({
  padding: "6px 11px", borderRadius: 999, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
  border: `1.5px solid ${on ? P : G[200]}`, background: on ? P : "white", color: on ? "white" : G[700],
});
const hint: React.CSSProperties = { fontSize: 10.5, color: G[400], marginTop: 4 };
const smallBtn = (enabled: boolean): React.CSSProperties => ({
  padding: "4px 8px", borderRadius: 7, border: `1px solid ${G[200]}`, background: "white", fontSize: 11,
  color: enabled ? G[700] : G[300], cursor: enabled ? "pointer" : "not-allowed", fontFamily: "inherit",
});

/** The stored tips as the editor's rows. */
const tipsOf = (listing: ReadyMadeListing): string[] => (Array.isArray(listing.goodToKnow) ? listing.goodToKnow.map(String) : []);

interface ListingDayGroup {
  dayNumber: number;
  items: unknown[];
}

export default function ReadyMadeListingPanel({
  listing, tripId, days,
}: {
  listing: ReadyMadeListing;
  tripId: string;
  /** Real itinerary day groups (workspace.tsx's `days`) — the single source of truth for the
   * listing's duration once real items exist (L8: was an independently-editable `durationDays`
   * that drifted from the real itinerary, producing a "phantom" empty day at submit time). */
  days: ListingDayGroup[];
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  // Once the build has real items, the day count comes ONLY from the itinerary — never a
  // separately-typed number that can drift out of sync with what's actually on the plan.
  const itineraryDayCount = days.length;
  const [draft, setDraft] = useState({
    title: listing.title,
    planType: listing.planType ?? "",
    planTypeCustom: listing.planTypeCustom ?? "",
    bestSeason: listing.bestSeason ?? "",
    durationDays: String(listing.durationDays),
    pricingMode: listing.pricingMode,
    // Dollars in the input, cents on the wire — the server is the only place a price is a number.
    price: listing.priceCents === null ? "" : (listing.priceCents / 100).toFixed(2),
    transportState: (listing.transportState ?? "") as string,
    transportPickupType: (listing.transportPickupType ?? "") as string,
    transportPickupPlace: listing.transportPickupPlace ?? "",
    transportNote: listing.transportNote ?? "",
    tips: tipsOf(listing),
    petsWelcome: (listing.petsWelcome === true ? "yes" : listing.petsWelcome === false ? "no" : "") as "" | "yes" | "no",
  });
  // The cover picker's own fields: a photo link and its three credits. Nothing is saved until "Use this photo".
  const [coverOpen, setCoverOpen] = useState(false);
  const [cover, setCover] = useState({ url: "", author: "", licence: "", source: "" });
  const coverMissing = missingCoverCredits(cover);
  const coverReady = cover.url.trim() !== "" && coverCreditComplete(cover);
  const tipTooLong = draft.tips.some((t) => t.trim().length > READY_MADE_TIP_MAX_CHARS);
  const setTips = (next: string[]) => setDraft((d) => ({ ...d, tips: next }));
  const moveTip = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= draft.tips.length) return;
    const next = [...draft.tips];
    [next[i], next[j]] = [next[j], next[i]];
    setTips(next);
  };

  // Custom theme validation mirrors the server: 3..80 trimmed chars required when planType is
  // "custom" (shared/ready-made-plan-types.ts isCustomPlanType). Only evaluated/shown for the
  // custom flow so the vocabulary-picked path is never blocked by it.
  const customThemeTrimmed = draft.planTypeCustom.trim();
  const customThemeInvalid = isCustomPlanType(draft.planType)
    && (customThemeTrimmed.length < 3 || customThemeTrimmed.length > 80);

  const { data: earnings, isLoading: earningsLoading } = useQuery<EarningsPreview>({
    queryKey: [`/api/expert/ready-made/${listing.id}/earnings-preview`],
  });

  // L2-5 (R-bi, spec v1.3.5 §1): the server's own checklist — `blocking` IS the publish gate.
  // Nothing here restates a rule; a line is rendered by its message and jumps by the ids it carries.
  const { data: readiness, isError: readinessError, refetch: refetchReadiness } = useQuery<ReadinessResponse>({
    queryKey: readinessQueryKey(listing.id),
    staleTime: 0,
    refetchOnMount: "always",
  });
  // Any item edit changes `days`; refetch so the checklist never shows a fixed line as open.
  const daysSignature = days.map((d) => `${d.dayNumber}:${(d.items as Array<{ id?: string }>).map((i) => i?.id ?? "").join(",")}`).join("|");
  useEffect(() => { void refetchReadiness(); }, [daysSignature]); // eslint-disable-line react-hooks/exhaustive-deps
  const submitBlocked = submitBlockedByReadiness(readiness);
  // L2-5 "Show": the first of the line's jump targets (step 7a's `@shared/plan-jump-targets`, stamped on
  // the Workstation's days, stops, legs and gaps) that is on the page — scrolled to and briefly outlined.
  const jumpTo = (line: ReadinessLine) => {
    const id = firstPresentTarget(readinessLineTargets(line), (i) => !!document.getElementById(i));
    const el = id ? document.getElementById(id) : null;
    if (!el) {
      toast({ title: "Not on the page right now", description: "Open the build's days to see it." });
      return;
    }
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    const { outline, outlineOffset } = el.style;
    el.style.outline = "2px solid #F59E0B";
    el.style.outlineOffset = "2px";
    window.setTimeout(() => { el.style.outline = outline; el.style.outlineOffset = outlineOffset; }, 1600);
  };

  const [previewOpen, setPreviewOpen] = useState(false);
  // A standard line names either a listing field (cover, transport, tips, season, price) or a stop, a leg or a day.
  const jumpToStandard = (line: StandardLine) => {
    if (!line.field) return jumpTo(line as ReadinessLine);
    const el = document.getElementById(`listing-field-${line.field}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    const { outline, outlineOffset } = el.style;
    el.style.outline = "2px solid #F59E0B";
    el.style.outlineOffset = "2px";
    window.setTimeout(() => { el.style.outline = outline; el.style.outlineOffset = outlineOffset; }, 1600);
  };

  const save = useMutation({
    mutationFn: async (patch: Record<string, unknown>) => {
      const res = await fetch(`/api/expert/ready-made/${listing.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        credentials: "include",
        body: JSON.stringify(patch),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message ?? "Could not save the listing");
      return body as { listing: ReadyMadeListing; reReviewRequired: boolean; wentOnSale?: boolean };
    },
    onSuccess: (body) => {
      qc.invalidateQueries({ queryKey: [`/api/expert/workspace-context/${tripId}`] });
      qc.invalidateQueries({ queryKey: [`/api/expert/ready-made/${listing.id}/earnings-preview`] });
      // FIX 5 (QA pass): the Distribute→Social caption (SocialKitCard, promo-text engine) reads
      // duration/price/title off this same listing — without this invalidation the caption query
      // stayed cached and showed stale copy until a full reload. Same query key SocialKitCard uses.
      qc.invalidateQueries({ queryKey: [`/api/promo-text?targetType=ready_made&targetId=${listing.id}`] });
      // S12-2: a title, price or cover save can clear (or raise) a readiness line — re-ask the server.
      qc.invalidateQueries({ queryKey: readinessQueryKey(listing.id) });
      toast(
        body.reReviewRequired
          ? { title: "Saved. Edit in review", description: LIVE_EDIT_COPY.waits }
          : body.wentOnSale
          ? { title: "Saved. On sale now", description: REVIEW_LEVEL_COPY.lightLine }
          : { title: "Listing saved" },
      );
    },
    onError: (e: Error) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });

  const saveDetails = () => {
    if (customThemeInvalid) {
      toast({ title: "Custom theme needs 3–80 characters", variant: "destructive" });
      return;
    }
    const patch: Record<string, unknown> = {
      title: draft.title.trim(),
      planType: draft.planType === "" ? null : draft.planType,
      // Only carries a value for the custom flow — every other key keeps the validated column
      // free of free text (§13-adjacent: the closed vocabulary stays closed).
      planTypeCustom: isCustomPlanType(draft.planType) ? customThemeTrimmed : null,
      bestSeason: draft.bestSeason.trim() === "" ? null : draft.bestSeason.trim(),
      pricingMode: draft.pricingMode,
      // Transport between stops: pickup type, place and note ride only with "Included" (the server clears them too).
      transportState: draft.transportState === "" ? null : draft.transportState,
      transportPickupType: draft.transportState === "included" && draft.transportPickupType !== "" ? draft.transportPickupType : null,
      transportPickupPlace: draft.transportState === "included" && draft.transportPickupPlace.trim() !== "" ? draft.transportPickupPlace.trim() : null,
      transportNote: draft.transportState === "included" && draft.transportNote.trim() !== "" ? draft.transportNote.trim() : null,
      goodToKnow: draft.tips.map((t) => t.trim()).filter((t) => t !== ""),
      // Pets welcome: yes, no, or null for not stated. There is no pets note.
      petsWelcome: draft.petsWelcome === "" ? null : draft.petsWelcome === "yes",
    };
    // Real items exist → the itinerary is authoritative, always (never the stale typed value).
    // No items yet → this is a pre-planning duration the author is still free to set.
    if (itineraryDayCount > 0) {
      patch.durationDays = itineraryDayCount;
    } else {
      const typedDays = Number(draft.durationDays);
      if (Number.isFinite(typedDays) && typedDays >= 1) patch.durationDays = Math.trunc(typedDays);
    }
    if (draft.price.trim() === "") {
      patch.priceCents = null;
    } else {
      const dollars = Number(draft.price);
      if (!Number.isFinite(dollars)) {
        toast({ title: "Price isn't a number", variant: "destructive" });
        return;
      }
      patch.priceCents = Math.round(dollars * 100);
    }
    save.mutate(patch);
  };

  const submit = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/expert/ready-made/${listing.id}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "include",
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail = Array.isArray(body.missing)
          ? body.missing.map((m: { message: string }) => m.message).join(" · ")
          : body.message;
        throw new Error(detail ?? "Could not submit the listing");
      }
      return body as { listing: ReadyMadeListing };
    },
    onSuccess: () => {
      trackEvent("listing_submitted", {
        listing_type: "ready_made",
        surface: "expert_ready_made_panel",
      });
      qc.invalidateQueries({ queryKey: [`/api/expert/workspace-context/${tripId}`] });
      qc.invalidateQueries({ queryKey: readinessQueryKey(listing.id) });
      toast({ title: "Submitted for review", description: "It goes live in the store once an admin approves it." });
    },
    onError: (e: Error) => {
      qc.invalidateQueries({ queryKey: readinessQueryKey(listing.id) });
      toast({ title: "Not ready to submit", description: e.message, variant: "destructive" });
    },
  });

  // W2-B: withdraw a submitted/approved/rejected listing from the store. Existing buyers keep
  // their purchase (a purchase snapshots the trip at fulfillment — nothing here touches that);
  // this only hides the listing going forward. Not terminal — /submit accepts 'withdrawn' back
  // into the review queue (see the "Resubmit" section below).
  // "Ask to go back on sale" (R103): the server runs the gate again and says what happened.
  const [askResult, setAskResult] = useState<string | null>(null);
  const askBack = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/expert/ready-made/${listing.id}/ask-back-on-sale`, {
        method: "POST", headers: { "content-type": "application/json" }, credentials: "include",
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message ?? "Could not send the request");
      return body as { message: string };
    },
    onSuccess: (body) => {
      setAskResult(body.message);
      qc.invalidateQueries({ queryKey: [`/api/expert/workspace-context/${tripId}`] });
      qc.invalidateQueries({ queryKey: readinessQueryKey(listing.id) });
    },
    onError: (e: Error) => { setAskResult(e.message); qc.invalidateQueries({ queryKey: readinessQueryKey(listing.id) }); },
  });

  const withdraw = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/expert/ready-made/${listing.id}/withdraw`, {
        method: "POST", headers: { "content-type": "application/json" }, credentials: "include",
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message ?? "Could not withdraw the listing");
      return body as { listing: ReadyMadeListing };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/expert/workspace-context/${tripId}`] });
      qc.invalidateQueries({ queryKey: ["/api/expert/ready-made/mine"] });
      qc.invalidateQueries({ queryKey: ["/api/expert/ready-made/builds"] });
      toast({ title: "Withdrawn from the store", description: "It's hidden from travelers now. You can resubmit anytime." });
    },
    onError: (e: Error) => toast({ title: "Not withdrawn", description: e.message, variant: "destructive" }),
  });

  const buildReview = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/expert/ready-made/${listing.id}/build-review`, {
        method: "POST", headers: { "content-type": "application/json" }, credentials: "include",
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message ?? "Review failed");
      return body;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/expert/workspace-context/${tripId}`] });
      toast({ title: "Build review complete", description: "Advisory only — you can still submit whenever you're ready." });
    },
    onError: (e: Error) => toast({ title: "Review failed", description: e.message, variant: "destructive" }),
  });

  const status = STATUS_COPY[listing.status];
  // Duration dirtiness: with real items, compare the itinerary's real count against the last-
  // saved value (so the panel prompts a save the moment the two disagree — e.g. right after an
  // item is added/removed — rather than letting a stale durationDays sit unsaved and mislead the
  // header/caption/story surfaces that read it). Without items, compare the typed draft as before.
  const durationDirty = itineraryDayCount > 0
    ? itineraryDayCount !== listing.durationDays
    : draft.durationDays !== String(listing.durationDays);
  const dirty =
    draft.title !== listing.title ||
    draft.planType !== (listing.planType ?? "") ||
    draft.planTypeCustom !== (listing.planTypeCustom ?? "") ||
    draft.bestSeason !== (listing.bestSeason ?? "") ||
    durationDirty ||
    draft.pricingMode !== listing.pricingMode ||
    draft.transportState !== (listing.transportState ?? "") ||
    (draft.transportState === "included" &&
      (draft.transportPickupType !== (listing.transportPickupType ?? "") ||
        draft.transportPickupPlace !== (listing.transportPickupPlace ?? "") ||
        draft.transportNote !== (listing.transportNote ?? ""))) ||
    JSON.stringify(draft.tips.map((t) => t.trim()).filter((t) => t !== "")) !== JSON.stringify(tipsOf(listing)) ||
    draft.petsWelcome !== (listing.petsWelcome === true ? "yes" : listing.petsWelcome === false ? "no" : "") ||
    draft.price !== (listing.priceCents === null ? "" : (listing.priceCents / 100).toFixed(2));

  return (
    <div style={{ flex: 1, overflowY: "auto", padding: "14px 12px" }} data-testid="panel-ready-made-listing">
      {/* Status — displayed, never editable here (approval is not self-service, D1a). */}
      <div style={{ background: status.bg, borderRadius: 10, padding: "9px 11px", marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 7, marginBottom: 4 }}>
          <span data-testid="text-listing-status" style={{ fontSize: 11, fontWeight: 800, color: status.fg, letterSpacing: "0.04em", textTransform: "uppercase" }}>
            {listing.recheck?.state === "paused" ? RECHECK_COPY.paused : status.label}
          </span>
          {/* W2-B: withdraw is offered from any status that has actually entered the pipeline
              (submitted/approved/rejected) — draft was never public/pending, withdrawn already is. */}
          {(listing.status === "submitted" || listing.status === "approved" || listing.status === "rejected") && (
            <button
              onClick={() => {
                if (window.confirm(
                  "Withdraw this listing from the store? It's hidden from travelers immediately. " +
                  "Anyone who already bought it keeps their copy. You can resubmit it later.",
                )) {
                  withdraw.mutate();
                }
              }}
              disabled={withdraw.isPending}
              data-testid="button-withdraw-listing"
              style={{
                flexShrink: 0, background: "white", border: `1px solid ${status.fg}`, borderRadius: 7,
                padding: "3px 8px", fontSize: 10.5, fontWeight: 700, color: status.fg,
                cursor: withdraw.isPending ? "wait" : "pointer",
              }}
            >
              {withdraw.isPending ? "Withdrawing…" : "Withdraw from store"}
            </button>
          )}
        </div>
        {listing.recheck?.state !== "paused" && <div style={{ fontSize: 11, color: status.fg, lineHeight: 1.5 }}>{status.note}</div>}
        {listing.status === "rejected" && listing.rejectionReason && (
          <div data-testid="text-listing-rejection" style={{ marginTop: 6, fontSize: 11, color: "#991B1B", background: "white", border: "1px solid #FCA5A5", borderRadius: 7, padding: "6px 8px" }}>
            {listing.rejectionReason}
          </div>
        )}
      </div>

      {listing.status === "approved" && (
        <RecheckBanner
          recheck={listing.recheck}
          failures={readiness?.recheckFailures ?? []}
          onAsk={() => askBack.mutate()}
          asking={askBack.isPending}
          askResult={askResult}
        />
      )}
      {listing.status === "approved" && listing.recheck?.state !== "paused" && <LiveEditBanner liveEdit={listing.liveEdit} />}
      <ReviewLevelCard />

      {/* Cover photo (Leon, Dec 11 2026): a pasted photo link with its typed credit. "Use this photo" stays off until
          the photographer, the licence and the source are all filled; the server refuses a cover without them too. */}
      <div style={{ marginBottom: 16 }} data-testid="section-listing-cover" id="listing-field-cover">
        <span style={label}>Cover photo</span>
        {listing.heroImageUrl ? (
          <div>
            <img
              src={listing.heroImageUrl}
              alt={draft.title}
              data-testid="img-listing-hero"
              style={{ width: "100%", height: 118, objectFit: "cover", borderRadius: 10, display: "block", border: `1px solid ${G[200]}` }}
            />
            {listing.heroImageAuthor && listing.heroImageLicence && listing.heroImageSource ? (
              <div style={hint} data-testid="text-listing-hero-credit">
                Photo: {listing.heroImageAuthor}, {listing.heroImageLicence}, via {listing.heroImageSource}
              </div>
            ) : null}
            <div style={{ display: "flex", gap: 6, marginTop: 7 }}>
              <button
                onClick={() => save.mutate({ heroImageUrl: null })}
                data-testid="button-remove-hero"
                style={{ padding: "6px 10px", borderRadius: 8, border: `1px solid ${G[200]}`, background: "white", fontSize: 11.5, color: G[500], cursor: "pointer" }}
              >
                Remove
              </button>
            </div>
          </div>
        ) : null}
        {!listing.heroImageUrl && !coverOpen ? (
          <p style={{ ...hint, marginTop: 0 }} data-testid="text-no-cover-yet">{READY_MADE_NO_COVER_YET}</p>
        ) : null}
        {listing.heroImageUrl && !readyMadeCoverReady(listing) && !coverOpen ? (
          <p style={hint} data-testid="text-cover-credit-missing">{READY_MADE_COVER_CREDIT_REFUSAL}</p>
        ) : null}
        {!coverOpen ? (
          <button
            onClick={() => setCoverOpen(true)}
            data-testid="button-choose-cover"
            style={{ marginTop: 8, padding: "6px 10px", borderRadius: 8, border: `1px solid ${G[300]}`, background: "white", fontSize: 11.5, fontWeight: 600, color: G[700], cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}
          >
            <ImageIcon style={{ width: 12, height: 12 }} /> Choose a cover photo
          </button>
        ) : (
          <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 8, border: `1px solid ${G[200]}`, borderRadius: 10, padding: 10 }} data-testid="form-cover-picker">
            <div>
              <span style={label}>Photo link</span>
              <input value={cover.url} onChange={(e) => setCover((c) => ({ ...c, url: e.target.value }))} data-testid="input-cover-url" inputMode="url" style={field} />
            </div>
            {([
              ["author", "Photographer", "Add the photographer."],
              ["licence", "License", "Add the license."],
              ["source", "Source", "Add the source."],
            ] as const).map(([key, text, missing]) => (
              <div key={key}>
                <span style={label}>{text}</span>
                <input
                  value={cover[key]}
                  onChange={(e) => setCover((c) => ({ ...c, [key]: e.target.value }))}
                  data-testid={`input-cover-${key}`}
                  maxLength={200}
                  style={field}
                />
                {coverMissing.includes(key) ? (
                  <div style={{ ...hint, color: "#B45309" }} data-testid={`text-cover-missing-${key}`}>{missing}</div>
                ) : null}
              </div>
            ))}
            <div style={hint} data-testid="text-cover-credit-rule">{READY_MADE_COVER_CREDIT_REFUSAL}</div>
            <div style={{ display: "flex", gap: 6 }}>
              <button
                onClick={() =>
                  save.mutate(
                    { heroImageUrl: cover.url.trim(), heroImageAuthor: cover.author.trim(), heroImageLicence: cover.licence.trim(), heroImageSource: cover.source.trim() },
                    { onSuccess: () => { setCoverOpen(false); setCover({ url: "", author: "", licence: "", source: "" }); } },
                  )
                }
                disabled={!coverReady || save.isPending}
                data-testid="button-use-cover"
                style={{
                  flex: 1, padding: "7px", borderRadius: 8, border: "none", fontSize: 12, fontWeight: 700,
                  background: coverReady && !save.isPending ? P : G[200], color: coverReady && !save.isPending ? "white" : G[400],
                  cursor: coverReady && !save.isPending ? "pointer" : "not-allowed",
                }}
              >
                Use this photo
              </button>
              <button onClick={() => setCoverOpen(false)} data-testid="button-cancel-cover" style={{ padding: "7px 10px", borderRadius: 8, border: `1px solid ${G[200]}`, background: "white", fontSize: 12, color: G[500], cursor: "pointer" }}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Details */}
      <div style={{ display: "flex", flexDirection: "column", gap: 11, marginBottom: 14 }}>
        <div>
          <span style={label}>Trip Theme</span>
          <input
            value={draft.title}
            onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
            data-testid="input-listing-title"
            placeholder="Hidden Temples of Higashiyama"
            style={field}
          />
          <div style={{ fontSize: 10, color: G[400], marginTop: 4 }}>
            Name the theme, not just the place — "Hidden Temples of Higashiyama" sells better than "Kyoto Trip".
          </div>
        </div>
        <div>
          <span style={label}>Type of plan</span>
          <select
            value={draft.planType}
            onChange={(e) => setDraft((d) => ({ ...d, planType: e.target.value }))}
            data-testid="select-listing-plan-type"
            style={{ ...field, cursor: "pointer", color: draft.planType === "" ? G[400] : undefined }}
          >
            <option value="">Choose a plan type…</option>
            {READY_MADE_PLAN_TYPES.map((t) => (
              <option key={t.key} value={t.key}>{t.label}</option>
            ))}
          </select>
          {isCustomPlanType(draft.planType) && (
            <div style={{ marginTop: 8 }}>
              <span style={label}>Custom theme</span>
              <input
                value={draft.planTypeCustom}
                onChange={(e) => setDraft((d) => ({ ...d, planTypeCustom: e.target.value }))}
                data-testid="input-plan-type-custom"
                placeholder="Slow Food Trail"
                maxLength={80}
                style={{ ...field, borderColor: customThemeInvalid ? "#FCA5A5" : G[200] }}
              />
              <div style={{ fontSize: 10.5, color: customThemeInvalid ? "#B45309" : G[400], marginTop: 4 }} data-testid="text-plan-type-custom-hint">
                {customThemeInvalid
                  ? "Needs 3–80 characters."
                  : `${customThemeTrimmed.length}/80`}
              </div>
            </div>
          )}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <div>
            <span style={label}>Days</span>
            {itineraryDayCount > 0 ? (
              // Derived from the real itinerary once items exist — not independently editable,
              // so this can never drift from what the header, caption, and story slide show (L8).
              <div style={{ ...field, background: G[50], color: G[700], cursor: "default" }} data-testid="text-listing-duration-derived">
                {itineraryDayCount} {itineraryDayCount === 1 ? "day" : "days"}
              </div>
            ) : (
              <input
                value={draft.durationDays}
                onChange={(e) => setDraft((d) => ({ ...d, durationDays: e.target.value }))}
                data-testid="input-listing-duration"
                inputMode="numeric"
                style={field}
              />
            )}
          </div>
          <div>
            <span style={label}>Best season</span>
            <input
              value={draft.bestSeason}
              onChange={(e) => setDraft((d) => ({ ...d, bestSeason: e.target.value }))}
              data-testid="input-listing-season"
              id="listing-field-season"
              placeholder="Autumn"
              style={field}
            />
          </div>
        </div>
        {itineraryDayCount > 0 && (
          <div style={{ fontSize: 10.5, color: durationDirty ? "#B45309" : G[400], marginTop: -6 }} data-testid="text-listing-duration-note">
            {durationDirty
              ? `Matches your itinerary (${itineraryDayCount} ${itineraryDayCount === 1 ? "day" : "days"}) — save to update the listing.`
              : "Matches your itinerary. Add or remove days on the build to change it."}
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <div>
            <span style={label}>Price (USD)</span>
            <input
              value={draft.price}
              onChange={(e) => setDraft((d) => ({ ...d, price: e.target.value }))}
              data-testid="input-listing-price"
              id="listing-field-price"
              placeholder="49.00"
              inputMode="decimal"
              style={field}
            />
          </div>
          <div>
            <span style={label}>Charged</span>
            <select
              value={draft.pricingMode}
              onChange={(e) => setDraft((d) => ({ ...d, pricingMode: e.target.value as "fixed" | "per_traveler" }))}
              data-testid="select-listing-pricing-mode"
              style={{ ...field, cursor: "pointer" }}
            >
              <option value="fixed">Per trip</option>
              <option value="per_traveler">Per traveler</option>
            </select>
          </div>
        </div>
        {/* Transport between stops: one answer, and the pickup details under "Included" only. */}
        <div data-testid="section-listing-transport" id="listing-field-transport">
          <span style={label}>Transport between stops</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }} role="group" aria-label="Transport between stops">
            {TRANSPORT_STATES.map((t) => (
              <button
                key={t.key}
                type="button"
                aria-pressed={draft.transportState === t.key}
                onClick={() => setDraft((d) => ({ ...d, transportState: t.key }))}
                data-testid={`chip-transport-${t.key}`}
                style={chip(draft.transportState === t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div style={hint}>Buyers see this word on the listing and on their plan.</div>
          {draft.transportState === "included" && (
            <div style={{ marginTop: 9, display: "flex", flexDirection: "column", gap: 9 }} data-testid="transport-included-fields">
              <div>
                <span style={label}>How travelers are picked up</span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }} role="group" aria-label="How travelers are picked up">
                  {PICKUP_TYPES.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      aria-pressed={draft.transportPickupType === t.key}
                      onClick={() => setDraft((d) => ({ ...d, transportPickupType: d.transportPickupType === t.key ? "" : t.key }))}
                      data-testid={`chip-pickup-${t.key}`}
                      style={chip(draft.transportPickupType === t.key)}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span style={label}>Pickup place (optional)</span>
                <input
                  value={draft.transportPickupPlace}
                  onChange={(e) => setDraft((d) => ({ ...d, transportPickupPlace: e.target.value }))}
                  data-testid="input-transport-pickup-place"
                  maxLength={READY_MADE_PICKUP_PLACE_MAX_CHARS}
                  style={field}
                />
              </div>
              <div>
                <span style={label}>Note for travelers (optional)</span>
                <input
                  value={draft.transportNote}
                  onChange={(e) => setDraft((d) => ({ ...d, transportNote: e.target.value }))}
                  data-testid="input-transport-note"
                  maxLength={READY_MADE_TRANSPORT_NOTE_MAX_CHARS}
                  style={field}
                />
                <div style={hint}>Shown only when it adds to the word above.</div>
              </div>
            </div>
          )}
        </div>

        {/* Good to know: short tips, in the author's order. */}
        <div data-testid="section-listing-tips" id="listing-field-tips">
          <span style={label}>Good to know</span>
          <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            {draft.tips.map((tip, i) => {
              const over = tip.trim().length > READY_MADE_TIP_MAX_CHARS;
              return (
                <div key={i} data-testid={`row-tip-${i}`}>
                  <input
                    value={tip}
                    onChange={(e) => setTips(draft.tips.map((t, k) => (k === i ? e.target.value : t)))}
                    data-testid={`input-tip-${i}`}
                    aria-label={`Tip ${i + 1}`}
                    style={{ ...field, borderColor: over ? "#FCA5A5" : G[200] }}
                  />
                  <div style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 4 }}>
                    <button type="button" onClick={() => moveTip(i, -1)} disabled={i === 0} data-testid={`button-tip-up-${i}`} style={smallBtn(i > 0)}>Move up</button>
                    <button type="button" onClick={() => moveTip(i, 1)} disabled={i === draft.tips.length - 1} data-testid={`button-tip-down-${i}`} style={smallBtn(i < draft.tips.length - 1)}>Move down</button>
                    <button type="button" onClick={() => setTips(draft.tips.filter((_, k) => k !== i))} data-testid={`button-tip-remove-${i}`} style={smallBtn(true)}>Remove tip</button>
                    <span style={{ marginLeft: "auto", fontSize: 10.5, color: over ? "#B45309" : G[400] }} data-testid={`text-tip-count-${i}`}>
                      {tip.trim().length}/{READY_MADE_TIP_MAX_CHARS}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
            <button
              type="button"
              onClick={() => setTips([...draft.tips, ""])}
              disabled={draft.tips.length >= READY_MADE_TIP_MAX_COUNT}
              data-testid="button-add-tip"
              style={smallBtn(draft.tips.length < READY_MADE_TIP_MAX_COUNT)}
            >
              Add a tip
            </button>
            <span style={{ fontSize: 10.5, color: G[400] }} data-testid="text-tip-total">{draft.tips.length} of {READY_MADE_TIP_MAX_COUNT} tips</span>
          </div>
          <div style={hint}>{READY_MADE_TIPS_LIMIT_LINE}</div>
        </div>

        {/* Pets welcome: the expert's own yes or no. No free text. */}
        <fieldset data-testid="section-listing-pets" id="listing-field-pets" style={{ border: "none", padding: 0, margin: 0, minWidth: 0 }}>
          <legend style={{ ...label, padding: 0 }}>{PETS_QUESTION}</legend>
          <div role="radiogroup" aria-label={PETS_QUESTION} style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {PETS_CHOICES.map(([value, word]) => {
              const on = draft.petsWelcome === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setDraft((d) => ({ ...d, petsWelcome: d.petsWelcome === value ? "" : value }))}
                  data-testid={`button-pets-${value}`}
                  style={{ padding: "6px 12px", borderRadius: 8, border: `1px solid ${on ? P : G[300]}`, background: on ? P : "white", color: on ? "white" : G[700], fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                >
                  {word}
                </button>
              );
            })}
          </div>
          <div style={hint} data-testid="text-pets-hint">{PETS_HINT}</div>
        </fieldset>
        {listing.status === "approved" && (
          <div style={{ fontSize: 10.5, color: "#B45309" }} data-testid="text-listing-live-inputs-note">
            {LIVE_EDIT_COPY.inputsAlso}
          </div>
        )}
        <div style={{ fontSize: 10.5, color: G[400] }}>Market: {listing.market}</div>
        <button
          onClick={saveDetails}
          disabled={!dirty || save.isPending || customThemeInvalid || tipTooLong}
          data-testid="button-save-listing"
          style={{
            padding: "8px", borderRadius: 8, border: "none", fontSize: 12.5, fontWeight: 700,
            background: dirty && !save.isPending && !customThemeInvalid ? P : G[200],
            color: dirty && !save.isPending && !customThemeInvalid ? "white" : G[400],
            cursor: dirty && !save.isPending && !customThemeInvalid ? "pointer" : "not-allowed",
            display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
          }}
        >
          {save.isPending && <Loader2 style={{ width: 12, height: 12 }} className="animate-spin" />}
          {dirty ? "Save listing details" : "Saved"}
        </button>
      </div>

      {/* Submit for review — the push into the store. Offered from draft / needs-changes / W2-B
          withdrawn; the SERVER is the authority on readiness (plan type, hero, price, no empty
          days) and names exactly what's missing, so this button is honest even when incomplete. */}
      {/* Slice B2: copy the public link and download the four generated cards (approved only). */}
      {listing.status === "approved" && <ReadyMadeShareKit listing={listing} />}
      {/* Preview as buyer: the bought plan's own view of this build, read-only. It reads the saved listing. */}
      <div style={{ borderTop: `1px solid ${G[200]}`, paddingTop: 12, marginBottom: 12 }}>
        <button
          type="button"
          onClick={() => setPreviewOpen(true)}
          disabled={dirty}
          title={dirty ? "Save your listing details first" : undefined}
          data-testid="button-preview-as-buyer"
          style={{ width: "100%", padding: "8px", borderRadius: 8, border: `1px solid ${dirty ? G[200] : G[300]}`, background: "white", fontSize: 12.5, fontWeight: 700, color: dirty ? G[400] : G[900], cursor: dirty ? "not-allowed" : "pointer" }}
        >
          {PREVIEW_AS_BUYER}
        </button>
      </div>
      {previewOpen ? <ReadyMadeBuyerPreview listingId={listing.id} onClose={() => setPreviewOpen(false)} /> : null}

      {/* The build standard: quality score and the 13 items, as the server evaluated them. */}
      {readiness?.standard ? <BuildStandardMeter standard={readiness.standard} onJump={jumpToStandard} /> : null}

      {(listing.status === "draft" || listing.status === "rejected" || listing.status === "withdrawn") && (
        <div style={{ borderTop: `1px solid ${G[200]}`, paddingTop: 12, marginBottom: 14 }}>
          <span style={label}>{listing.status === "draft" ? "Publish to the store" : "Resubmit"}</span>
          <div style={{ fontSize: 11, color: G[500], lineHeight: 1.5, marginBottom: 8 }}>
            An admin reviews it before it appears in Ready Made Trips.
          </div>
          <ReadinessChecklist readiness={readiness} failed={readinessError} onJump={jumpTo} />
          <button
            onClick={() => submit.mutate()}
            disabled={submit.isPending || dirty || submitBlocked}
            data-testid="button-submit-listing"
            title={dirty ? "Save your listing details first" : submitBlocked ? `Fix the items under "${STANDARD_COPY.fixHeading}" first` : undefined}
            style={{
              width: "100%", padding: "8px", borderRadius: 8, border: "none", fontSize: 12.5, fontWeight: 700,
              background: !dirty && !submit.isPending && !submitBlocked ? "#15803D" : G[200],
              color: !dirty && !submit.isPending && !submitBlocked ? "white" : G[400],
              cursor: !dirty && !submit.isPending && !submitBlocked ? "pointer" : "not-allowed",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
            }}
          >
            {submit.isPending ? <Loader2 style={{ width: 12, height: 12 }} className="animate-spin" /> : <Send style={{ width: 12, height: 12 }} />}
            {listing.status === "draft" ? "Submit for review" : "Resubmit for review"}
          </button>
        </div>
      )}

      {/* AI Build Review — the optimizer's analysis engine applied to this build (advisory only;
          it NEVER gates submit). Same code as the paid AI optimization, different application. */}
      <div style={{ borderTop: `1px solid ${G[200]}`, paddingTop: 12, marginBottom: 14 }}>
        <span style={label}>AI build review</span>
        <div style={{ fontSize: 11, color: G[500], lineHeight: 1.5, marginBottom: 8 }}>
          Runs the trip optimizer over your build — overloaded days, travel time, meal gaps, pacing.
          Advisory only; it never blocks submitting.
        </div>
        <button
          onClick={() => buildReview.mutate()}
          disabled={buildReview.isPending}
          data-testid="button-build-review"
          style={{ width: "100%", padding: "7px", borderRadius: 8, border: `1px solid ${G[200]}`, background: "white", fontSize: 12, fontWeight: 600, color: G[600], cursor: "pointer" }}
        >
          {buildReview.isPending ? "Reviewing…" : listing.buildReview ? "Re-run review" : "Review my build"}
        </button>
        {listing.buildReview && (
          <div style={{ marginTop: 8, background: G[50], borderRadius: 9, padding: "9px 11px" }} data-testid="build-review-result">
            <div style={{ fontSize: 13, fontWeight: 800, color: listing.buildReview.score >= 80 ? "#15803D" : listing.buildReview.score >= 60 ? "#B45309" : "#991B1B" }}>
              Score: {listing.buildReview.score}/100
            </div>
            {listing.buildReview.issues.length === 0 && listing.buildReview.suggestions.length === 0 && (
              <div style={{ fontSize: 11, color: G[500], marginTop: 4 }}>No issues found.</div>
            )}
            {listing.buildReview.issues.map((i, idx) => (
              <div key={idx} style={{ fontSize: 11, color: i.severity === "high" ? "#991B1B" : "#B45309", marginTop: 4 }}>• {i.message}</div>
            ))}
            {listing.buildReview.suggestions.map((sg, idx) => (
              <div key={idx} style={{ fontSize: 11, color: G[600], marginTop: 4 }}>◦ {sg.message}</div>
            ))}
          </div>
        )}
      </div>

      {/* Factory wire B: hand this build to Content Studio as a prefilled social-post draft. */}
      <div style={{ marginBottom: 14 }}>
        <button
          onClick={() => {
            const params = new URLSearchParams({
              prefill: "1",
              title: listing.title,
              destination: listing.market,
              type: "itinerary",
            });
            window.location.assign(`/expert/content-studio?${params.toString()}`);
          }}
          data-testid="button-create-social-post"
          style={{
            width: "100%", padding: "7px", borderRadius: 8, border: `1px solid ${G[200]}`,
            background: "white", fontSize: 12, fontWeight: 600, color: G[600], cursor: "pointer",
          }}
        >
          Create social post from this trip
        </button>
      </div>

      {/* Author's take — resolved from the fee band, never computed here (§8). */}
      <div style={{ borderTop: `1px solid ${G[200]}`, paddingTop: 12 }}>
        <span style={label}>Your share</span>
        {earningsLoading ? (
          <Skeleton className="h-16 rounded-lg" />
        ) : !earnings?.available ? (
          <div data-testid="text-earnings-unavailable" style={{ fontSize: 11.5, color: G[500], background: G[50], borderRadius: 8, padding: "8px 10px", lineHeight: 1.5 }}>
            The revenue split isn't configured yet, so we can't show your share. Nothing is wrong with your
            listing — an admin needs to activate the Ready-Made Trip fee band.
          </div>
        ) : (
          <div style={{ background: G[50], borderRadius: 9, padding: "9px 11px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: G[600], marginBottom: 4 }}>
              <span>Traveler pays</span>
              <span data-testid="text-earnings-price" style={{ fontWeight: 600, color: G[900] }}>{money(earnings.priceCents)}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: G[600], marginBottom: 4 }}>
              <span>Platform fee ({Math.round((earnings.platformFeeRate ?? 0) * 100)}%)</span>
              <span data-testid="text-earnings-fee">−{money(earnings.platformFeeCents)}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, fontWeight: 800, color: G[900], borderTop: `1px solid ${G[200]}`, paddingTop: 5 }}>
              <span>You keep</span>
              <span data-testid="text-earnings-expert">{money(earnings.expertEarningsCents)}</span>
            </div>
            {earnings.priceCents === null && (
              <div style={{ fontSize: 10.5, color: G[400], marginTop: 5 }}>Set a price to see the amounts.</div>
            )}
            {listing.pricingMode === "per_traveler" && (
              <div style={{ fontSize: 10.5, color: G[400], marginTop: 5 }}>Per traveler — a party of four pays four times this.</div>
            )}
          </div>
        )}
      </div>

    </div>
  );
}

/**
 * L2-5: the persistent checklist. Two groups — what stops a submit, and what is worth a look but
 * never stops one. Lines are the server's words; a line with something to show offers "Show".
 * A failed read says so and shows no list (§13 — never an empty list presented as "all clear").
 */
function ReadinessChecklist({
  readiness, failed, onJump,
}: {
  readiness: ReadinessResponse | undefined;
  failed: boolean;
  onJump: (line: ReadinessLine) => void;
}) {
  if (failed) {
    return (
      <div data-testid="readiness-unavailable" style={{ fontSize: 11, color: G[500], marginBottom: 8 }}>
        Couldn't load the checklist. Submitting still checks everything.
      </div>
    );
  }
  if (!readiness) {
    return <div data-testid="readiness-loading" style={{ fontSize: 11, color: G[400], marginBottom: 8 }}>Checking your build…</div>;
  }
  const row = (line: ReadinessLine, i: number, tone: "block" | "advise") => {
    const jumpable = readinessLineTargets(line).length > 0;
    return (
      <div
        key={`${line.requirement}-${i}`}
        data-testid={`readiness-${tone === "block" ? "blocking" : "advisory"}-${line.requirement}`}
        style={{ display: "flex", alignItems: "flex-start", gap: 6, fontSize: 11.5, lineHeight: 1.45, color: tone === "block" ? "#991B1B" : G[600], padding: "3px 0" }}
      >
        <span aria-hidden style={{ flexShrink: 0 }}>{tone === "block" ? "•" : "◦"}</span>
        <span style={{ flex: 1, minWidth: 0 }}>{line.message}</span>
        {jumpable && (
          <button
            onClick={() => onJump(line)}
            data-testid={`button-readiness-jump-${line.requirement}`}
            style={{ flexShrink: 0, background: "none", border: `1px solid ${G[300]}`, borderRadius: 6, padding: "1px 7px", fontSize: 10.5, fontWeight: 600, color: G[700], cursor: "pointer" }}
          >
            Show
          </button>
        )}
      </div>
    );
  };
  return (
    <div data-testid="readiness-checklist" style={{ marginBottom: 10 }}>
      {readiness.blocking.length > 0 ? (
        <div data-testid="readiness-blocking" style={{ background: "#FEF2F2", borderRadius: 8, padding: "7px 9px", marginBottom: 6 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: "#991B1B", marginBottom: 2 }}>{STANDARD_COPY.fixHeading}</div>
          {readiness.blocking.map((l, i) => row(l, i, "block"))}
        </div>
      ) : (
        <div data-testid="readiness-ready" style={{ fontSize: 11.5, fontWeight: 600, color: "#15803D", marginBottom: 6, display: "flex", alignItems: "center", gap: 5 }}>
          <Check style={{ width: 12, height: 12 }} /> {STANDARD_COPY.allClear}
        </div>
      )}
      {readiness.advisory.length > 0 && (
        <div data-testid="readiness-advisory" style={{ background: G[50], borderRadius: 8, padding: "7px 9px" }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: G[600], marginBottom: 2 }}>{STANDARD_COPY.worthChecking}</div>
          {readiness.advisory.map((l, i) => row(l, i, "advise"))}
        </div>
      )}
      <div style={{ fontSize: 10.5, color: G[500], marginTop: 6 }} data-testid="text-readiness-same-check">{STANDARD_COPY.sameCheck}</div>
    </div>
  );
}
