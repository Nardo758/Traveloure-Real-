/**
 * Weekend digest (#7, part 2): the small prompt on a city feed.
 *
 * Shown only to a signed-in traveler with a verified address who has the digest off, on a city the digest covers,
 * until they answer or dismiss it for that city on this device. Yes is one PATCH with source "feed_prompt".
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { WEEKEND_DIGEST_COPY as COPY } from "@shared/weekend-digest";
import {
  WEEKEND_DIGEST_ROUTE,
  digestMarketKeyForCity,
  digestPromptDismissed,
  dismissDigestPrompt,
  saveWeekendDigest,
  shouldShowDigestPrompt,
  type WeekendDigestState,
} from "@/lib/weekend-digest";
import { DIGEST_SAVE_FAILED } from "./WeekendDigestCard";

const INK = "#1E3A5F";
const MUTED = "#40505F";
const LINE = "#D9D5CB";

export interface WeekendDigestPromptViewProps {
  cityName: string;
  phase: "ask" | "saving" | "done";
  error: string | null;
  onYes: () => void;
  onNo: () => void;
}

/** The prompt's words for a phase. Pure. */
export function WeekendDigestPromptView({ cityName, phase, error, onYes, onNo }: WeekendDigestPromptViewProps) {
  if (phase === "done") {
    return (
      <div className="mb-4 rounded-xl border bg-white px-4 py-3 text-[13px]" style={{ borderColor: LINE, color: INK }} role="status" data-testid="weekend-digest-prompt" data-state="done">
        {COPY.promptDone}
      </div>
    );
  }
  return (
    <div
      className="mb-4 flex flex-col gap-3 rounded-xl border bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      style={{ borderColor: LINE }}
      data-testid="weekend-digest-prompt"
      data-state={phase}
    >
      <div className="min-w-0">
        <p className="text-[14px] font-semibold" style={{ color: INK }}>{COPY.promptTitle(cityName)}</p>
        <p className="text-[12px]" style={{ color: MUTED }}>{COPY.promptBody}</p>
        {error ? <p className="mt-1 text-[12px]" style={{ color: "#B8403A" }} role="alert" data-testid="weekend-digest-prompt-error">{error}</p> : null}
      </div>
      <div className="flex shrink-0 gap-2">
        <button
          type="button"
          onClick={onYes}
          disabled={phase === "saving"}
          className="min-h-11 rounded-lg px-4 text-[13px] font-semibold text-white disabled:opacity-50"
          style={{ backgroundColor: INK }}
          data-testid="weekend-digest-prompt-yes"
        >
          {COPY.promptYes}
        </button>
        <button
          type="button"
          onClick={onNo}
          disabled={phase === "saving"}
          className="min-h-11 rounded-lg border px-4 text-[13px] font-semibold disabled:opacity-50"
          style={{ borderColor: LINE, color: INK }}
          data-testid="weekend-digest-prompt-no"
        >
          {COPY.promptNo}
        </button>
      </div>
    </div>
  );
}

/** The prompt on a city feed. Draws nothing unless every condition holds. */
export function WeekendDigestPrompt({ city }: { city: string }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const marketKey = digestMarketKeyForCity(city);
  const { data: state } = useQuery<WeekendDigestState>({ queryKey: [WEEKEND_DIGEST_ROUTE], enabled: !!user && !!marketKey });
  const [phase, setPhase] = useState<"ask" | "saving" | "done">("ask");
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!marketKey || hidden) return null;
  const cityName = state?.cities.find((c) => c.marketKey === marketKey)?.cityName ?? null;
  if (!cityName) return null;
  if (phase !== "done" && !shouldShowDigestPrompt({ signedIn: !!user, state, marketKey, dismissed: digestPromptDismissed(marketKey) })) return null;

  const yes = async () => {
    if (phase !== "ask") return;
    setPhase("saving");
    setError(null);
    const outcome = await saveWeekendDigest({ enabled: true, marketKey, source: "feed_prompt" }, (url, init) => fetch(url, init));
    if (!outcome.ok) {
      setError(outcome.message ?? DIGEST_SAVE_FAILED);
      setPhase("ask");
      return;
    }
    setPhase("done");
    queryClient.setQueryData([WEEKEND_DIGEST_ROUTE], outcome.state);
  };

  return (
    <WeekendDigestPromptView
      cityName={cityName}
      phase={phase}
      error={error}
      onYes={() => void yes()}
      onNo={() => {
        dismissDigestPrompt(marketKey);
        setHidden(true);
      }}
    />
  );
}
