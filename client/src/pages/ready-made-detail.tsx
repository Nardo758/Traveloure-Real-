/**
 * /ready-made/:id, the Ready Made Trip's store page (Dec 10 2026: the ready-made card, mounted live).
 *
 * The page is the ONE ready-made card (`ReadyMadeDetails`, board 5 F: a page, never a modal). The route in App.tsx
 * wraps it in the shared public layout (the header and footer every public page has). Under the card sit the notes the store page has always carried: what stays private before purchase, what
 * the approval snapshot says you can book, and that the price buys the plan and nothing else.
 *
 * THE BUY FLOW IS THE PREVIOUS PAGE'S, MOVED AND NOT CHANGED: Book runs POST /api/ready-made/:id/purchase (202 opens
 * the shared StripeCheckout, 409 with a clone goes straight to that plan, anything else is "Purchase unavailable"),
 * then POST /purchase/confirm, the one "a plan was born" refresh, and the server's own redirect to
 * /plans/{cloneTripId}. A signed-out press gets the same sign-in toast. An author's unapproved listing is the same
 * page flagged Preview with buying disabled. In waitlist mode the buy control is the launch market's waitlist link.
 *
 * A ready-made purchase and a service booking are never mixed in one checkout (D-3, ledger
 * `2026-09-15-d3-readymade-separate-checkout`): this price is the plan's own PaymentIntent, and every bookable thing
 * the plan recommends is bought separately at its own listing price. The notes say so.
 *
 * No day outline on this page (owner, Dec 10: not now): stop names stay private until the trip is the buyer's.
 */
