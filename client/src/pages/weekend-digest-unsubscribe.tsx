/**
 * Weekend digest (#7, part 2): the unsubscribe page at /email/weekend-digest/unsubscribe?token=...
 *
 * Signed out. The read on arrival is a GET and stops nothing, because mail scanners open links. The stop is one
 * POST, sent only when the person presses the button; a double press is one POST. The token is never shown.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useSearch } from "wouter";
import { WEEKEND_DIGEST_COPY as COPY } from "@shared/weekend-digest";
import {
  digestSingleFlight,
  digestTokenFromSearch,
  loadDigestUnsubscribe,
  stopDigestByToken,
  type DigestUnsubscribeState,
} from "@/lib/weekend-digest";

const INK = "var(--earn-navy)";
const MUTED = "var(--earn-muted)";
const LINE = "var(--earn-border)";

export const DIGEST_UNSUBSCRIBE_LOADING = "Checking your link";
export const DIGEST_UNSUBSCRIBE_ERROR = "That did not go through. Try again.";
export const DIGEST_UNSUBSCRIBE_RETRY = "Try again";

const PRIMARY = "inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-[14px] font-semibold text-white disabled:opacity-50";
const SECONDARY = "inline-flex min-h-11 items-center justify-center rounded-lg border px-4 text-[14px] font-semibold";

function cityPath(marketKey: string) {
  return `/discover/location/${encodeURIComponent(marketKey)}`;
}

/** The page's words for a state. Pure; never includes the token. */
export function WeekendDigestUnsubscribeView({
  state,
  onStop,
  onRetry,
}: {
  state: DigestUnsubscribeState;
  onStop: () => void;
  onRetry: () => void;
}) {
  let body: JSX.Element;
  if (state.kind === "loading") {
    body = <p className="text-[14px]" style={{ color: MUTED }} role="status" aria-busy="true" data-testid="digest-unsubscribe-loading">{DIGEST_UNSUBSCRIBE_LOADING}</p>;
  } else if (state.kind === "confirm") {
    body = (
      <>
        <h1 className="text-[20px] font-semibold" style={{ color: INK }}>{COPY.stopTitle}</h1>
        {state.cityName && state.maskedEmail ? (
          <p className="mt-2 break-words text-[14px]" style={{ color: INK }} data-testid="digest-unsubscribe-body">{COPY.stopBody(state.cityName, state.maskedEmail)}</p>
        ) : null}
        <button type="button" className={`${PRIMARY} mt-4 w-full sm:w-auto`} style={{ backgroundColor: INK }} disabled={state.posting} onClick={onStop} data-testid="digest-unsubscribe-button">
          {COPY.stopButton}
        </button>
        <p className="mt-3 text-[12px]" style={{ color: MUTED }}>{COPY.stopNote}</p>
      </>
    );
  } else if (state.kind === "done" || state.kind === "already") {
    const done = state.kind === "done";
    body = (
      <div role="status">
        <h1 className="text-[20px] font-semibold" style={{ color: INK }}>{done ? COPY.doneTitle : COPY.alreadyTitle}</h1>
        <p className="mt-2 text-[14px]" style={{ color: INK }}>{done ? COPY.doneBody : COPY.alreadyBody}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {done ? (
            <Link href="/settings" className={SECONDARY} style={{ borderColor: LINE, color: INK }} data-testid="digest-unsubscribe-turn-on">{COPY.turnBackOn}</Link>
          ) : null}
          {state.cityName && state.marketKey ? (
            <Link href={cityPath(state.marketKey)} className={SECONDARY} style={{ borderColor: LINE, color: INK }} data-testid="digest-unsubscribe-city">{COPY.goToCity(state.cityName)}</Link>
          ) : null}
        </div>
      </div>
    );
  } else if (state.kind === "invalid") {
    body = (
      <div role="alert">
        <h1 className="text-[20px] font-semibold" style={{ color: INK }}>{COPY.badLinkTitle}</h1>
        <p className="mt-2 text-[14px]" style={{ color: INK }}>{COPY.badLinkBody}</p>
        {/* Settings is a signed-in page: opening it signed out goes through sign-in first. */}
        <Link href="/settings" className={`${PRIMARY} mt-4`} style={{ backgroundColor: INK }} data-testid="digest-unsubscribe-sign-in">{COPY.signIn}</Link>
      </div>
    );
  } else {
    body = (
      <>
        <p className="text-[14px]" style={{ color: "var(--coral-text)" }} role="alert" data-testid="digest-unsubscribe-error">{DIGEST_UNSUBSCRIBE_ERROR}</p>
        <button type="button" className={`${SECONDARY} mt-4`} style={{ borderColor: LINE, color: INK }} onClick={onRetry} data-testid="digest-unsubscribe-retry">{DIGEST_UNSUBSCRIBE_RETRY}</button>
      </>
    );
  }
  return (
    <div className="mx-auto w-full max-w-md px-4 py-10" data-testid="digest-unsubscribe-page" data-state={state.kind}>
      <div className="w-full min-w-0 rounded-xl border bg-white p-6" style={{ borderColor: LINE }}>{body}</div>
    </div>
  );
}

export default function WeekendDigestUnsubscribePage() {
  const token = digestTokenFromSearch(useSearch());
  const [state, setState] = useState<DigestUnsubscribeState>(token ? { kind: "loading" } : { kind: "invalid" });
  const fetcher = (url: string, init?: RequestInit) => fetch(url, init);

  const load = () => {
    setState(token ? { kind: "loading" } : { kind: "invalid" });
    void loadDigestUnsubscribe(token, fetcher).then(setState);
  };
  // The read on arrival never leads to a POST.
  useEffect(load, [token]);

  const stop = useMemo(
    () =>
      digestSingleFlight(async () => {
        if (!token) return;
        setState((s) => (s.kind === "confirm" ? { ...s, posting: true } : s));
        setState(await stopDigestByToken(token, fetcher));
      }),
    [token],
  );

  return (
    <WeekendDigestUnsubscribeView
      state={state}
      onStop={() => void stop()}
      onRetry={() => (state.kind === "error" && state.step === "stop" ? void stop() : load())}
    />
  );
}
