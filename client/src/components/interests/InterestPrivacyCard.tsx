/**
 * Account settings: "Who sees what you're interested in" (board-interested-popular view 2c, rulings Q4, Q5, Q8).
 *
 * ONE switch, off unless the traveler turns it on. It saves through the existing PATCH /api/me/preferences
 * (`showInterestsToPlans`). There is no "Count me in the totals" switch: an anonymous count needs none (Q5).
 */
import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Switch } from "@/components/ui/switch";
import { BOARD_CELL, BOARD_DANGER, BOARD_INK, BOARD_LINE } from "@/components/r3/tokens";
import { apiRequest } from "@/lib/queryClient";
import { INTEREST_SETTINGS_ANCHOR, INTEREST_UI_COPY, interestsShownToPlans } from "@/lib/content-interests";

/** The card itself. Pure: `on` is what is stored, and a value that is not stored yet reads as off. */
export function InterestPrivacyCardView({
  on,
  busy,
  failed,
  onChange,
}: {
  on: boolean;
  busy?: boolean;
  failed?: boolean;
  onChange?: (next: boolean) => void;
}) {
  return (
    <section
      id={INTEREST_SETTINGS_ANCHOR}
      className="mt-4 rounded-xl border p-4"
      style={{ backgroundColor: BOARD_CELL, borderColor: BOARD_LINE }}
      data-testid="interest-privacy-card"
    >
      <h2 className="text-[15px] font-semibold" style={{ color: BOARD_INK }}>
        {INTEREST_UI_COPY.settingsTitle}
      </h2>
      <div className="mt-3 flex items-start justify-between gap-3">
        <label htmlFor="interest-privacy-switch" className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold" style={{ color: BOARD_INK }}>
            {INTEREST_UI_COPY.settingsSwitch}
          </span>
          <span className="mt-0.5 block text-[12px] text-muted-foreground">{INTEREST_UI_COPY.settingsHelp}</span>
        </label>
        <span className="flex h-11 shrink-0 items-center">
          <Switch
            id="interest-privacy-switch"
            checked={on}
            disabled={busy}
            onCheckedChange={onChange}
            data-testid="interest-privacy-switch"
          />
        </span>
      </div>
      <p className="mt-3 text-[12px] text-muted-foreground" data-testid="interest-privacy-footer">
        {INTEREST_UI_COPY.settingsFooter}
      </p>
      {failed ? (
        <p className="mt-2 text-[12px]" style={{ color: BOARD_DANGER }} data-testid="interest-privacy-error">
          {INTEREST_UI_COPY.settingsFailed}
        </p>
      ) : null}
    </section>
  );
}

export function InterestPrivacyCard() {
  const queryClient = useQueryClient();
  const { data } = useQuery<Record<string, unknown>>({ queryKey: ["/api/me/preferences"] });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const on = interestsShownToPlans(data);

  const change = async (next: boolean) => {
    setBusy(true);
    setFailed(false);
    try {
      await apiRequest("PATCH", "/api/me/preferences", { showInterestsToPlans: next });
      queryClient.setQueryData<Record<string, unknown>>(["/api/me/preferences"], (prev) => ({ ...(prev ?? {}), showInterestsToPlans: next }));
      void queryClient.invalidateQueries({ queryKey: ["/api/me/preferences"] });
      // Names on cards follow the switch at once.
      void queryClient.invalidateQueries({ queryKey: ["interest-summary"] });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return <InterestPrivacyCardView on={on} busy={busy} failed={failed} onChange={change} />;
}
