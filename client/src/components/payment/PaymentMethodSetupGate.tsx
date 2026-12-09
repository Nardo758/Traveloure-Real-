/**
 * PaymentMethodSetupGate — the signed-in payment-method step
 * (ledger `2026-10-21-signup-payment-step`, amended by
 * `2026-10-22-card-gate-skippable`).
 *
 * Reuses AddCardDialog (the one SetupIntent rail). It is not a third mount of
 * SavePaymentMethodPrompt. Password sign-up and social sign-in both reach it
 * because both end in a session; the password form itself stays free of Stripe.
 *
 * Every account gets the same dismissible prompt. "Not now" hides it until the
 * next sign-in. `available: false` renders nothing, so a failed list read is
 * not a prompt. An account still held for email confirmation does not see this
 * step: verify comes first (S-09), and this overlay would cover that screen.
 *
 * Supply routes and supply accounts skip it (`supplyPaymentGateSkipped`).
 * That includes `/earn` and the sign-in return to `/become-expert?type=local_expert`.
 */
import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { AddCardDialog } from "@/components/payment/AddCardDialog";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { useSavedPayment } from "@/hooks/use-saved-payment";
import { emailVerificationHoldRequired } from "@/lib/email-verification-hold";
import {
  ADD_PAYMENT_METHOD_BUTTON,
  PAYMENT_METHOD_OFFER,
  PAYMENT_METHOD_PROMPT_DISMISS,
  paymentMethodSetupMode,
  readPaymentMethodPromptDismissed,
  supplyPaymentGateSkipped,
  writePaymentMethodPromptDismissed,
} from "@/lib/payment-method-setup";

export type PaymentMethodGatePlacement = "band" | "fixed";

export function PaymentMethodSetupGate({
  placement = "fixed",
  tone = "site",
}: {
  placement?: PaymentMethodGatePlacement;
  tone?: "planner" | "site";
} = {}) {
  const [location] = useLocation();
  const { user, isLoading: userLoading, isAuthenticated } = useAuth();
  const termsPending = !!user && (!user.termsAcceptedAt || !user.privacyAcceptedAt);
  const supplySkipped = supplyPaymentGateSkipped({
    pathname: location,
    role: user?.role,
    signupSource: user?.signupSource,
  });
  const ask = isAuthenticated && !userLoading && !termsPending && !emailVerificationHoldRequired(user) && !supplySkipped;
  const { available, methods, isLoading } = useSavedPayment(ask);
  const [dismissed, setDismissed] = useState(() => readPaymentMethodPromptDismissed());

  const mode = paymentMethodSetupMode({
    signedIn: ask,
    termsPending: false,
    available,
    isLoading,
    methodCount: methods.length,
    dismissedThisSession: dismissed,
    pathname: location,
    role: user?.role,
    signupSource: user?.signupSource,
  });

  if (mode !== "prompt") return null;
  return <PaymentMethodPromptBar
    placement={placement}
    tone={tone}
    onDismiss={() => {
      writePaymentMethodPromptDismissed();
      setDismissed(true);
    }}
  />;
}

/** The CSS variable the bar publishes its height on; the dashboard sidebar's footer pads by it (N-4). */
export const PAYMENT_PROMPT_OFFSET_VAR = "--payment-prompt-offset";

function PaymentMethodPromptBar({
  placement,
  tone,
  onDismiss,
}: {
  placement: PaymentMethodGatePlacement;
  tone: "planner" | "site";
  onDismiss: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const band = placement === "band";
  useEffect(() => {
    if (band) return;
    const el = ref.current;
    const root = typeof document !== "undefined" ? document.documentElement : null;
    if (!el || !root) return;
    const body = document.body;
    const previousPadding = body.style.paddingBottom;
    const publish = () => {
      const height = el.offsetHeight;
      root.style.setProperty(PAYMENT_PROMPT_OFFSET_VAR, `${height}px`);
      // The fixed bar's own height is reserved at the end of the page.
      body.style.paddingBottom = `${height}px`;
    };
    publish();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(publish) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.style.removeProperty(PAYMENT_PROMPT_OFFSET_VAR);
      body.style.paddingBottom = previousPadding;
    };
  }, [band]);

  if (band) {
    const colors =
      tone === "planner"
        ? { background: "var(--r3-board-fill)", border: "var(--r3-board-line)", ink: "var(--r3-board-ink)" }
        : { background: "var(--earn-chip)", border: "var(--earn-border)", ink: "var(--earn-ink)" };
    return (
      <div
        ref={ref}
        className="w-full border-y"
        style={{ background: colors.background, borderColor: colors.border }}
        data-testid="payment-method-setup-prompt"
        data-placement="band"
        role="region"
        aria-label={PAYMENT_METHOD_OFFER}
      >
        <div className="mx-auto flex max-w-[1152px] flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-3 sm:py-2">
          <p className="text-[13px] leading-5" style={{ color: colors.ink }} data-testid="text-payment-method-setup-prompt">
            {PAYMENT_METHOD_OFFER}
          </p>
          <div className="flex w-full items-stretch gap-2 sm:w-auto sm:items-center">
            <div className="min-w-0 flex-1 [&>button]:h-11 [&>button]:w-full sm:flex-none sm:[&>button]:h-8 sm:[&>button]:w-auto">
              <AddCardDialog triggerLabel={ADD_PAYMENT_METHOD_BUTTON} />
            </div>
            <Button
              type="button"
              variant="ghost"
              onClick={onDismiss}
              className="h-11 shrink-0 px-3 sm:h-8"
              data-testid="button-dismiss-payment-method-setup"
            >
              {PAYMENT_METHOD_PROMPT_DISMISS}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={ref}
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-background px-4 py-3 shadow-lg"
      data-testid="payment-method-setup-prompt"
      data-placement="fixed"
      role="region"
      aria-label={PAYMENT_METHOD_OFFER}
    >
      <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm text-foreground" data-testid="text-payment-method-setup-prompt">
          {PAYMENT_METHOD_OFFER}
        </p>
        <AddCardDialog triggerLabel={ADD_PAYMENT_METHOD_BUTTON} />
        <Button
          type="button"
          variant="ghost"
          onClick={onDismiss}
          data-testid="button-dismiss-payment-method-setup"
        >
          {PAYMENT_METHOD_PROMPT_DISMISS}
        </Button>
      </div>
    </div>
  );
}
