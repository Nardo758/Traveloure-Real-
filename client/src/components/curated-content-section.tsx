// P1-8: the brand cover, named once.
import { BRAND_OG_IMAGE_PATH } from "@shared/share-brand";
import { announceTripAdd, runGuestAdd } from "@/lib/plan-add-runner";
import { savedRefKey as addRefKey } from "@/lib/saved-refs";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { useSignupMode } from "@/lib/signup-mode";
import { GUEST_PLAN_COPY } from "@shared/guest-plan-copy";
import { guestSaveErrorMessage, guestSavedMessage, saveToGuestPlan } from "@/lib/waitlist-guest-plan";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  MapPin,
  Star,
  Clock,
  Plus,
  ShoppingCart,
  Loader2,
  Sparkles,
  Package,
} from "lucide-react";
import { motion } from "framer-motion";
import { ADDED_TO_PLAN_TITLE } from "@/lib/plan-vocabulary";
import { PLAN_ACTIONS_COPY } from "@/lib/plan-actions";
import { cn } from "@/lib/utils";
import { PlanActions } from "@/components/plan/PlanActions";
import { refreshSavedRefs, savedRefKey } from "@/lib/saved-refs";
import { buttonVariants } from "@/components/ui/button";
import { buildDiscoverAddBody } from "@/lib/discover-add-body";

interface CuratedItem {
  id: string;
  sourceId: string;
  type: "affiliate" | "curated";
  contentCategory: string;
  title: string;
  description: string;
  cover_image: string | null;
  price: string | null;
  price_display: string | null;
  affiliate_url: string | null;
  source: string;
  // Item ⑤: platform-vs-external grouping. origin = "platform" | "affiliate" | "sourced";
  // originLabel is the traveler disclosure ("" for platform, "Paid partner" for affiliate).
  origin?: "platform" | "affiliate" | "sourced";
  originLabel?: string;
  bookingType?: "in_platform_bookable" | "affiliate_bookable" | "informational" | null;
  rating: number | null;
  city: string | null;
  country: string | null;
  duration: string | null;
  highlights: string[];
  metadata: Record<string, any>;
  tracking: {
    productId: string | null;
    partnerId: string | null;
    isAffiliateTracked: boolean;
  };
}

/** CAP-2 Phase 3: a curated item's saved-ref key — its partner product (`affiliate_product`), or null when it names none. */
function curatedRefKey(item: Pick<CuratedItem, "tracking">): string | null {
  const id = typeof item.tracking?.productId === "string" ? item.tracking.productId.trim() : "";
  return savedRefKey(id ? { kind: "affiliate_product", source_id: id } : null);
}

interface CuratedContentResponse {
  items: CuratedItem[];
  total: number;
}

interface Trip {
  id: string;
  title: string;
  destination: string;
  startDate: string;
  endDate: string;
  status: string;
}

interface CuratedContentSectionProps {
  destination: string;
  tab?: string;
  surface?: string;
  className?: string;
  label?: string;
}