import { lazy, Suspense, useState } from "react";
import { useParams, useLocation, Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ReadyMadeDetails } from "@/components/details/ReadyMadeDetails";
import type { DetailsBookAction } from "@/components/details/DetailsActions";
import type { ReadyMadeHeroCredit, ReadyMadeTransport } from "@shared/ready-made-extras";
import { useBookingActionsShown, useSignupMode } from "@/lib/signup-mode";
import { queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { readyMadeCheckoutHeading } from "@/lib/checkout-headings";
import { StorefrontLink } from "@/components/marketplace/storefront-link";
import { PlanEntryCta } from "@/components/planning/plan-entry-cta";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { ITEM_KINDS, itemKindChip } from "@shared/item-kind";
import { refreshPlanLists } from "@/lib/plan-lists";
import { startReadyMadePurchase } from "@/lib/ready-made-purchase";
import { getAcquisitionRef } from "@/lib/acquisition";
import { arrivalRef, readyMadeWaitlistLabel, readyMadeWaitlistHref, type SignupModeRead } from "@/lib/ready-made-waitlist";
import { CheckCircle2, ConciergeBell, FileText, Loader2, LockKeyhole, Pencil, UserRound, Wallet } from "lucide-react";

// The shared checkout, loaded when the buyer opens it (it reads the Stripe key when its module loads).
const StripeCheckout = lazy(() => import("@/components/booking/StripeCheckout"));

interface DetailListing {
  id: string;
  title: string;
  planType: string | null;
  planTypeCustom: string | null;
  market: string;
  durationDays: number;
  bestSeason: string | null;
  pricingMode: "fixed" | "per_traveler";
  priceCents: number | null;
  heroImageUrl: string | null;
  heroImageMeta: { photographer?: string; profileUrl?: string } | null;
  /** Present only when stored: the hero photo's credit fields, the transport line and the Good to know list. */
  heroImageCredit?: ReadyMadeHeroCredit | null;
  transport?: ReadyMadeTransport | null;
  goodToKnow?: string[] | null;
  dayOutline?: { dayNumber: number; title: string }[];
  badge: string | null;
  insideCounts: {
    days?: number;
    items?: number;
    byType?: Record<string, number>;
    /**
     * D-4 (ledger `2026-09-15-d4-item-kind-contract`): the approval-time count of the build's items BY KIND. Absent on
     * every listing approved before that lane, and an absent snapshot is rendered as nothing, never as zeros.
     */
    byKind?: Record<string, number>;
  } | null;
  authorName: string;
  /** The author's storefront handle. Null when unclaimed, and then no link is rendered. */
  authorHandle: string | null;
  section: "trips_by_locals" | "advisor";
}

/** The photo credit the card needs: the stored credit fields first, else the Unsplash photographer the row names. */
function heroCreditFor(listing: DetailListing): { credit: ReadyMadeHeroCredit | null; display: string | null } {
  if (listing.heroImageCredit) return { credit: listing.heroImageCredit, display: null };
  const photographer = (listing.heroImageMeta?.photographer ?? "").trim();
  if (!photographer) return { credit: null, display: null };
  return {
    credit: { author: photographer, authorUrl: null, licence: "Unsplash License", licenceUrl: null, source: "Unsplash", sourceUrl: listing.heroImageMeta?.profileUrl ?? null },
    display: `Photo by ${photographer} on Unsplash`,
  };
}

export default function ReadyMadeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const { user } = useAuth();
  const [paymentIntent, setPaymentIntent] = useState<{ clientSecret: string; paymentIntentId: string; amount: number } | null>(null);
  const [confirming, setConfirming] = useState(false);

  const { data, isLoading, error } = useQuery<{ listing: DetailListing; preview: boolean }>({
    queryKey: [`/api/ready-made/${id}`],
    retry: false,
  });
  const listing = data?.listing;
  const isPreview = data?.preview === true;
  // LW-1d: while traveler sign-up is waitlist-only, the buy control becomes the launch market's waitlist, carrying
  // only the raw code the visitor arrived with (the server decides any credit). Unread mode means buy as usual.
  const signupMode = useSignupMode().data as SignupModeRead | undefined;
  // Lane 2 (A-3): in waitlist mode the purchase lines are hidden. The plan's own content stays.
  const purchaseCopyShown = useBookingActionsShown();
  const waitlistHref = isPreview
    ? null
    : readyMadeWaitlistHref(signupMode, arrivalRef(typeof window !== "undefined" ? window.location.search : "", getAcquisitionRef()));

  // The purchase start is the previous page's, moved into one function a test can drive.
  const startPurchase = () =>
    startReadyMadePurchase({
      id: id!,
      signedIn: !!user,
      listingPriceCents: listing?.priceCents,
      fetch: (url, init) => fetch(url, init),
      toast,
      navigate,
      openCheckout: setPaymentIntent,
    });

  const handleStripeSuccess = async (paymentIntentId: string) => {
    setConfirming(true);
    try {
      const res = await fetch(`/api/ready-made/${id}/purchase/confirm`, {
        method: "POST", headers: { "content-type": "application/json" }, credentials: "include",
        body: JSON.stringify({ paymentIntentId }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message ?? "Confirmation failed");
      setPaymentIntent(null);
      // RC-7: the ONE spelling of "a plan was born" (ledger `2026-09-25-rc7-new-plan-visible`).
      void refreshPlanLists(queryClient);
      toast({ title: "Trip is yours!", description: "We copied it into your plans — every day is editable." });
      if (body.redirect) navigate(body.redirect);
    } catch (e: any) {
      toast({ title: "Payment confirmed but delivery failed", description: `${e.message} — retry from this page; you will not be charged twice.`, variant: "destructive" });
    } finally {
      setConfirming(false);
    }
  };

  if (isLoading) {
    return (
      <>
        <div className="min-h-screen bg-[var(--earn-ground)]">
          <div className="mx-auto w-full max-w-[792px] space-y-4 px-4 py-10" data-testid="rm-loading">
            <Skeleton className="h-[320px] w-full rounded-[8px]" />
            <Skeleton className="h-10 w-2/3" />
            <Skeleton className="h-40 w-full rounded-[8px]" />
          </div>
        </div>
      </>
    );
  }
  if (error || !listing) {
    return (
      <>
        <div className="flex min-h-[60vh] items-center justify-center bg-[var(--earn-ground)]">
          <div className="mx-auto max-w-md px-6 py-16 text-center" data-testid="rm-not-found">
            <h1 className="mb-2 text-[24px] font-semibold text-foreground">Trip not found</h1>
            <p className="mb-6 text-[13px] text-muted-foreground">It may have been removed or isn't available yet.</p>
            <Button asChild>
              <Link href="/ready-made">Browse Ready Made Trips</Link>
            </Button>
          </div>
        </div>
      </>
    );
  }

  const inside = listing.insideCounts;
  // D-4: the kinds present in the approval snapshot, in the ruling's own precedence order, with absent and zero entries
  // dropped. The labels are the ONE map's, never restated.
  const kindCounts = ITEM_KINDS.map((kind) => ({ chip: itemKindChip(kind)!, n: inside?.byKind?.[kind] ?? 0 }))
    .filter((row) => row.n > 0);
  const price = listing.priceCents === null ? null : (listing.priceCents / 100).toFixed(2);
  const priceLabel = price === null ? null : `$${price}${listing.pricingMode === "per_traveler" ? " / traveler" : ""}`;
  const hero = heroCreditFor(listing);

  // Book is the previous page's buy control: the waitlist link in waitlist mode, else the purchase press, disabled on
  // an author's preview and on a listing with no price.
  const book: DetailsBookAction = waitlistHref
    ? { kind: "link", href: waitlistHref, label: readyMadeWaitlistLabel(signupMode?.launchMarketSlug) }
    : { kind: "press", live: true, label: isPreview ? "Preview only" : "Book", onPress: () => void startPurchase(), disabled: isPreview || price === null };

  // The card reads the listing's own fields. The day outline is left out on this page.
  const cardListing = {
    id: listing.id,
    title: listing.title,
    market: listing.market,
    durationDays: listing.durationDays,
    price: priceLabel,
    authorName: listing.authorName,
    heroImageUrl: listing.heroImageUrl,
    heroImageCredit: hero.credit,
    imageCreditDisplay: hero.display,
    transport: listing.transport ?? null,
    goodToKnow: listing.goodToKnow ?? null,
  };

  return (
    <>
      <div className="min-h-screen bg-[var(--earn-ground)]">
        <div className="mx-auto w-full max-w-[792px] py-6 md:px-4 md:py-10">
          {isPreview && (
            <div className="mx-4 mb-4 rounded-[8px] border border-[#f4d38b] bg-[#fff8e8] px-[14px] py-[11px] text-[12px] text-[#875d0b] md:mx-0" data-testid="banner-preview">
              <strong className="font-bold">Buyer preview</strong> — this is exactly what shoppers will see once approved. Purchasing is disabled.
            </div>
          )}

          <ReadyMadeDetails
            listing={cardListing}
            city={listing.market}
            onClose={() => navigate("/ready-made")}
            book={book}
            bookTestId={waitlistHref ? "button-rm-waitlist" : "button-buy-rm"}
          />

          {/* What the price buys, stated beside the buy control (D-2, D-3): the plan itself, one revision, and nothing
              the plan recommends. In waitlist mode the purchase lines are hidden. */}
          <section className="mx-4 mt-4 rounded-[8px] border border-[var(--earn-line,#E8E8E2)] bg-white p-5 md:mx-0" data-testid="rm-price-notes">
            <p className="text-[12px] text-muted-foreground" data-testid="text-rm-price-caption">
              For the plan itself {"\u00B7"} no recurring fee {"\u00B7"} copied into your editable trips
            </p>
            <ul className="mt-3 grid gap-[9px] text-[12px] text-[#475467]">
              <li className="flex items-center gap-2"><Pencil className="h-3.5 w-3.5 text-[#247d78]" aria-hidden="true" /> Edit every itinerary item</li>
              <li className="flex items-center gap-2"><FileText className="h-3.5 w-3.5 text-[#247d78]" aria-hidden="true" /> Keep it in your Trip Slip</li>
              {purchaseCopyShown && <li className="flex items-center gap-2"><UserRound className="h-3.5 w-3.5 text-[#247d78]" aria-hidden="true" /> 1 revision from the expert after purchase</li>}
              {purchaseCopyShown && <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-[#247d78]" aria-hidden="true" /> Pay once, keep the plan</li>}
              {purchaseCopyShown && <li className="flex items-center gap-2" data-testid="text-buy-card-separate">
                <Wallet className="h-3.5 w-3.5 text-[#a67015]" aria-hidden="true" /> Stays, tours and
                transport are booked separately, at their own price
              </li>}
            </ul>
          </section>

          {/* The store page's own notes, in its own words: what stays private, what the plan lets you book, and that
              the price buys the plan and nothing else. */}
          <section className="mx-4 mt-4 space-y-3 rounded-[8px] border border-[var(--earn-line,#E8E8E2)] bg-white p-5 md:mx-0" data-testid="rm-notes">
            <RmSectionHeading>Know what you're buying</RmSectionHeading>
            <p className="text-[13px] leading-[1.5] text-muted-foreground" data-testid="text-rm-private-stops">
              The shape and scope are public. Exact stop names, timing, and the day-by-day route
              stay private until this trip is yours.
            </p>
            <div className="flex gap-[11px] rounded-[8px] border border-dashed border-[#d0d5dd] bg-[#f8fafb] p-[14px]">
              <LockKeyhole className="h-[17px] w-[17px] shrink-0 text-[#a67015]" aria-hidden="true" />
              <div className="grid gap-[3px]">
                <strong className="text-[12px] font-semibold text-foreground">The itinerary is protected</strong>
                <span className="text-[11px] leading-[1.4] text-muted-foreground">You can preview its scope, but never its private stops before purchase.</span>
              </div>
            </div>

            {/* D-4: counted only from the approval snapshot. A listing approved before the snapshot carried byKind draws
                nothing here, and a kind with a zero count is omitted, never printed as "0". */}
            {kindCounts.length > 0 && (
              <div data-testid="inside-by-kind">
                <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.06em] text-muted-foreground">What you can book</p>
                <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {kindCounts.map(({ chip, n }) => (
                    <div key={chip.kind} className="rounded-[8px] border border-[var(--earn-line,#E8E8E2)] px-3 py-2">
                      <dd className="text-[18px] font-semibold text-foreground">{n}</dd>
                      <dt className="text-[11px] text-muted-foreground">{chip.label}</dt>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            {/* D-3: the separation, stated beside the contents. A ready-made trip and a service booking are never mixed
                in one checkout. */}
            {purchaseCopyShown && (<>
              <div className="flex items-start gap-[10px] rounded-[8px] border border-[#e4e7ec] bg-[#fdf7ef] p-[14px] text-[12px] leading-[1.45] text-[#475467]" data-testid="text-separate-bookings">
                <Wallet className="mt-0.5 h-4 w-4 shrink-0 text-[#a67015]" aria-hidden="true" />
                <p className="m-0">
                  <span className="font-semibold text-foreground">The price buys the plan.</span> Stays,
                  tours, transport and anything else it recommends are booked separately, each at its
                  own price — buying this plan books nothing.
                </p>
              </div>
              <div className="flex items-start gap-[10px] rounded-[8px] border border-[#e4e7ec] p-[14px] text-[12px] leading-[1.45] text-[#475467]">
                <Pencil className="mt-0.5 h-4 w-4 shrink-0 text-[#247d78]" aria-hidden="true" />
                <p className="m-0">
                  <span className="font-semibold text-foreground">Unlocked means fully yours.</span> After checkout, the
                  complete plan is copied to your Trip Slip. Re-date it, edit every item, and book from your own trip.
                </p>
              </div>
              <div className="flex items-start gap-[10px] rounded-[8px] bg-[#eaf7f5] px-[14px] py-[14px] text-[12px] leading-[1.45] text-[#286b68]" data-testid="text-concierge-promise">
                <ConciergeBell className="mt-0.5 h-4 w-4 shrink-0 text-[#247d78]" aria-hidden="true" />
                <p className="m-0">
                  <span className="font-semibold text-foreground">Includes 1 revision.</span> Request it
                  from your Trip Slip after purchase.
                </p>
              </div>
            </>)}

            {/* The return path to everything this expert offers. Renders nothing when the author has claimed no handle. */}
            <StorefrontLink
              handle={listing.authorHandle}
              name={listing.authorName}
              sellerNoun={listing.section === "trips_by_locals" ? "local expert" : "trip planner"}
              data-testid="link-rm-storefront"
            />

            {/* Plan entry (Locked Decision 42 D13): a traveler who likes the market but not this plan has a way on. It
                passes the market because the page holds it; a purchase still clones through its own rail. */}
            <PlanEntryCta variant="outline" className="w-full" source={{ city: listing.market }} testId="button-plan-entry-ready-made" />
          </section>
        </div>
      </div>

      <Dialog open={!!paymentIntent} onOpenChange={(open) => !open && !confirming && setPaymentIntent(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Complete your purchase</DialogTitle></DialogHeader>
          {confirming ? (
            <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Copying the trip into your plans…
            </div>
          ) : (
            paymentIntent && (
              <Suspense fallback={<div className="flex justify-center py-6"><Loader2 className="h-4 w-4 animate-spin" /></div>}>
                <StripeCheckout
                  heading={readyMadeCheckoutHeading(listing.title)}
                  paymentIntent={paymentIntent}
                  bookingIds={[]}
                  onSuccess={handleStripeSuccess}
                  onError={(e) => toast({ title: "Payment failed", description: e, variant: "destructive" })}
                  onCancel={() => setPaymentIntent(null)}
                />
              </Suspense>
            )
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function RmSectionHeading({ children }: { children: React.ReactNode }) {
  return <h2 className="text-[15px] font-semibold text-foreground">{children}</h2>;
}
