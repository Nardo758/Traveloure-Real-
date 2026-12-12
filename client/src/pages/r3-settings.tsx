/**
 * R3 U7 - Settings, its own page (board V24 v4 panel 9), and the account-deletion REQUEST.
 *
 * "Request deletion" files a request through the existing contact endpoint. It deletes nothing, never calls
 * `DELETE /api/auth/account`, never logs out and never navigates.
 */
import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Link, Redirect, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { InterestPrivacyCard } from "@/components/interests/InterestPrivacyCard";
import { INTEREST_SETTINGS_ANCHOR } from "@/lib/content-interests";
import { BOARD_CELL, BOARD_DANGER, BOARD_INK, BOARD_LINE } from "@/components/r3/tokens";
import { R3TopBar } from "@/components/r3/TopBar";
import { PaymentMethodSetupGate } from "@/components/payment/PaymentMethodSetupGate";
import { STANDALONE_PAGE_FRAME, StandalonePageTitle } from "@/components/standalone-page-frame";
import { useAuth } from "@/hooks/use-auth";
import { useTravelerHomePath } from "@/hooks/use-traveler-home";
import { travelerHomePlanId } from "@/lib/traveler-home";
import { useR3SurfaceState } from "@/lib/r3-surface";
import { r3DeletionRequestBody } from "@/lib/r3-settings";
import { apiRequest } from "@/lib/queryClient";
import { WeekendDigestCard } from "@/components/weekend-digest/WeekendDigestCard";

type ConfirmState = "ask" | "sending" | "sent" | "error";

export function R3SettingsPage() {
  const search = useSearch();
  // Bare `/settings` is the R3 page. `?surface=legacy` goes to Profile.
  const surface = useR3SurfaceState(search, "/settings");

  const { user } = useAuth();
  const { data: plans } = useQuery<Array<{ id: string; title?: string | null; startDate?: string | null; endDate?: string | null }>>({
    queryKey: ["/api/trips"],
    enabled: surface,
  });
  const homePath = useTravelerHomePath();
  const homeId = travelerHomePlanId(homePath);
  const homePlan = homeId ? (plans ?? []).find((p) => p.id === homeId) ?? { id: homeId } : null;

  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [rowDisabled, setRowDisabled] = useState(false);

  // The event details line links here (`/settings#interests`).
  useEffect(() => {
    if (!surface || typeof window === "undefined" || window.location.hash !== `#${INTEREST_SETTINGS_ANCHOR}`) return;
    document.getElementById(INTEREST_SETTINGS_ANCHOR)?.scrollIntoView?.({ block: "center" });
  }, [surface]);

  if (!surface) return <Redirect to="/profile" replace />;

  const send = async () => {
    setConfirm("sending");
    try {
      await apiRequest("POST", "/api/contact", r3DeletionRequestBody(user));
      setConfirm("sent");
      setRowDisabled(true);
    } catch {
      setConfirm("error");
    }
  };

  const cardStyle = { backgroundColor: BOARD_CELL, borderColor: BOARD_LINE } as const;

  return (
    <div data-testid="r3-settings-page" data-state="ready">
      <R3TopBar tone="site" tripId={homeId} plan={homePlan} plans={plans ?? []} />
      <PaymentMethodSetupGate placement="band" tone="site" />
      <main className={`${STANDALONE_PAGE_FRAME} max-w-[760px]`}>
        <StandalonePageTitle className="mb-4" testId="text-page-title">Settings</StandalonePageTitle>
        <div className="rounded-xl border p-4" style={cardStyle}>
          <Link href="/settings/payment-methods?surface=r3" className="flex min-h-16 items-center justify-between gap-3" data-testid="r3-settings-payment-row">
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold" style={{ color: BOARD_INK }}>
                Payment methods
              </span>
              <span className="block text-[12px] text-muted-foreground">Cards you can pay with in one tap</span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>

          <div className="border-t" style={{ borderColor: BOARD_LINE }} />

          <button
            type="button"
            disabled={rowDisabled}
            onClick={() => setConfirm("ask")}
            className="flex min-h-16 w-full items-center text-left text-[14px] font-semibold disabled:opacity-50"
            style={{ color: BOARD_DANGER }}
            data-testid="r3-settings-delete-row"
          >
            Request account deletion
          </button>
        </div>

        {/* #4: who may see the traveler's name beside an event they are interested in. */}
        <InterestPrivacyCard />

        {/* #7: the weekend digest. Its own switch, separate from the plan reminder emails. */}
        <div className="mt-4">
          <WeekendDigestCard />
        </div>

        {confirm ? (
          <div
            className="mt-4 rounded-xl border-2 p-4"
            style={{ ...cardStyle, borderColor: confirm === "sent" ? BOARD_LINE : BOARD_DANGER }}
            data-testid="r3-settings-confirm"
            data-state={confirm}
          >
            {confirm === "sent" ? (
              <p className="text-[13px]" style={{ color: BOARD_INK }} data-testid="r3-settings-sent">
                Your request is in. We will confirm by email within 7 days.
              </p>
            ) : (
              <>
                <h2 className="text-[15px] font-semibold" style={{ color: BOARD_INK }}>
                  Delete your account?
                </h2>
                <p className="mt-2 text-[13px]" style={{ color: BOARD_INK }}>
                  We will delete your account and your personal data within 30 days. Records we are required to keep, such as
                  receipts, are kept for as long as the law requires.
                </p>
                {confirm === "error" ? (
                  <p className="mt-2 text-[13px]" style={{ color: BOARD_DANGER }} data-testid="r3-settings-error">
                    Your request did not go through. Try again.
                  </p>
                ) : null}
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    onClick={send}
                    disabled={confirm === "sending"}
                    className="min-h-11 rounded-lg px-4 text-[13px] font-semibold text-white hover:brightness-95 disabled:opacity-50"
                    style={{ backgroundColor: BOARD_DANGER }}
                    data-testid="r3-settings-confirm-request"
                  >
                    Request deletion
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirm(null)}
                    disabled={confirm === "sending"}
                    className="min-h-11 rounded-lg border px-4 text-[13px] font-semibold disabled:opacity-50"
                    style={{ borderColor: BOARD_LINE, color: BOARD_INK }}
                    data-testid="r3-settings-confirm-keep"
                  >
                    Keep my account
                  </button>
                </div>
              </>
            )}
          </div>
        ) : null}
      </main>
    </div>
  );
}
