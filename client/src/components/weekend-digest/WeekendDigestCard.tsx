/**
 * Weekend digest (#7, part 2): the card on account settings.
 *
 * Off until the person turns it on. The switch and the city picker each save at once through the one PATCH; the
 * account is the session's. The address shown is masked by the server. Every word is WEEKEND_DIGEST_COPY.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Switch } from "@/components/ui/switch";
import { WEEKEND_DIGEST_COPY as COPY } from "@shared/weekend-digest";
import {
  WEEKEND_DIGEST_ROUTE,
  digestCardCity,
  digestSavedDate,
  saveWeekendDigest,
  type WeekendDigestPatch,
  type WeekendDigestState,
} from "@/lib/weekend-digest";

const INK = "#1E3A5F";
const MUTED = "#40505F";
const LINE = "#E7E4DD";
const DANGER = "#B8403A";

export const DIGEST_SAVE_FAILED = "That did not save. Try again.";

export interface WeekendDigestCardViewProps {
  state: WeekendDigestState;
  /** The city in the picker. */
  city: string | null;
  saving: boolean;
  /** Shown after a save that turned it on or changed the city. */
  savedDate: string | null;
  error: string | null;
  onToggle: (enabled: boolean) => void;
  onCity: (marketKey: string) => void;
}

/** The card's words and controls for a state. Pure. */
export function WeekendDigestCardView({ state, city, saving, savedDate, error, onToggle, onCity }: WeekendDigestCardViewProps) {
  const cityName = state.cities.find((c) => c.marketKey === city)?.cityName ?? null;
  const canTurnOn = state.emailVerified && !!city;
  return (
    <section className="rounded-xl border bg-white p-4" style={{ borderColor: LINE }} data-testid="weekend-digest-card" data-state={state.enabled ? "on" : "off"}>
      <h2 className="text-[16px] font-semibold" style={{ color: INK }}>{COPY.cardTitle}</h2>
      <p className="mt-1 text-[13px]" style={{ color: MUTED }}>{COPY.cardBody}</p>

      <div className="mt-3 flex items-start justify-between gap-3 border-t pt-3" style={{ borderColor: LINE }}>
        <label htmlFor="weekend-digest-switch" className="min-w-0">
          <span className="block text-[14px] font-semibold" style={{ color: INK }}>{COPY.cardSwitch}</span>
          <span className="block text-[12px]" style={{ color: MUTED }}>{COPY.cardSwitchHelp}</span>
        </label>
        <Switch
          id="weekend-digest-switch"
          checked={state.enabled}
          disabled={saving || (!state.enabled && !canTurnOn)}
          onCheckedChange={onToggle}
          data-testid="weekend-digest-switch"
        />
      </div>

      {!state.emailVerified ? (
        <p className="mt-2 text-[13px]" style={{ color: DANGER }} data-testid="weekend-digest-verify">{COPY.verifyFirst}</p>
      ) : null}

      <dl className="mt-3 grid gap-3 border-t pt-3 text-[13px] sm:grid-cols-[110px_1fr]" style={{ borderColor: LINE }}>
        <dt className="font-semibold" style={{ color: INK }}>
          <label htmlFor="weekend-digest-city">{COPY.cityLabel}</label>
        </dt>
        <dd className="min-w-0">
          <select
            id="weekend-digest-city"
            className="min-h-11 w-full max-w-[280px] rounded-lg border bg-white px-3 text-[14px]"
            style={{ borderColor: LINE, color: INK }}
            value={city ?? ""}
            disabled={saving || state.cities.length === 0}
            onChange={(e) => onCity(e.target.value)}
            data-testid="weekend-digest-city"
          >
            {state.cities.map((c) => (
              <option key={c.marketKey} value={c.marketKey}>{c.cityName}</option>
            ))}
          </select>
          <span className="mt-1 block text-[12px]" style={{ color: MUTED }}>{COPY.cityHelp}</span>
        </dd>

        {cityName ? (
          <>
            <dt className="font-semibold" style={{ color: INK }}>{COPY.whenLabel}</dt>
            <dd style={{ color: MUTED }} data-testid="weekend-digest-when">{COPY.whenHelp(cityName)}</dd>
          </>
        ) : null}

        {state.sentTo ? (
          <>
            <dt className="font-semibold" style={{ color: INK }}>{COPY.sentToLabel}</dt>
            <dd className="break-all" style={{ color: MUTED }} data-testid="weekend-digest-sent-to">{state.sentTo}</dd>
          </>
        ) : null}
      </dl>

      <p className="mt-3 text-[12px]" style={{ color: MUTED }}>{COPY.skipNote}</p>

      {savedDate && state.enabled ? (
        <p className="mt-2 text-[13px] font-semibold" style={{ color: INK }} role="status" data-testid="weekend-digest-saved">{COPY.saved(savedDate)}</p>
      ) : null}
      {error ? (
        <p className="mt-2 text-[13px]" style={{ color: DANGER }} role="alert" data-testid="weekend-digest-error">{error}</p>
      ) : null}
    </section>
  );
}

/** The card with its read and its save. Draws nothing until the setting has been read. */
export function WeekendDigestCard() {
  const queryClient = useQueryClient();
  const { data: state } = useQuery<WeekendDigestState>({ queryKey: [WEEKEND_DIGEST_ROUTE] });
  const [picked, setPicked] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedDate, setSavedDate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!state) return null;
  const city = digestCardCity(state, picked);

  const save = async (patch: WeekendDigestPatch) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    setSavedDate(null);
    const outcome = await saveWeekendDigest(patch, (url, init) => fetch(url, init));
    setSaving(false);
    if (!outcome.ok) {
      setError(outcome.message ?? DIGEST_SAVE_FAILED);
      return;
    }
    queryClient.setQueryData([WEEKEND_DIGEST_ROUTE], outcome.state);
    setPicked(null);
    if (outcome.state.enabled) setSavedDate(digestSavedDate(outcome.state.nextSendDate));
  };

  return (
    <WeekendDigestCardView
      state={state}
      city={city}
      saving={saving}
      savedDate={savedDate}
      error={error}
      onToggle={(enabled) => void save(enabled && city ? { enabled: true, marketKey: city, source: "settings" } : { enabled })}
      onCity={(marketKey) => {
        // While it is off the pick is only held; it is saved when the switch is turned on.
        if (state.enabled) void save({ enabled: true, marketKey });
        else setPicked(marketKey);
      }}
    />
  );
}
