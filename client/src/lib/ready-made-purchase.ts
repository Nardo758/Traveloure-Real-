/**
 * The ready-made page's Book press, the purchase start the store page has always run, kept in one place so a test
 * can drive it: POST /api/ready-made/:id/purchase.
 *
 *   signed out            : the sign-in toast, no request
 *   409 with a clone      : already bought, go straight to that plan
 *   anything but 202      : "Purchase unavailable" with the server's own message
 *   202                   : hand the PaymentIntent to the shared checkout
 *
 * Nothing here decides a price: the amount is the server's, falling back to the listing's own stored price.
 */
export type ReadyMadePaymentIntent = { clientSecret: string; paymentIntentId: string; amount: number };

export type ReadyMadePurchaseDeps = {
  id: string;
  signedIn: boolean;
  listingPriceCents: number | null | undefined;
  fetch: (url: string, init: RequestInit) => Promise<{ status: number; json: () => Promise<any> }>;
  toast: (t: { title: string; description?: string; variant?: "destructive" }) => void;
  navigate: (to: string) => void;
  openCheckout: (intent: ReadyMadePaymentIntent) => void;
};

export async function startReadyMadePurchase(d: ReadyMadePurchaseDeps): Promise<void> {
  if (!d.signedIn) {
    d.toast({ title: "Sign in to buy this trip", description: "You need an account so the trip can be copied into your plans." });
    return;
  }
  const res = await d.fetch(`/api/ready-made/${d.id}/purchase`, {
    method: "POST", headers: { "content-type": "application/json" }, credentials: "include",
  });
  const body = await res.json().catch(() => ({}));
  if (res.status === 409 && body.purchase?.cloneTripId) {
    // Already purchased: straight to the plan (matches the confirm redirect).
    d.navigate(`/plans/${body.purchase.cloneTripId}`);
    return;
  }
  if (res.status !== 202) {
    d.toast({ title: "Purchase unavailable", description: body.message ?? "Please try again.", variant: "destructive" });
    return;
  }
  d.openCheckout({
    clientSecret: body.clientSecret,
    paymentIntentId: body.paymentIntentId,
    amount: body.listing?.priceCents ?? d.listingPriceCents ?? 0,
  });
}