function AddToTripDialog({
  item,
  open,
  onOpenChange,
}: {
  item: CuratedItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { toast } = useToast();

  const { data: trips, isLoading: tripsLoading } = useQuery<Trip[]>({
    queryKey: ["/api/trips"],
    enabled: open,
  });

  const addItemMutation = useMutation({
    mutationFn: async (tripId: string) => {
      if (!item) return;
      return apiRequest(
        "POST",
        `/api/trips/${tripId}/itinerary-items`,
        buildDiscoverAddBody(item, tripId),
      );
    },
    onSuccess: async (res, tripId) => {
      // R4b-3: the row is confirmed — refresh the plan reads "Added ✓" is drawn from.
      void refreshSavedRefs(queryClient);
      queryClient.invalidateQueries({ queryKey: ["/api/trips", tripId, "itinerary-items"] });
      // Cut-list #1 slice C: the one add toast — "Added to Day {n}." with Undo and Change day.
      const row = res ? await (res as Response).json().catch(() => null) : null;
      if (row?.id) announceTripAdd(tripId, row);
      else
        toast({
          title: ADDED_TO_PLAN_TITLE,
          description: `"${item?.title}" has been added to your itinerary.`,
        });
      onOpenChange(false);
    },
    onError: () => {
      toast({
        title: "Failed to add",
        description: "Could not add this item to your trip. Please try again.",
        variant: "destructive",
      });
    },
  });

  // §13: trips.status is a dead write-once field (born draft/planning, never advanced to
  // completed/cancelled) — filtering on it here never actually excluded a finished trip.
  // "Still addable" is derived from the trip's own dates instead, mirroring the convention
  // every traveler-facing renderer uses (client/src/pages/my-trips.tsx: a trip is live/
  // upcoming while its endDate has not yet passed). See docs/briefs/L3-trips-status-brief.md.
  const activeTrips = trips?.filter(t => new Date(t.endDate) >= new Date()) || [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="dialog-add-to-trip">
        <DialogHeader>
          <DialogTitle>Add to a Trip</DialogTitle>
          <DialogDescription>
            Choose which trip to add "{item?.title}" to.
          </DialogDescription>
        </DialogHeader>
        {tripsLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-16 rounded-lg bg-muted animate-pulse" />
            ))}
          </div>
        ) : activeTrips.length === 0 ? (
          <div className="text-center py-8">
            <Package className="w-10 h-10 mx-auto text-muted-foreground mb-3" />
            <p className="text-sm text-muted-foreground">No active trips found.</p>
            <p className="text-xs text-muted-foreground mt-1">Create a trip first to add items.</p>
          </div>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {activeTrips.map(trip => (
              <button
                key={trip.id}
                className="w-full text-left p-3 rounded-lg border hover:border-primary hover:bg-primary/5 transition-colors"
                onClick={() => addItemMutation.mutate(trip.id)}
                disabled={addItemMutation.isPending}
                data-testid={`button-select-trip-${trip.id}`}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium text-sm">{trip.title || "Untitled Trip"}</p>
                    <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                      <MapPin className="w-3 h-3" />
                      {trip.destination}
                    </p>
                  </div>
                  {addItemMutation.isPending ? (
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                  ) : (
                    <Plus className="w-4 h-4 text-muted-foreground" />
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// Exported for the CAP-2 Phase 3 render proof (cap2-phase3.test.tsx P7).
export function CuratedCard({
  item,
  onAddToTrip,
}: {
  item: CuratedItem;
  onAddToTrip: (item: CuratedItem) => void;
}) {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const isAffiliate = !!item.affiliate_url;
  // PLAN-2 lane 1 (A-5): a waitlist guest's save writes the guest plan through CAP-2. Before this it
  // opened the owner-trip picker and ended at "No active trips found." — an offer that could not work.
  const { user } = useAuth();
  const { mode } = useSignupMode();
  const guestWaitlist = mode === "waitlist" && !user;
  const [guestSaving, setGuestSaving] = useState(false);
  const guestRef = (() => {
    const key = curatedRefKey(item);
    const [kind, id] = key ? key.split(":") : [];
    const city = (item.city ?? "").trim();
    return kind === "affiliate_product" && id && city ? { kind: "affiliate_product" as const, source_id: id, city } : null;
  })();
  const saveForGuest = async () => {
    if (!guestRef || guestSaving) {
      toast({ variant: "destructive", title: GUEST_PLAN_COPY.saveFailed });
      return;
    }
    setGuestSaving(true);
    try {
      // Cut-list #1 slice C: the one add runner — "Added to Day {n}." with Undo / Change day, or Retry.
      const ref = guestRef;
      await runGuestAdd({ key: addRefKey(ref), ref, city: guestRef.city, chosenDate: null });
    } finally {
      setGuestSaving(false);
    }
  };

  // Unified affiliate redirect — always routes through platform intermediary for ALL affiliate items.
  // Server resolves the authoritative URL and records an affiliate_clicks row before returning it.
  const affiliateRedirectMutation = useMutation({
    mutationFn: async (): Promise<{ url: string }> => {
      const res = await apiRequest("POST", "/api/content/affiliate-redirect", {
        itemId: item.sourceId,
        itemType: item.type,
      });
      return res.json();
    },
  });

  const handleBookViaTraveloure = async () => {
    toast({
      title: "Opening booking page…",
      description: "You're being redirected to our partner's site to complete your booking.",
      duration: 3000,
    });
    try {
      const data = await affiliateRedirectMutation.mutateAsync();
      if (data?.url) {
        window.open(data.url, "_blank", "noopener,noreferrer");
      }
    } catch {
      // §16 (G8): NO untracked raw-outbound fallback. The old fallback opened item.affiliate_url
      // directly when the tracked redirect failed, bypassing the affiliate_clicks record. Fail
      // visibly instead of leaking an untracked off-site booking.
      toast({
        title: "Couldn't open booking",
        description: "Please try again in a moment.",
        variant: "destructive",
        duration: 3000,
      });
    }
  };

  // §13/MONEY_MAP F-1: /api/content/checkout is gated off server-side (501,
  // code "content_checkout_unavailable") — no fulfillment path exists for a curated-item
  // purchase yet. This mutation is kept for when that leg lands, but onError surfaces the
  // server's honest message rather than a generic failure.
  const stripeCheckoutMutation = useMutation({
    mutationFn: async () => {
      // Only send itemId + itemType — price/title/currency resolved server-side
      const res = await apiRequest("POST", "/api/content/checkout", {
        itemId: item.sourceId,
        itemType: item.type,
      });
      return res.json();
    },
    onSuccess: (data: { url?: string }) => {
      if (data.url) {
        window.location.href = data.url;
      } else {
        toast({ title: "Checkout unavailable", description: `Could not open checkout. Try ${PLAN_ACTIONS_COPY.saveToPlan} instead.`, variant: "destructive" });
      }
    },
    onError: (err: unknown) => {
      const message =
        err instanceof Error && err.message.includes("content_checkout_unavailable")
          ? "Checkout for curated content isn't available yet."
          : "Unable to start checkout. Please sign in or try again.";
      toast({
        title: "Checkout unavailable",
        description: message,
        variant: "destructive",
      });
    },
  });

  // Non-affiliate curated items with a price have NO fulfillment path today (F-1) — the "Book
  // Now" button would only lead to the 501 above. Rather than let a traveler click into that
  // dead end, this case is surfaced as a disabled, honestly-labeled control below.
  const isCuratedCheckoutUnavailable = !isAffiliate && !!item.price && parseFloat(item.price) > 0;

  const handleBookNow = () => {
    if (isAffiliate) {
      handleBookViaTraveloure();
    } else if (isCuratedCheckoutUnavailable) {
      // Do not fabricate an alternative flow — this path has no working checkout yet.
      toast({
        title: "Checkout unavailable",
        description: "Checkout for curated content isn't available yet.",
        variant: "destructive",
      });
    } else {
      // No price available → navigate to experience planner with destination
      const dest = item.city || item.country || "";
      const planUrl = `/experiences/travel/new${dest ? `?destination=${encodeURIComponent(dest)}` : ""}`;
      toast({
        title: "Opening trip planner…",
        description: `Plan your trip to ${dest || "this destination"}.`,
        duration: 2500,
      });
      navigate(planUrl);
    }
  };

  // P1-8: was a seeded stock-generator URL, so a curated card with no image of its own showed a
  // photo of nowhere under a real destination's name. The brand cover is the one fallback
  // (shared/share-brand.ts).
  const fallbackImage = BRAND_OG_IMAGE_PATH;

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      className="group"
    >
      <Card className="overflow-hidden h-full flex flex-col hover:shadow-md transition-shadow" data-testid={`card-curated-${item.id}`}>
        <div className="relative h-44 overflow-hidden flex-shrink-0">
          <img
            src={item.cover_image || fallbackImage}
            alt={item.title}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
            onError={e => { (e.target as HTMLImageElement).src = fallbackImage; }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent" />
          <div className="absolute top-2 left-2 flex items-center gap-1.5 flex-wrap">
            <Badge className="bg-primary text-white border-0 text-[10px] px-2 py-0.5">
              <Sparkles className="w-2.5 h-2.5 mr-1" />
              Curated
            </Badge>
            {isAffiliate && (
              <Badge className="bg-white/90 text-gray-700 border-0 text-[10px] px-2 py-0.5">
                via Partner
              </Badge>
            )}
          </div>
          {item.rating && (
            <div className="absolute top-2 right-2 bg-white/90 rounded-md px-1.5 py-0.5 flex items-center gap-1">
              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
              <span className="text-xs font-semibold text-gray-800">{item.rating.toFixed(1)}</span>
            </div>
          )}
          {(item.city || item.country) && (
            <div className="absolute bottom-2 left-2 flex items-center gap-1 text-white text-xs">
              <MapPin className="w-3 h-3" />
              <span>{item.city || item.country}</span>
            </div>
          )}
        </div>

        <CardContent className="p-3 flex flex-col flex-1">
          <h4 className="font-semibold text-sm line-clamp-2 mb-1" data-testid={`text-curated-title-${item.id}`}>
            {item.title}
          </h4>
          {item.source && (
            <p className="text-[10px] text-muted-foreground/70 mb-1 uppercase tracking-wide" data-testid={`text-curated-source-${item.id}`}>
              {item.source}
            </p>
          )}
          {item.description && (
            <p className="text-xs text-muted-foreground line-clamp-2 mb-2">{item.description}</p>
          )}

          <div className="flex items-center gap-2 flex-wrap mb-3">
            {item.duration && (
              <span className="text-xs text-muted-foreground flex items-center gap-1">
                <Clock className="w-3 h-3" />
                {item.duration}
              </span>
            )}
            {item.price_display && (
              <span className="text-sm font-bold text-foreground ml-auto">
                {item.price_display}
              </span>
            )}
          </div>

          <div className="flex gap-2 mt-auto">
            {/* CAP-2 Phase 3: PlanActions. Save names the item's partner product (its only row of ours) — an item
                with none is not placeable and offers no save. Book: a partner item is "Book on partner" (the tracked
                redirect); an item with a checkout is "Book"; an item with no checkout draws nothing. */}
            <PlanActions
              site="curated"
              city={item.city}
              order={["save", "book"]}
              save={{
                placeable: guestWaitlist ? !!guestRef : !!curatedRefKey(item),
                savedKey: guestWaitlist ? null : curatedRefKey(item),
                testId: `button-add-trip-${item.id}`,
                className: cn(buttonVariants({ size: "sm", variant: "outline" }), "flex-1 text-xs h-8"),
                icon: <Plus className="w-3 h-3 mr-1" />,
                disabled: guestSaving,
                onClick: () => (guestWaitlist ? void saveForGuest() : onAddToTrip(item)),
              }}
              book={
                isAffiliate
                  ? {
                      variant: "partner",
                      onClick: handleBookViaTraveloure,
                      disabled: affiliateRedirectMutation.isPending,
                      testId: `button-book-via-traveloure-${item.id}`,
                      className: cn(buttonVariants({ size: "sm" }), "flex-1 text-xs h-8 bg-primary hover:bg-primary/90"),
                      icon: affiliateRedirectMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : null,
                    }
                  : isCuratedCheckoutUnavailable
                    ? null
                    : {
                        variant: "instant",
                        onClick: handleBookNow,
                        disabled: stripeCheckoutMutation.isPending,
                        testId: `button-book-now-${item.id}`,
                        className: cn(buttonVariants({ size: "sm" }), "flex-1 text-xs h-8"),
                        icon: stripeCheckoutMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <ShoppingCart className="w-3 h-3 mr-1" />,
                      }
              }
            />
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}

export function CuratedContentSection({
  destination,
  tab,
  surface,
  className = "",
  label = "Curated Experiences",
}: CuratedContentSectionProps) {
  const { user } = useAuth();
  const [addToTripItem, setAddToTripItem] = useState<CuratedItem | null>(null);
  const [addToTripOpen, setAddToTripOpen] = useState(false);

  const params = new URLSearchParams({ destination });
  if (tab) params.set("tab", tab);
  if (surface) params.set("surface", surface);

  const { data, isLoading } = useQuery<CuratedContentResponse>({
    queryKey: ["/api/content/discover", destination, tab, surface],
    queryFn: async () => {
      const res = await fetch(`/api/content/discover?${params.toString()}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch curated content");
      return res.json();
    },
    enabled: !!destination,
    staleTime: 5 * 60 * 1000,
  });

  const items = data?.items || [];

  if (isLoading) {
    return (
      <div className={`mb-6 ${className}`}>
        <div className="flex items-center gap-2 mb-3">
          <Sparkles className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-semibold">{label}</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-64 rounded-xl bg-muted animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (!destination || items.length === 0) return null;

  const handleAddToTrip = (item: CuratedItem) => {
    if (!user) return;
    setAddToTripItem(item);
    setAddToTripOpen(true);
  };

  // Item ⑤: group platform-generated content vs paid partners. An item is "external" when its
  // origin is affiliate (or, defensively, when it carries an affiliate_url); everything else is
  // platform-originated. Two clearly-labelled sections rather than one undifferentiated grid.
  const isExternal = (item: CuratedItem) => item.origin === "affiliate" || !!item.affiliate_url;
  const platformItems = items.filter(i => !isExternal(i));
  const partnerItems = items.filter(isExternal);

  const grid = (list: CuratedItem[]) => (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {list.map(item => (
        <CuratedCard key={item.id} item={item} onAddToTrip={handleAddToTrip} />
      ))}
    </div>
  );

  return (
    <div className={`mb-6 ${className}`} data-testid="section-curated-content">
      <div className="flex items-center gap-2 mb-3">
        <Sparkles className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold text-foreground">{label}</h3>
        <Badge className="text-[10px] bg-primary/10 text-primary border-primary/20 hover:bg-primary/10 ml-1">
          {items.length} available
        </Badge>
        <span className="text-xs text-muted-foreground">in {destination}</span>
      </div>

      {platformItems.length > 0 && (
        <div className="mb-5" data-testid="curated-group-platform">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
            From Traveloure
          </div>
          {grid(platformItems)}
        </div>
      )}

      {partnerItems.length > 0 && (
        <div data-testid="curated-group-partner">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Paid partners
            </span>
            <Badge variant="outline" className="text-[9px] text-muted-foreground border-muted-foreground/30">
              Paid partner
            </Badge>
          </div>
          {grid(partnerItems)}
        </div>
      )}

      <AddToTripDialog
        item={addToTripItem}
        open={addToTripOpen}
        onOpenChange={setAddToTripOpen}
      />
    </div>
  );
}
